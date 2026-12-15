-- Run atomically. Only historical rows use the former credit scale.
begin;
set local lock_timeout='5s';
alter table public.muty_memberships drop constraint muty_memberships_plan_check;
update public.muty_memberships set plan=case plan when 'creator' then 'plus' when 'ai' then 'pro' else plan end;
alter table public.muty_memberships add constraint muty_memberships_plan_check check(plan in ('free','plus','pro'));
-- Accept subscription callbacks from a rolling deployment.
create function public.muty_normalize_plan() returns trigger language plpgsql set search_path='' as $$
begin
  new.plan:=case new.plan when 'creator' then 'plus' when 'ai' then 'pro' else new.plan end;
  return new;
end $$;
create trigger muty_normalize_plan before insert or update of plan on public.muty_memberships
for each row execute function public.muty_normalize_plan();

do $$
begin
  if exists(select 1 from public.muty_ai_usage where credits<>100) then
    raise exception 'Unexpected legacy credit value; review usage before migration';
  end if;
end $$;
alter table public.muty_ai_usage
  add column created_at timestamptz,
  add column kind text check(kind in ('text','image')),
  add column requested_model text, add column model text,
  add column prompt_tokens bigint, add column completion_tokens bigint,
  add column total_tokens bigint, add column cost_usd numeric,
  add column provider_request_id text, add column completed_at timestamptz;
alter table public.muty_ai_usage alter column created_at set default clock_timestamp();
-- UUID order only distributes rounding; it does not infer request times.
with running as (
  select request_id,credits,sum(credits) over(partition by owner_id,period_start order by request_id) n
  from public.muty_ai_usage
)
update public.muty_ai_usage a set credits=round(n*10.0/7)-round((n-r.credits)*10.0/7)
from running r where a.request_id=r.request_id;

create or replace function public.muty_entitlement(uid uuid)
returns table(tier text, allowance integer, storage_limit bigint, period timestamptz)
language sql stable set search_path='' as $$
  select p,case p when 'pro' then 50000 when 'plus' then 10000 else 0 end,
    case p when 'pro' then 20000000000::bigint when 'plus' then 10000000000::bigint else 500000000 end,s
  from (select coalesce(m.plan,'free') p,m.period_start s from (values(1)) a(n)
    left join public.muty_memberships m on m.owner_id=uid and m.period_end>now()) q
$$;

-- Seven requests cost exactly 1000 visible credits, including parallel reservations.
create function public.muty_reserve_ai(uid uuid,rid uuid,request_kind text,requested text)
returns void language plpgsql set search_path='' as $$
declare e record; spent bigint; n bigint; charge integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  select * into e from public.muty_entitlement(uid);
  select count(*),coalesce(sum(credits),0) into n,spent from public.muty_ai_usage
    where owner_id=uid and period_start=e.period;
  charge:=case when n%7=3 then 142 else 143 end;
  if e.period is null or charge<=0 or spent+charge>e.allowance then raise exception 'AI credit limit reached'; end if;
  insert into public.muty_ai_usage(request_id,owner_id,period_start,credits,kind,requested_model)
    values(rid,uid,e.period,charge,request_kind,requested);
end $$;
-- When parallel requests finish out of order, restore the exact balance
-- by moving at most one rounding credit to another entry in the same period.
create function public.muty_refund_ai(uid uuid,rid uuid) returns void
language plpgsql set search_path='' as $$
declare period_key timestamptz; n bigint; spent bigint; delta integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  delete from public.muty_ai_usage where owner_id=uid and request_id=rid and created_at is not null and completed_at is null
    returning period_start into period_key;
  if not found then return; end if;
  select count(*),coalesce(sum(credits),0) into n,spent from public.muty_ai_usage
    where owner_id=uid and period_start=period_key;
  delta:=(n/7)*1000+(n%7)*143-case when n%7>=4 then 1 else 0 end-spent;
  if delta in (-1,1) then
    update public.muty_ai_usage set credits=credits+delta where request_id=(
      select request_id from public.muty_ai_usage where owner_id=uid and period_start=period_key
        and credits=case when delta=1 then 142 else 143 end
      order by created_at desc nulls last limit 1);
  end if;
end $$;
revoke all on function public.muty_refund_ai(uuid,uuid) from public,anon,authenticated;
grant execute on function public.muty_refund_ai(uuid,uuid) to service_role;

create or replace function public.muty_take_credits(uid uuid,rid uuid,amount integer)
returns void language sql set search_path='' as $$
  select public.muty_reserve_ai(uid,rid,null,null)
