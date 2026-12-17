create table public.muty_codex_funnel (
  day date primary key,
  entry_clicks bigint not null default 0,
  cloud_clicks bigint not null default 0,
  local_clicks bigint not null default 0,
  conversion_pct numeric generated always as
    (round((cloud_clicks+local_clicks)*100.0/nullif(entry_clicks,0),2)) stored
);
alter table public.muty_codex_funnel enable row level security;
revoke all on public.muty_codex_funnel from public, anon, authenticated;
grant select, insert, update on public.muty_codex_funnel to service_role;

create function public.muty_record_codex_click(choice text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if choice is null or choice not in ('open','cloud','local') then
    raise exception 'Invalid plugin event';
  end if;
  insert into public.muty_codex_funnel as f(day,entry_clicks,cloud_clicks,local_clicks)
  values ((now() at time zone 'Asia/Shanghai')::date,
    (choice='open')::int,(choice='cloud')::int,(choice='local')::int)
  on conflict (day) do update set
    entry_clicks=f.entry_clicks+excluded.entry_clicks,
    cloud_clicks=f.cloud_clicks+excluded.cloud_clicks,
    local_clicks=f.local_clicks+excluded.local_clicks;
end;
$$;
revoke all on function public.muty_record_codex_click(text) from public, anon, authenticated;
grant execute on function public.muty_record_codex_click(text) to service_role;
