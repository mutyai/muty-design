create table public.muty_memberships (
  owner_id uuid primary key references auth.users on delete cascade,
  customer text unique not null,
  plan text not null default 'free' check (plan in ('free','creator','ai')),
  period_start timestamptz, period_end timestamptz,
  synced_at timestamptz, checkout_until timestamptz
);
create table public.muty_ai_usage (
  request_id uuid primary key, owner_id uuid not null references auth.users on delete cascade,
  period_start timestamptz not null, credits integer not null check (credits > 0)
);
create index on public.muty_ai_usage(owner_id,period_start);
create table public.muty_blob_usage (
  owner_id uuid not null references auth.users on delete cascade, asset_id text not null,
  bytes bigint not null check(bytes > 0), primary key(owner_id,asset_id)
);
alter table public.muty_memberships enable row level security;
alter table public.muty_ai_usage enable row level security;
alter table public.muty_blob_usage enable row level security;
revoke all on public.muty_memberships, public.muty_ai_usage, public.muty_blob_usage from anon, authenticated;
grant all on public.muty_memberships, public.muty_ai_usage, public.muty_blob_usage to service_role;

create function public.muty_entitlement(uid uuid)
returns table(tier text, allowance integer, storage_limit bigint, period timestamptz)
language sql stable set search_path='' as $$
  select p, case p when 'ai' then 35000 when 'creator' then 1500 else 0 end,
    case p when 'ai' then 20000000000::bigint when 'creator' then 10000000000::bigint else 500000000 end, s
  from (select coalesce(m.plan,'free') p,m.period_start s from (values(1)) a(n)
    left join public.muty_memberships m on m.owner_id=uid and m.period_end>now()) q
$$;
create function public.muty_take_credits(uid uuid, rid uuid, amount integer) returns void
language plpgsql set search_path='' as $$
declare e record;
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  select * into e from public.muty_entitlement(uid);
  if amount<=0 or e.allowance < amount + (select coalesce(sum(credits),0) from public.muty_ai_usage where owner_id=uid and period_start=e.period)
    then raise exception 'AI credit limit reached'; end if;
  insert into public.muty_ai_usage values(rid,uid,e.period,amount);
end $$;
create function public.muty_reserve_blob(uid uuid, aid text, size_bytes bigint) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,92));
  if exists(select from public.muty_blob_usage where owner_id=uid and asset_id=aid) then return; end if;
  if size_bytes+(select coalesce(sum(bytes),0) from public.muty_blob_usage where owner_id=uid)
     >(select storage_limit from public.muty_entitlement(uid)) then raise exception 'Cloud storage limit reached'; end if;
  insert into public.muty_blob_usage values(uid,aid,size_bytes);
end $$;
create function public.muty_check_work_limit() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,93));
  if (select tier from public.muty_entitlement(new.owner_id))='free'
    and (select count(*) from public.muty_remote_works where owner_id=new.owner_id)>20
    then raise exception 'Free plan allows 20 saved designs'; end if;
  return new;
end $$;
create trigger muty_work_limit after insert on public.muty_remote_works for each row execute function public.muty_check_work_limit();
revoke all on function public.muty_entitlement(uuid),public.muty_take_credits(uuid,uuid,integer),public.muty_reserve_blob(uuid,text,bigint),public.muty_check_work_limit() from public,anon,authenticated;
grant execute on function public.muty_entitlement(uuid),public.muty_take_credits(uuid,uuid,integer),public.muty_reserve_blob(uuid,text,bigint) to service_role;
create function public.muty_membership_summary(uid uuid) returns table(plan text, credits integer, remaining bigint, storage_limit bigint, used_bytes bigint)
language sql stable set search_path='' as $$
select tier,allowance,greatest(0,allowance-(select coalesce(sum(u.credits),0) from public.muty_ai_usage u where u.owner_id=uid and u.period_start=e.period)),
e.storage_limit,(select coalesce(sum(b.bytes),0)::bigint from public.muty_blob_usage b where b.owner_id=uid)
from public.muty_entitlement(uid) e
$$;
revoke all on function public.muty_membership_summary(uuid) from public,anon,authenticated;
grant execute on function public.muty_membership_summary(uuid) to service_role;
