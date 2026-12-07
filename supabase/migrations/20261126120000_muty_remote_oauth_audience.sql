create function public.muty_remote_access_token(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  -- The OAuth server on this project issues tokens for one MCP resource.
  -- Browser sign-in tokens keep their normal Supabase audience.
  select case
    when nullif(event #>> '{claims,client_id}', '') is not null then
      jsonb_set(event, '{claims,aud}', '"https://design.example.invalid/api/mcp"'::jsonb)
    else event
  end;
$$;

revoke all on function public.muty_remote_access_token(jsonb) from public, anon, authenticated;
grant execute on function public.muty_remote_access_token(jsonb) to supabase_auth_admin;
