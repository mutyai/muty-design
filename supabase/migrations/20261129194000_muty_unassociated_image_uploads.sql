alter table public.muty_image_edit_assets add column image_edit boolean not null default true;
grant insert (image_edit) on public.muty_image_edit_assets to authenticated;

create or replace function public.muty_guard_image_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  refs jsonb;
  uploaded_refs jsonb;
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
    uploaded_refs := jsonb_build_array(refs, new.studio->'sources');
  elsif new.key like 'tpl-%' or new.key like 'image-history:%' then
    refs := new.value;
    uploaded_refs := refs;
  else
    return new;
  end if;
  if exists (select 1 from public.muty_image_edit_assets where owner_id = owner and unreferenced_since is not null) then
    -- An ordinary upload stops being temporary once a work or template adopts it.
    delete from public.muty_image_edit_assets
    where owner_id = owner and not image_edit
      and asset_id in (select m[1] from regexp_matches(uploaded_refs::text, '"([a-f0-9]{64})"', 'g') as m);
    update public.muty_image_edit_assets set unreferenced_since = null
    where owner_id = owner and image_edit and unreferenced_since is not null
      and asset_id in (select m[1] from regexp_matches(refs::text, '"([a-f0-9]{64})"', 'g') as m);
  end if;
  return new;
end
$$;
