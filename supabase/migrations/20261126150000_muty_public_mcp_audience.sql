create or replace function public.muty_remote_access_token(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when nullif(event #>> '{claims,client_id}', '') is not null then
      jsonb_set(event, '{claims,aud}', '"https://design.example.invalid/design/api/mcp"'::jsonb)
    else event
  end;
$$;
