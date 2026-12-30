-- =============================================================
-- 0042 — Web push history
-- Why did pushes stop on someone's phone? One row per change of a
-- device: turned on or off, signed out, subscription restored, a new
-- device state, or a push that failed. Written by the app as the
-- signed-in user, and by /api/push (service role) for `gone` / `failed`.
-- Only admins read it.
--
--   on         the user turned pushes on
--   off        the user turned them off in the bell
--   sign_out   signing out unlinked the device
--   restored   the app subscribed again; detail.reason = missing (the
--              browser dropped it) | gone (the server had deleted it)
--   state      what the device looked like when the app was opened, only
--              when it differs from the last time: permission, wanted,
--              subscribed, standalone, error. A new `device` with the same
--              user_agent means that the site data was cleared (or another
--              browser profile is used).
--   gone       the push service no longer knows the device (404 / 410)
--   failed     the push service refused a push; detail.status
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0041). The
-- app works without it: failed writes are ignored.
-- =============================================================

create table if not exists public.push_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid()
             references public.profiles (id) on delete cascade,
  kind       text not null,
  -- Random id kept in the browser's storage; null for server events.
  device     text check (length(device) <= 64),
  detail     jsonb not null default '{}'::jsonb check (length(detail::text) <= 2000),
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now()
);

alter table public.push_events drop constraint if exists push_events_kind_check;
alter table public.push_events add constraint push_events_kind_check
  check (kind in ('on', 'off', 'sign_out', 'restored', 'state', 'gone', 'failed'));

create index if not exists idx_push_events_user_time
  on public.push_events (user_id, created_at desc);

alter table public.push_events enable row level security;

drop policy if exists "push_events_insert_own" on public.push_events;
create policy "push_events_insert_own" on public.push_events
  for insert to authenticated
  with check (user_id = auth.uid() and kind not in ('gone', 'failed'));

drop policy if exists "push_events_select_admin" on public.push_events;
create policy "push_events_select_admin" on public.push_events
  for select to authenticated
  using (public.is_admin());

-- Read the history of one person:
--   select e.created_at at time zone 'Asia/Ho_Chi_Minh' as at,
--          e.kind, e.detail, e.device, e.user_agent
--     from public.push_events e join public.profiles p on p.id = e.user_id
--    where p.full_name ilike '%name%'
--    order by e.created_at desc limit 50;
