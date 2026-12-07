create table public.muty_remote_works (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 150),
  document jsonb not null check (
    jsonb_typeof(document) = 'object' and
    case when jsonb_typeof(document->'pages') = 'array'
      then jsonb_array_length(document->'pages') between 1 and 30
      else false end and pg_column_size(document) <= 4194304
  ),
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);

create index muty_remote_works_owner_recent on public.muty_remote_works (owner_id, updated_at desc);
alter table public.muty_remote_works enable row level security;

revoke all on public.muty_remote_works from anon, authenticated, public;
grant select, insert, update on public.muty_remote_works to authenticated;

create policy muty_remote_owner_select on public.muty_remote_works
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy muty_remote_owner_insert on public.muty_remote_works
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy muty_remote_owner_update on public.muty_remote_works
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
