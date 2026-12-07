-- Usage remains in the existing internal units (100 per request).
-- The API presents 1,000 customer-facing credits for every seven requests.
create or replace function public.muty_entitlement(uid uuid)
returns table(tier text, allowance integer, storage_limit bigint, period timestamptz)
language sql stable set search_path='' as $$
  select p, case p when 'ai' then 35000 when 'creator' then 7000 else 0 end,
    case p when 'ai' then 20000000000::bigint when 'creator' then 10000000000::bigint else 500000000 end, s
  from (select coalesce(m.plan,'free') p,m.period_start s from (values(1)) a(n)
    left join public.muty_memberships m on m.owner_id=uid and m.period_end>now()) q
$$;
