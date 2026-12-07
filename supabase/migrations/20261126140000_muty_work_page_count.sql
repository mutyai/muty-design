create function public.muty_work_page_count(work public.muty_remote_works)
returns integer language sql stable security invoker set search_path = ''
as $$
  select case when work.studio->>'hasDraft' = 'false' then
    coalesce((work.studio->>'pageCount')::integer, 0)
  else jsonb_array_length(work.document->'pages') end
$$;
revoke all on function public.muty_work_page_count(public.muty_remote_works) from public, anon;
grant execute on function public.muty_work_page_count(public.muty_remote_works) to authenticated;
