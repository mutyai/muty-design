alter table public.muty_remote_works add column studio jsonb;
grant delete on public.muty_remote_works to authenticated;
create policy muty_remote_owner_delete on public.muty_remote_works
  for delete to authenticated using ((select auth.uid()) = owner_id);

create table public.muty_studio_library (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null check (length(key) between 1 and 160),
  value jsonb not null,
  primary key (owner_id, key)
);
alter table public.muty_studio_library enable row level security;
revoke all on public.muty_studio_library from public, anon, authenticated;
grant select,insert,update,delete on public.muty_studio_library to authenticated;
create policy muty_studio_library_owner on public.muty_studio_library for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
