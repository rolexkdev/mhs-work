-- =============================================================
-- 0038 — Push task edits to assignees and the department
-- 'update' notifications (someone edited a task, see 0033/0035) are also
-- pushed when the recipient is assigned to the task or belongs to its
-- department (profiles.department = tasks.department). Supervisors who only
-- follow every department (watch_all_tasks) keep them in the bell.
--
-- Two limits keep this quiet:
--   1. Major changes only: a push needs a new status or progress value.
--      Edits of the report, description, note and other fields stay in the
--      bell. notify_task_update() folds a person's edits into one unread
--      row for 10 minutes (an UPDATE), so the trigger also runs on UPDATE and
--      pushes when the folded row gains a status or progress change.
--   2. At most one 'update' push per recipient and task per hour, however
--      many people edit it (task_update_pushes keeps the last push time).
--      Finishing the task (status → done) is always pushed.
-- Other kinds (assigned, comment, mention, review, …) are not limited.
--
-- Same body as 0037 plus the 'update' rules. Idempotent. Run manually in
-- the Supabase SQL Editor (after 0037).
-- =============================================================

-- Last 'update' push per recipient and task (limit 2). Written only by
-- queue_web_push(); no client access.
create table if not exists public.task_update_pushes (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  task_id   uuid not null references public.tasks (id) on delete cascade,
  pushed_at timestamptz not null default now(),
  primary key (user_id, task_id)
);
alter table public.task_update_pushes enable row level security;
revoke all on public.task_update_pushes from anon, authenticated;

-- Status and progress changes an 'update' notification carries ('{}' when
-- none): a pair whose old and new values are equal (folded edits that came
-- back to where they started) does not count.
create or replace function public.update_push_key(p_data jsonb)
returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'status',
      case when p_data ? 'status'
            and p_data -> 'status' is distinct from p_data -> 'old_status'
           then p_data -> 'status' end,
    'progress',
      case when p_data ? 'progress'
            and p_data -> 'progress' is distinct from p_data -> 'old_progress'
           then p_data -> 'progress' end
  ));
$$;

create or replace function public.queue_web_push()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
  v_key    jsonb;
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
  elsif new.kind = 'update' then
    if not exists (select 1
                     from public.tasks t
                     join public.profiles p on p.id = new.user_id
                    where t.id = new.task_id
                      and (new.user_id = any (t.assignee_ids)
                           or (t.department is not null
                               and p.department = t.department))) then
      return new;
    end if;

    -- Limit 1: a new status or progress value, not only text edits.
    v_key := public.update_push_key(new.data);
    if v_key = '{}'::jsonb
       or (tg_op = 'UPDATE' and v_key = public.update_push_key(old.data)) then
      return new;
    end if;

    -- Limit 2: one push per recipient and task per hour. Finishing the task
    -- is always pushed.
    insert into public.task_update_pushes as p (user_id, task_id, pushed_at)
    values (new.user_id, new.task_id, now())
    on conflict (user_id, task_id) do update
      set pushed_at = excluded.pushed_at
      where p.pushed_at <= now() - interval '1 hour'
         or v_key ->> 'status' = 'done';
    if not found then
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
                     'review_approved', 'review_returned', 'update'))
  execute function public.queue_web_push();

-- Folded edits (notify_task_update) rewrite `data` of an unread row; marking
-- a notification read changes only read_at and does not fire this.
drop trigger if exists trg_notification_web_push_fold on public.notifications;
create trigger trg_notification_web_push_fold
  after update of data on public.notifications
  for each row
  when (new.kind = 'update' and new.read_at is null)
  execute function public.queue_web_push();
