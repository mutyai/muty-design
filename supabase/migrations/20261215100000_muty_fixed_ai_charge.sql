-- Change future reservations only. Period allowances and historical charges stay intact.
begin;
create or replace function public.muty_reserve_ai(uid uuid,rid uuid,request_kind text,requested text)
returns void language plpgsql set search_path='' as $$
declare e record; spent bigint; charge constant integer := 150;
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  select * into e from public.muty_entitlement(uid);
  select coalesce(sum(credits),0) into spent from public.muty_ai_usage
    where owner_id=uid and period_start=e.period;
  if e.period is null or spent+charge>e.allowance then
    raise exception 'AI credit limit reached';
  end if;
  insert into public.muty_ai_usage(request_id,owner_id,period_start,credits,kind,requested_model)
    values(rid,uid,e.period,charge,request_kind,requested);
end $$;

-- Release only this reservation, including any in-flight request at the previous rate.
create or replace function public.muty_refund_ai(uid uuid,rid uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,91));
  delete from public.muty_ai_usage where owner_id=uid and request_id=rid
    and created_at is not null and completed_at is null;
end $$;
commit;
