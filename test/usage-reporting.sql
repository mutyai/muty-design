-- Only for an empty, disposable local PostgreSQL cluster. Run from repository root with psql -v ON_ERROR_STOP=1.
create role anon;create role authenticated;create role service_role;
create schema auth;
create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),last_sign_in_at timestamptz);
create table muty_remote_works(id uuid default gen_random_uuid(),owner_id uuid,studio jsonb);
\i supabase/migrations/20261205160000_muty_membership.sql
\i supabase/migrations/20261205160002_muty_plus_allowance.sql
insert into auth.users(id) values('11111111-1111-1111-1111-111111111111');
insert into muty_memberships(owner_id,customer,plan,period_start,period_end) select id,'x','creator',now(),now()+interval '1 day' from auth.users;
insert into muty_ai_usage select gen_random_uuid(),owner_id,period_start,100 from muty_memberships,generate_series(1,16);
\i supabase/migrations/20261215090000_muty_reporting.sql
select * from muty_member_balance((select id from auth.users));
insert into muty_remote_works(owner_id,studio) select id,'{"job":{"id":"demo","type":"outline-render","status":"running"}}' from auth.users;
update muty_remote_works set studio=jsonb_set(studio,'{job,status}','"completed"');
update muty_remote_works set studio=studio;
do $$
declare u uuid:=(select id from auth.users); r uuid:=gen_random_uuid();
begin
assert (select used_credits=2286 and remaining_credits=7714 and plan='plus' from muty_user_overview);
assert not has_table_privilege('authenticated','muty_user_overview','select');
assert not has_table_privilege('anon','muty_daily_stats','select');
assert (select count(created_at)=0 from muty_ai_usage);
perform muty_reserve_ai(u,r,'text','test');
perform muty_reserve_ai(u,gen_random_uuid(),'image','test');
perform muty_refund_ai(u,r);
assert (select used_credits=2429 from muty_user_overview);
assert (select generated_works=1 and active_users=1 and image_requests=1 and generations=1 from muty_daily_stats);
for i in 18..70 loop perform muty_reserve_ai(u,gen_random_uuid(),'text','test'); end loop;
assert (select remaining_credits=0 from muty_user_overview);
begin
perform muty_reserve_ai(u,gen_random_uuid(),'text','test');
raise exception 'quota failure';
exception when raise_exception then if sqlerrm<>'AI credit limit reached' then raise; end if;end;
update muty_memberships set plan='ai';
assert (select plan='pro' and remaining_credits=40000 from muty_user_overview);
update muty_memberships set period_end=now()-interval '1 hour';
assert (select plan='free' and remaining_credits=0 from muty_user_overview);
end $$;

\i supabase/migrations/20261215100000_muty_fixed_ai_charge.sql
do $$
declare u uuid:=(select id from auth.users); r uuid:=gen_random_uuid();
begin
  assert (select sum(credits)=10000 from muty_ai_usage);
  update muty_memberships set period_end=now()+interval '1 day';
  perform muty_reserve_ai(u,r,'image','test');
  assert (select remaining_credits=39850 from muty_user_overview);
  perform muty_refund_ai(u,r);
  perform muty_refund_ai(u,r);
  assert (select remaining_credits=40000 from muty_user_overview);
  for tier_index in 1..2 loop
    update muty_memberships set plan=case when plan='pro' then 'plus' else 'pro' end,
      period_start=period_start+interval '1 second';
    for i in 1..(select case plan when 'plus' then 66 else 333 end from muty_memberships) loop
      perform muty_reserve_ai(u,gen_random_uuid(),'text','test');
    end loop;
    assert (select remaining_credits=case plan when 'plus' then 100 else 50 end from muty_user_overview);
    begin
      perform muty_reserve_ai(u,r,'image','test');
      raise exception 'quota failure';
    exception when raise_exception then if sqlerrm<>'AI credit limit reached' then raise; end if;end;
  end loop;
end $$;

\i supabase/migrations/20261215110000_muty_final_ai_request.sql
do $$
declare u uuid:=(select id from auth.users); r uuid:=gen_random_uuid();
begin
  for tier_index in 1..2 loop
    if tier_index=2 then
      update muty_memberships set plan='plus', period_start=period_start-interval '1 second';
    end if;
    perform muty_reserve_ai(u,r,'image','test');
    assert (select remaining=case plan when 'plus' then -50 else -100 end from muty_member_balance(u));
    assert (select used_credits=case plan when 'plus' then 10050 else 50100 end from muty_user_overview);
    begin
      perform muty_reserve_ai(u,gen_random_uuid(),'text','test');
      raise exception 'negative balance permitted';
    exception when raise_exception then if sqlerrm<>'AI credit limit reached' then raise; end if;end;
    perform muty_refund_ai(u,r);
    assert (select remaining_credits=case plan when 'plus' then 100 else 50 end from muty_user_overview);
  end loop;
  update muty_memberships set period_start=period_start-interval '1 second';
  assert (select remaining_credits=0 from muty_user_overview);
  begin
    perform muty_reserve_ai(u,r,'text','test');
    raise exception 'zero balance permitted';
  exception when raise_exception then if sqlerrm<>'AI credit limit reached' then raise; end if;end;
  update muty_memberships set period_start=period_start+interval '1 day';
  assert (select remaining_credits=10000 from muty_user_overview);
end $$;
