-- =============================================================
-- 0037 — Web push notifications
-- A device (browser or installed web app) that turned on notifications
-- in the bell is stored in push_subscriptions. Bell notifications that
-- concern the recipient directly are pushed to every device of theirs:
--   * assigned / unassigned — they are the one added or removed.
--   * comment / due_date    — on a task they are assigned to.
--   * mention, reply, review_request, review_approved, review_returned.
-- What people only follow (same department, watch_all_tasks) and the
-- kinds update, created, deleted, restored and category_deleted stay in
-- the bell.
--
-- Flow: a trigger on `notifications` queues an HTTP call (pg_net) to the
-- app route POST /api/push with the notification id. pg_net sends it
-- after the transaction commits, so saving never waits for the push,
-- and a rolled back change pushes nothing. The route sends the push and
-- removes devices the push service no longer knows.
--
-- Nothing is pushed until supabase/web-push-setup.sql has been run.
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0036). The
-- app works without it (the bell hides the switch when the RPCs fail).
-- =============================================================

-- ---------- Devices ----------
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  -- Push service URL of the device; unique per browser profile.
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id);

-- Written only through the RPCs below; people read their own devices.
alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

-- Saves this device for the signed-in user. A device used by someone
-- else before (shared computer) moves to the new user.
create or replace function public.push_subscribe(
  p_endpoint   text,
  p_p256dh     text,
  p_auth       text,
  p_user_agent text default null
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if p_endpoint !~ '^https://' then
    raise exception 'Invalid push endpoint';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id    = excluded.user_id,
        p256dh     = excluded.p256dh,
        auth       = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;

-- Forgets this device (turned off, or signing out). Only the endpoint is
-- needed, so a signed-out page cannot be told apart: allow it for the
-- owner only.
create or replace function public.push_unsubscribe(p_endpoint text)
returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions
   where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- ---------- Push the notifications that concern the recipient ----------
create or replace function public.queue_web_push()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  if not exists (select 1 from public.push_subscriptions s
                  where s.user_id = new.user_id) then
    return new;
  end if;

  if new.kind in ('assigned', 'unassigned') then
    if not coalesce(new.data -> 'assignee_ids' ? new.user_id::text, false) then
      return new;
    end if;
  elsif new.kind in ('comment', 'due_date') then
    if not exists (select 1 from public.tasks t
                    where t.id = new.task_id
                      and new.user_id = any (t.assignee_ids)) then
      return new;
    end if;
  end if;

  -- Push must never block saving: no setup yet, pg_net missing, … = skip.
  begin
    select decrypted_secret into v_url
      from vault.decrypted_secrets where name = 'web_push_url';
    select decrypted_secret into v_secret
      from vault.decrypted_secrets where name = 'web_push_secret';
    if v_url is null or v_secret is null then
      return new;
    end if;

    perform net.http_post(
      url     := v_url,
      headers := jsonb_build_object('Content-Type',  'application/json',
                                    'x-push-secret', v_secret),
      body    := jsonb_build_object('notification_id', new.id),
      timeout_milliseconds := 15000
    );
  exception when others then
    raise warning 'queue_web_push: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.queue_web_push() from public, anon, authenticated;

drop trigger if exists trg_notification_web_push on public.notifications;
create trigger trg_notification_web_push
  after insert on public.notifications
  for each row
  when (new.kind in ('assigned', 'unassigned', 'comment', 'due_date',
                     'mention', 'reply', 'review_request',
                     'review_approved', 'review_returned'))
  execute function public.queue_web_push();
