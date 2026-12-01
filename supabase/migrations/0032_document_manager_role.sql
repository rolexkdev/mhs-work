-- =============================================================
-- 0032 — Document manager role
-- Brings back profiles.is_doc_manager (retired in 0026): flagged
-- members get the same rights as admins on every document.
--   * Re-adds the column in case it was dropped by hand.
--   * can_manage_documents() is admin or is_doc_manager again. The
--     document RLS policies (0017), the guard trigger (0019) and
--     can_update_document() (0026) call it, so they need no change.
--   * guard_profile_protected_columns() keeps the flag admin-only.
-- Creators and senders keep the rights given by 0026. The flag grants
-- nothing outside documents.
--
-- Idempotent. Run manually in the Supabase SQL Editor after 0026,
-- before deploying the app code that reads the column.
-- =============================================================

-- ---------- Manager flag ----------
alter table public.profiles
  add column if not exists is_doc_manager boolean not null default false;

-- ---------- Permission helper ----------
-- Admin or a user flagged as document manager.
create or replace function public.can_manage_documents()
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select p.role = 'admin' or p.is_doc_manager
      from public.profiles p
      where p.id = auth.uid()
    ),
    false
  );
$$;

-- ---------- Profile guard ----------
-- Same body as 0017, recreated so the flag stays protected. Service-role
-- clients and the SQL Editor have no JWT, so auth.uid() is null and
-- changes stay allowed for them.
create or replace function public.guard_profile_protected_columns()
returns trigger
language plpgsql as $$
begin
  if new.id is distinct from old.id
     or new.email is distinct from old.email then
    raise exception 'Profile id and email cannot be changed.';
  end if;

  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only administrators may change profile role.';
  end if;

  if new.is_doc_manager is distinct from old.is_doc_manager
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only administrators may change the document manager flag.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_guard_protected on public.profiles;
create trigger trg_profiles_guard_protected
  before update on public.profiles
  for each row execute function public.guard_profile_protected_columns();

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
-- Replace ':manager' (a non-admin member), ':other' (another member) and
-- ':doc' (a document neither of them created or sends) with real uuids.
--
-- begin;
--   update public.profiles set is_doc_manager = true where id = ':manager';
--   set local role authenticated;
--
--   select set_config('request.jwt.claims', json_build_object('sub', ':manager')::text, true);
--   select public.can_manage_documents();        -- expect true
--   select public.can_update_document(':doc');   -- expect true
--
--   select set_config('request.jwt.claims', json_build_object('sub', ':other')::text, true);
--   select public.can_update_document(':doc');   -- expect false
--   do $$ begin
--     update public.profiles set is_doc_manager = true where id = auth.uid();
--     raise exception 'expected rejection';
--   exception when raise_exception then
--     if sqlerrm = 'expected rejection' then raise; end if;
--   end $$;
-- rollback;
-- =============================================================
