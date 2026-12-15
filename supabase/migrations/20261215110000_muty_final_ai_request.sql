-- A positive balance authorizes one full charge, serialized per owner.
begin;
create or replace function public.muty_reserve_ai(uid uuid,rid uuid,request_kind text,requested text)
returns void language plpgsql set search_path='' as $$
declare e record; spent bigint; charge constant integer := 150;
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  select * into e from public.muty_entitlement(uid);
  select coalesce(sum(credits),0) into spent from public.muty_ai_usage
    where owner_id=uid and period_start=e.period;
  if e.period is null or spent>=e.allowance then
    raise exception 'AI credit limit reached';
  end if;
  insert into public.muty_ai_usage(request_id,owner_id,period_start,credits,kind,requested_model)
    values(rid,uid,e.period,charge,request_kind,requested);
end $$;

-- Include the full final charge in both the member balance and admin overview.
create or replace function public.muty_membership_summary(uid uuid)
returns table(plan text, credits integer, remaining bigint, storage_limit bigint, used_bytes bigint)
language sql stable set search_path='' as $$
  select tier,allowance,allowance-(select coalesce(sum(u.credits),0)
    from public.muty_ai_usage u where u.owner_id=uid and u.period_start=e.period),
    e.storage_limit,(select coalesce(sum(b.bytes),0)::bigint from public.muty_blob_usage b where b.owner_id=uid)
  from public.muty_entitlement(uid) e
$$;
commit;
