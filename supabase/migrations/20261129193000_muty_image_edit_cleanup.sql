create table public.muty_image_edit_assets (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id text not null check (asset_id ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  -- Upload tickets are valid for up to five minutes.
  unreferenced_since timestamptz default now() + interval '5 minutes',
  checked_at timestamptz not null default '-infinity',
  primary key (owner_id, asset_id)
);
create index muty_image_edit_cleanup_queue
  on public.muty_image_edit_assets (checked_at, owner_id, asset_id);
alter table public.muty_image_edit_assets enable row level security;
revoke all on public.muty_image_edit_assets from public, anon, authenticated;
grant insert (asset_id) on public.muty_image_edit_assets to authenticated;
grant select, update, delete on public.muty_image_edit_assets to service_role;
create policy muty_register_own_image_edit on public.muty_image_edit_assets
  for insert to authenticated with check ((select auth.uid()) = owner_id);

create table public.muty_image_cleanup_leases (
  owner_id uuid primary key,
  token uuid not null,
  expires_at timestamptz not null
);
alter table public.muty_image_cleanup_leases enable row level security;
revoke all on public.muty_image_cleanup_leases from public, anon, authenticated;
grant select, delete on public.muty_image_cleanup_leases to service_role;

create function public.muty_claim_image_cleanup(target_owner uuid, claim_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare claimed uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(target_owner::text, 178435));
  insert into public.muty_image_cleanup_leases(owner_id, token, expires_at)
  values (target_owner, claim_token, now() + interval '2 minutes')
  on conflict (owner_id) do update set token = excluded.token, expires_at = excluded.expires_at
    where muty_image_cleanup_leases.expires_at <= now()
  returning token into claimed;
  return claimed is not null;
end
$$;
revoke all on function public.muty_claim_image_cleanup(uuid, uuid) from public, anon, authenticated;
grant execute on function public.muty_claim_image_cleanup(uuid, uuid) to service_role;

create function public.muty_guard_image_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  refs jsonb;
begin
  if TG_OP = 'DELETE' then owner := old.owner_id; else owner := new.owner_id; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text, 178435));
  if exists (select 1 from public.muty_image_cleanup_leases where owner_id = owner and expires_at > now()) then
    raise exception using errcode = '55P03', message = 'Image maintenance is in progress. Please retry.';
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  -- An image used again between cleanup runs gets a fresh grace period.
  if TG_TABLE_NAME = 'muty_remote_works' then
    refs := jsonb_build_array(new.document, coalesce(new.studio, '{}'::jsonb) - 'archive' - 'sources');
  elsif new.key like 'tpl-%' or new.key like 'image-history:%' then
    refs := new.value;
  else
    return new;
  end if;
  if exists (select 1 from public.muty_image_edit_assets where owner_id = owner and unreferenced_since is not null) then
    update public.muty_image_edit_assets set unreferenced_since = null
    where owner_id = owner and unreferenced_since is not null
      and asset_id in (select m[1] from regexp_matches(refs::text, '"([a-f0-9]{64})"', 'g') as m);
  end if;
  return new;
end
$$;
revoke all on function public.muty_guard_image_cleanup() from public, anon, authenticated;
create trigger muty_guard_work_images
  before insert or update or delete on public.muty_remote_works
  for each row execute function public.muty_guard_image_cleanup();
create trigger muty_guard_template_images
  before insert or update or delete on public.muty_studio_library
  for each row execute function public.muty_guard_image_cleanup();