$$;
revoke all on function public.muty_reserve_ai(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.muty_reserve_ai(uuid,uuid,text,text) to service_role;

create table public.muty_daily_activity(
  day date not null, owner_id uuid references auth.users on delete cascade,
  primary key(day,owner_id)
);
create table public.muty_work_generations(
  owner_id uuid not null references auth.users on delete cascade,
  work_id uuid not null, job_id text not null, created_at timestamptz not null default now(),
  primary key(owner_id,work_id,job_id)
);
alter table public.muty_daily_activity enable row level security;
alter table public.muty_work_generations enable row level security;
revoke all on public.muty_daily_activity,public.muty_work_generations from public,anon,authenticated;
grant select,insert on public.muty_daily_activity,public.muty_work_generations to service_role;

create function public.muty_work_activity() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.muty_daily_activity values((now() at time zone 'Asia/Shanghai')::date,new.owner_id) on conflict do nothing;
  if tg_op='UPDATE' and old.studio#>>'{job,type}'='outline-render' and new.studio#>>'{job,type}'='outline-render'
    and old.studio#>>'{job,status}'='running' and new.studio#>>'{job,status}'='completed'
    and old.studio#>>'{job,id}'=new.studio#>>'{job,id}' and length(new.studio#>>'{job,id}') between 1 and 100 then
    insert into public.muty_work_generations(owner_id,work_id,job_id)
    values(new.owner_id,new.id,new.studio#>>'{job,id}') on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.muty_work_activity() from public,anon,authenticated;
create trigger muty_work_activity after insert or update on public.muty_remote_works
for each row execute function public.muty_work_activity();

create function public.muty_member_balance(uid uuid)
returns table(plan text,credits integer,remaining bigint,storage_limit bigint,used_bytes bigint)
language plpgsql set search_path='' as $$
begin
  insert into public.muty_daily_activity values((now() at time zone 'Asia/Shanghai')::date,uid) on conflict do nothing;
  return query select * from public.muty_membership_summary(uid);
end $$;
revoke all on function public.muty_member_balance(uuid) from public,anon,authenticated;
grant execute on function public.muty_member_balance(uuid) to service_role;

create index muty_daily_activity_owner on public.muty_daily_activity(owner_id,day);
create view public.muty_user_overview as
select u.id owner_id,u.email,s.plan,s.credits total_credits,s.credits-s.remaining used_credits,
 s.remaining remaining_credits,s.used_bytes,s.storage_limit storage_limit_bytes,
 m.period_start,m.period_end,u.created_at registered_at,u.last_sign_in_at,
 (select max(day) from public.muty_daily_activity where owner_id=u.id) last_active_day,
 (select count(*) from public.muty_remote_works where owner_id=u.id) saved_works
from auth.users u left join public.muty_memberships m on m.owner_id=u.id
cross join lateral public.muty_membership_summary(u.id) s;

-- Mark partial/historical days explicitly; only registration dates predate instrumentation.
create table public.muty_reporting_start (
  started_at timestamptz primary key default now()
);
insert into public.muty_reporting_start default values;
alter table public.muty_reporting_start enable row level security;
revoke all on public.muty_reporting_start from public,anon,authenticated;
create view public.muty_daily_stats as
with registrations as (
 select (created_at at time zone 'Asia/Shanghai')::date as day,count(*) registrations from auth.users group by 1
), activity as (
 select day,count(*) active_users from (
 select day,owner_id from public.muty_daily_activity union
 select (created_at at time zone 'Asia/Shanghai')::date,owner_id from public.muty_ai_usage where created_at is not null
 ) a group by 1
), generated as (
 select (created_at at time zone 'Asia/Shanghai')::date as day,count(*) generations,count(distinct work_id) generated_works
 from public.muty_work_generations group by 1
), usage as (
 select (created_at at time zone 'Asia/Shanghai')::date as day,count(*) ai_requests,sum(credits) used_credits,
 count(*) filter(where kind='text') text_requests,count(*) filter(where kind='image') image_requests,
 sum(total_tokens) known_tokens,sum(cost_usd) known_cost_usd,count(cost_usd) priced_requests
 from public.muty_ai_usage where created_at is not null group by 1
)
select day,day>(select (started_at at time zone 'Asia/Shanghai')::date from public.muty_reporting_start)
 and day<(now() at time zone 'Asia/Shanghai')::date as full_tracking_day,
 coalesce(registrations,0) registrations,coalesce(active_users,0) active_users,
 coalesce(generated_works,0) generated_works,coalesce(generations,0) generations,
 coalesce(ai_requests,0) ai_requests,coalesce(text_requests,0) text_requests,coalesce(image_requests,0) image_requests,
 coalesce(used_credits,0) used_credits,known_tokens,known_cost_usd,coalesce(priced_requests,0) priced_requests
from (select generate_series((select (started_at at time zone 'Asia/Shanghai')::date from public.muty_reporting_start)::timestamp,
  (now() at time zone 'Asia/Shanghai')::date::timestamp, interval '1 day')::date as day) calendar
full join registrations using(day) full join activity using(day) full join generated using(day) full join usage using(day);
revoke all on public.muty_user_overview,public.muty_daily_stats from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
