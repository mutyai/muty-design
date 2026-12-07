create or replace function public.muty_check_work_limit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,93));
  if (select tier from public.muty_entitlement(new.owner_id))='free'
    and (select count(*) from public.muty_remote_works where owner_id=new.owner_id)>100
    then raise exception 'Free plan allows 100 saved designs'; end if;
  return new;
end $$;
