-- =============================================================
-- 0040 — Link tasks to several meetings (task_meetings)
--
--   * task_meetings (task_id, meeting_id) is the source of truth for which
--     meetings discussed a task, recording status, manual_progress, actor
--     and timestamp at the moment the link is added.
--   * tasks.meeting_id stays as a denormalised cache of the task's latest
--     meeting (by meeting_date desc, created_at desc, id desc), maintained
--     by database triggers. Old clients that write tasks.meeting_id go
--     through a bridge trigger that adds/removes the matching link.
--   * log_task_change() (0031) and notify_task_update() (0035) drop their
--     meeting_id branches; task_meetings triggers log action 'meeting' and
--     send/fold the bell 'update' notification (field 'meeting', no web push).
--
-- Idempotent. Run manually in the Supabase SQL Editor BEFORE deploying the
-- app version that reads task_meetings. Works with and without 0037/0038.
-- =============================================================

-- =============================================================
-- Section 1: task_meetings table, index, RLS, realtime
-- =============================================================

create table if not exists public.task_meetings (
  task_id           uuid not null references public.tasks (id) on delete cascade,
  meeting_id        uuid not null references public.meetings (id) on delete cascade,
  added_at          timestamptz default now(),
  added_by          uuid references public.profiles (id) on delete set null,
  recorded_status   public.task_status,
  recorded_progress integer check (
    recorded_progress is null or (recorded_progress >= 0 and recorded_progress <= 100)
  ),
  primary key (task_id, meeting_id)
);

-- Keep reruns over an earlier NOT NULL definition nullable (backfilled links
-- have unknown join dates).
alter table public.task_meetings alter column added_at drop not null;

create index if not exists idx_task_meetings_meeting
  on public.task_meetings (meeting_id, task_id);

alter table public.task_meetings enable row level security;

-- No UPDATE privilege and no UPDATE policy: recorded values are immutable.
revoke all on public.task_meetings from public, anon, authenticated;
grant select, insert, delete on public.task_meetings to authenticated;

drop policy if exists "task_meetings_select_all" on public.task_meetings;
create policy "task_meetings_select_all" on public.task_meetings
  for select to authenticated using (true);

drop policy if exists "task_meetings_insert_all" on public.task_meetings;
create policy "task_meetings_insert_all" on public.task_meetings
  for insert to authenticated with check (true);

drop policy if exists "task_meetings_delete_all" on public.task_meetings;
create policy "task_meetings_delete_all" on public.task_meetings
  for delete to authenticated using (true);

do $$
begin
  alter publication supabase_realtime add table public.task_meetings;
exception when duplicate_object then null;
end $$;

alter table public.task_meetings replica identity full;

-- =============================================================
-- Section 2: One-time backfill (before triggers exist)
-- =============================================================
-- Safe to rerun:
--   1. Existing triggers on task_meetings are dropped first so the backfill
--      cannot write task_logs or notifications even on an empty table.
--   2. Guarded by `not exists (select 1 from public.task_meetings)`: once
--      any link exists, rerunning 0040 skips the backfill completely, so
--      recorded values are untouched and intentionally removed links are
--      never re-added. (If all links were ever removed, the delete trigger
--      already cleared tasks.meeting_id to null, so the query matches 0 rows.)

drop trigger if exists trg_task_meetings_fill_snapshot on public.task_meetings;
drop trigger if exists trg_task_meetings_after_insert on public.task_meetings;
drop trigger if exists trg_task_meetings_after_delete on public.task_meetings;

do $$
begin
  if not exists (select 1 from public.task_meetings) then
    insert into public.task_meetings (
      task_id, meeting_id, added_at, added_by, recorded_status, recorded_progress
    )
    select t.id, t.meeting_id, null, null, null, null
      from public.tasks t
     where t.meeting_id is not null
    on conflict (task_id, meeting_id) do nothing;
  end if;
end $$;

-- =============================================================
-- Section 3: Shared notification helper + recompute helper
-- =============================================================

-- Shared by notify_task_update() and task_meetings triggers: resolves
-- watchers, skips actor / app.notify_skip_user, folds into an unread
-- 'update' notification from the same actor within 10 minutes, and inserts
-- new rows for the remaining recipients.
create or replace function public.notify_task_update_fields(
  p_task_id        uuid,
  p_title          text,
  p_department     text,
  p_assignee_ids   uuid[],
  p_changes        jsonb,
  p_fields         text[],
  p_report_cleared boolean default false
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  actor       uuid := auth.uid();
  v_skip_text text := nullif(coalesce(current_setting('app.notify_skip_user', true), ''), '');
  v_skip      uuid := case when v_skip_text is not null then v_skip_text::uuid else null end;
  recipients  uuid[];
  merged      uuid[];
begin
  -- No signed-in user (SQL Editor, service role, cron): nobody to name.
  if actor is null then
    return;
  end if;

  if p_changes = '{}'::jsonb and not p_report_cleared then
    return;
  end if;

  select coalesce(array_agg(u), '{}') into recipients
    from unnest(public.task_watchers(p_assignee_ids, p_department)) as u
   where u <> actor
     and u is distinct from v_skip;

  if cardinality(recipients) = 0 then
    return;
  end if;

  -- Fold into the recipient's unread notification about the same task by
  -- the same person: keep the values from before the first change and
  -- every field edited so far.
  with folded as (
    update public.notifications n
       set data = (case when p_report_cleared
                        then n.data - 'latest_update' else n.data end)
                  || p_changes
                  || jsonb_build_object('title', p_title,
                                        'department', p_department)
                  || jsonb_strip_nulls(jsonb_build_object(
                       'old_status',   n.data -> 'old_status',
                       'old_progress', n.data -> 'old_progress',
                       'fields', (
                         select jsonb_agg(f)
                           from (
                             select jsonb_array_elements_text(
                                      coalesce(n.data -> 'fields', '[]'::jsonb))
                             union
                             select unnest(p_fields)
                           ) as x (f)
                       ))),
           created_at = now()
     where n.user_id = any (recipients)
       and n.task_id = p_task_id
       and n.kind = 'update'
       and n.actor_id = actor
       and n.read_at is null
       and n.created_at > now() - interval '10 minutes'
    returning n.user_id
  )
  select coalesce(array_agg(user_id), '{}') into merged from folded;

  if p_changes <> '{}'::jsonb then
    perform public.notify_users(
      array(select u from unnest(recipients) as u where not (u = any (merged))),
      actor, p_task_id, 'update',
      p_changes || jsonb_build_object('title', p_title,
                                      'department', p_department));
  end if;
end;
$$;

-- Recomputes tasks.meeting_id from task_meetings for one task.
-- Locks the task row with FOR NO KEY UPDATE first (compatible with FK
-- FOR KEY SHARE locks, while serialising concurrent recomputes) and reads
-- task_meetings in a subsequent statement so READ COMMITTED sees links
-- committed by a racing transaction.
-- Sets transaction-local app.recomputing_task_meeting = 'on' so the bridge
-- trigger on tasks distinguishes this internal recompute from a client write.
create or replace function public.recompute_task_meeting_id(p_task_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_current uuid;
  v_latest  uuid;
  v_prev    text;
begin
  select t.meeting_id
    into v_current
    from public.tasks t
   where t.id = p_task_id
     for no key update;

  if not found then
    return;
  end if;

  select tm.meeting_id
    into v_latest
    from public.task_meetings tm
    join public.meetings m on m.id = tm.meeting_id
   where tm.task_id = p_task_id
   order by m.meeting_date desc, m.created_at desc, m.id desc
   limit 1;

  if v_latest is distinct from v_current then
    v_prev := current_setting('app.recomputing_task_meeting', true);
    perform set_config('app.recomputing_task_meeting', 'on', true);
    update public.tasks
       set meeting_id = v_latest
     where id = p_task_id;
    perform set_config('app.recomputing_task_meeting', coalesce(v_prev, ''), true);
  end if;
end;
$$;

-- =============================================================
-- Section 4: Triggers on task_meetings, meetings, and tasks
-- =============================================================

-- Fill recorded snapshot, actor and timestamp from the database, ignoring
-- whatever values the client sent.
create or replace function public.fill_task_meeting_snapshot()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_status   public.task_status;
  v_progress integer;
begin
  select t.status, t.manual_progress
    into v_status, v_progress
    from public.tasks t
   where t.id = new.task_id;

  new.recorded_status   := v_status;
  new.recorded_progress := v_progress;
  new.added_by          := auth.uid();
  new.added_at          := now();
  return new;
end;
$$;

create trigger trg_task_meetings_fill_snapshot
  before insert on public.task_meetings
  for each row execute function public.fill_task_meeting_snapshot();

-- Statement-level AFTER INSERT trigger: locks all affected tasks in ascending
-- id order (preventing deadlocks on multi-task inserts), recomputes
-- tasks.meeting_id, and records history + bell notification (skipped when the
-- task itself was just created with an initial meeting).
create or replace function public.after_task_meetings_insert()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_creating boolean :=
    coalesce(current_setting('app.creating_task_with_meeting', true), '') = 'on';
  r_task     record;
  r_link     record;
begin
  -- Acquire row locks in deterministic id order before any recompute.
  perform 1
    from public.tasks t
   where t.id in (select distinct task_id from new_rows)
   order by t.id
     for no key update;

  for r_task in
    select distinct task_id from new_rows order by task_id
  loop
    perform public.recompute_task_meeting_id(r_task.task_id);
  end loop;

  if v_creating then
    return null;
  end if;

  for r_link in
    select nr.task_id, nr.meeting_id,
           t.title, t.department, t.assignee_ids, t.deleted_at
      from new_rows nr
      join public.tasks t on t.id = nr.task_id
     order by nr.task_id, nr.meeting_id
  loop
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (r_link.task_id, 'meeting', null, to_jsonb(r_link.meeting_id), v_uid);

    if r_link.deleted_at is null then
      perform public.notify_task_update_fields(
        r_link.task_id,
        r_link.title,
        r_link.department,
        r_link.assignee_ids,
        jsonb_build_object('fields', to_jsonb(array['meeting'])),
        array['meeting'],
        false
      );
    end if;
  end loop;

  return null;
end;
$$;

create trigger trg_task_meetings_after_insert
  after insert on public.task_meetings
  referencing new table as new_rows
  for each statement execute function public.after_task_meetings_insert();

-- Statement-level AFTER DELETE trigger: locks remaining tasks in ascending id
-- order, recomputes tasks.meeting_id, and logs/notifies only when both the
-- task and the meeting still exist (silent on task hard-delete or meeting
-- delete cascade).
create or replace function public.after_task_meetings_delete()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  r_task record;
  r_link record;
begin
  perform 1
    from public.tasks t
   where t.id in (select distinct task_id from old_rows)
   order by t.id
     for no key update;

  for r_task in
    select distinct o.task_id
      from old_rows o
      join public.tasks t on t.id = o.task_id
     order by o.task_id
  loop
    perform public.recompute_task_meeting_id(r_task.task_id);
  end loop;

  for r_link in
    select o.task_id, o.meeting_id,
           t.title, t.department, t.assignee_ids, t.deleted_at
      from old_rows o
      join public.tasks t on t.id = o.task_id
      join public.meetings m on m.id = o.meeting_id
     order by o.task_id, o.meeting_id
  loop
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (r_link.task_id, 'meeting', to_jsonb(r_link.meeting_id), null, v_uid);

    if r_link.deleted_at is null then
      perform public.notify_task_update_fields(
        r_link.task_id,
        r_link.title,
        r_link.department,
        r_link.assignee_ids,
        jsonb_build_object('fields', to_jsonb(array['meeting'])),
        array['meeting'],
        false
      );
    end if;
  end loop;

  return null;
end;
$$;

create trigger trg_task_meetings_after_delete
  after delete on public.task_meetings
  referencing old table as old_rows
  for each statement execute function public.after_task_meetings_delete();

-- Changing a meeting's date can change which meeting is latest for its tasks.
-- No history entry or notification is written.
create or replace function public.recompute_meeting_tasks_on_date_change()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  r record;
begin
  perform 1
    from public.tasks t
   where t.id in (
     select tm.task_id from public.task_meetings tm where tm.meeting_id = new.id
   )
   order by t.id
     for no key update;

  for r in
    select tm.task_id
      from public.task_meetings tm
     where tm.meeting_id = new.id
     order by tm.task_id
  loop
    perform public.recompute_task_meeting_id(r.task_id);
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_meetings_date_recompute_tasks on public.meetings;
create trigger trg_meetings_date_recompute_tasks
  after update of meeting_date on public.meetings
  for each row
  when (new.meeting_date is distinct from old.meeting_date)
  execute function public.recompute_meeting_tasks_on_date_change();

-- Bridge on tasks: turns a client write to tasks.meeting_id into a link
-- insert/delete in task_meetings. Internal recomputes set transaction-local
-- app.recomputing_task_meeting = 'on', which this trigger checks to avoid
-- re-entering the bridge.
create or replace function public.sync_task_meeting_link()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_prev text;
begin
  if coalesce(current_setting('app.recomputing_task_meeting', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.meeting_id is not null then
      v_prev := current_setting('app.creating_task_with_meeting', true);
      perform set_config('app.creating_task_with_meeting', 'on', true);
      insert into public.task_meetings (task_id, meeting_id)
      values (new.id, new.meeting_id)
      on conflict (task_id, meeting_id) do nothing;
      perform set_config('app.creating_task_with_meeting', coalesce(v_prev, ''), true);
    end if;
    return new;
  end if;

  -- UPDATE of meeting_id by a client (old tab).
  if new.meeting_id is not distinct from old.meeting_id then
    return new;
  end if;

  if new.meeting_id is not null then
    insert into public.task_meetings (task_id, meeting_id)
    values (new.id, new.meeting_id)
    on conflict (task_id, meeting_id) do nothing;
    -- If the link already existed, the after-insert trigger did not run;
    -- still recompute so tasks.meeting_id stays at the latest meeting.
    if not found then
      perform public.recompute_task_meeting_id(new.id);
    end if;
  elsif old.meeting_id is not null then
    -- Ignore FK ON DELETE SET NULL when the meeting itself is being deleted;
    -- ON DELETE CASCADE on task_meetings will recompute silently.
    if exists (select 1 from public.meetings m where m.id = old.meeting_id) then
      delete from public.task_meetings
       where task_id = new.id
         and meeting_id = old.meeting_id;
      if not found then
        perform public.recompute_task_meeting_id(new.id);
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_sync_meeting_link on public.tasks;
create trigger trg_tasks_sync_meeting_link
  after insert or update of meeting_id on public.tasks
  for each row execute function public.sync_task_meeting_link();

-- =============================================================
-- Section 5: Replace log_task_change() and notify_task_update()
-- =============================================================

-- Same body as 0031 with the meeting_id branch removed (task_meetings logs it).
create or replace function public.log_task_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  -- Tạo mới
  if (tg_op = 'INSERT') then
    insert into public.task_logs (task_id, action, new_value, created_by)
    values (new.id, 'created', to_jsonb(new.title), uid);
    return new;
  end if;

  -- Cập nhật: ghi từng trường có thay đổi
  if new.status is distinct from old.status then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'status', to_jsonb(old.status), to_jsonb(new.status), uid);
  end if;

  if new.assignee_ids is distinct from old.assignee_ids then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'assignee', to_jsonb(old.assignee_ids), to_jsonb(new.assignee_ids), uid);
  end if;

  if new.title is distinct from old.title then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'title', to_jsonb(old.title), to_jsonb(new.title), uid);
  end if;

  if new.priority is distinct from old.priority then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'priority', to_jsonb(old.priority), to_jsonb(new.priority), uid);
  end if;

  if new.due_date is distinct from old.due_date then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'due_date', to_jsonb(old.due_date), to_jsonb(new.due_date), uid);
  end if;

  if new.start_date is distinct from old.start_date then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'start_date', to_jsonb(old.start_date), to_jsonb(new.start_date), uid);
  end if;

  if new.department is distinct from old.department then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'department', to_jsonb(old.department), to_jsonb(new.department), uid);
  end if;

  -- Names, not ids. A category deleted in the same statement (FK set null)
  -- is no longer visible, hence the fallback label.
  if new.category_id is distinct from old.category_id then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (
      new.id,
      'category',
      case when old.category_id is null then null else to_jsonb(coalesce(
        (select c.name from public.task_categories c where c.id = old.category_id),
        'Hạng mục đã xoá'
      )) end,
      case when new.category_id is null then null else to_jsonb(
        (select c.name from public.task_categories c where c.id = new.category_id)
      ) end,
      uid
    );
  end if;

  if new.manual_progress is distinct from old.manual_progress then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'manual_progress', to_jsonb(old.manual_progress), to_jsonb(new.manual_progress), uid);
  end if;

  if coalesce(new.latest_update, '') is distinct from coalesce(old.latest_update, '') then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'latest_update', to_jsonb(old.latest_update), to_jsonb(new.latest_update), uid);
  end if;

  if coalesce(new.description, '') is distinct from coalesce(old.description, '') then
    insert into public.task_logs (task_id, action, old_value, new_value, created_by)
    values (new.id, 'description', to_jsonb(old.description), to_jsonb(new.description), uid);
  end if;

  return new;
end;
$$;

-- Same body as 0035 with the meeting_id branch removed and the fold/send
-- tail delegated to notify_task_update_fields().
create or replace function public.notify_task_update()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  actor          uuid := auth.uid();
  v_fields       text[];
  changes        jsonb;
  report_cleared boolean;
begin
  -- No signed-in user (SQL Editor, service role, cron): nobody to name.
  if actor is null
     or new.deleted_at is not null
     or old.deleted_at is not null then
    return new;
  end if;

  report_cleared :=
    coalesce(btrim(old.latest_update), '') <> ''
    and coalesce(btrim(new.latest_update), '') = '';

  v_fields := array_remove(array[
    case when new.title is distinct from old.title then 'title' end,
    case when coalesce(new.description, '') is distinct from coalesce(old.description, '')
         then 'description' end,
    case when coalesce(new.note, '') is distinct from coalesce(old.note, '')
         then 'note' end,
    -- Deleting a category clears it on all of its tasks (FK set null): that
    -- is not an edit of the task, and the row is already gone.
    -- notify_category_deleted() tells the category case once.
    case when new.category_id is distinct from old.category_id
          and (new.category_id is not null or exists (
                 select 1 from public.task_categories c
                  where c.id = old.category_id))
         then 'category' end,
    case when new.priority is distinct from old.priority then 'priority' end,
    case when new.recurrence is distinct from old.recurrence then 'recurrence' end,
    case when new.start_date is distinct from old.start_date then 'start_date' end,
    case when new.department is distinct from old.department then 'department' end
  ], null);

  changes := jsonb_strip_nulls(jsonb_build_object(
    'old_status',
      case when new.status is distinct from old.status then old.status end,
    'status',
      case when new.status is distinct from old.status then new.status end,
    'old_progress',
      case when new.manual_progress is distinct from old.manual_progress
           then old.manual_progress end,
    'progress',
      case when new.manual_progress is distinct from old.manual_progress
           then new.manual_progress end,
    'latest_update',
      case when coalesce(btrim(new.latest_update), '') <> ''
            and new.latest_update is distinct from old.latest_update
           then left(btrim(new.latest_update), 200) end,
    'fields',
      case when cardinality(v_fields) > 0 then to_jsonb(v_fields) end
  ));

  perform public.notify_task_update_fields(
    new.id, new.title, new.department, new.assignee_ids,
    changes, v_fields, report_cleared
  );

  return new;
end;
$$;

drop trigger if exists trg_task_update_notify on public.tasks;
create trigger trg_task_update_notify
  after update of status, manual_progress, latest_update, title, description,
                  note, category_id, start_date, department, priority, recurrence
  on public.tasks
  for each row execute function public.notify_task_update();

-- Revoke direct execute rights from clients on all trigger & helper functions.
revoke all on function public.notify_task_update_fields(uuid, text, text, uuid[], jsonb, text[], boolean) from public, anon, authenticated;
revoke all on function public.recompute_task_meeting_id(uuid) from public, anon, authenticated;
revoke all on function public.fill_task_meeting_snapshot() from public, anon, authenticated;
revoke all on function public.after_task_meetings_insert() from public, anon, authenticated;
revoke all on function public.after_task_meetings_delete() from public, anon, authenticated;
revoke all on function public.recompute_meeting_tasks_on_date_change() from public, anon, authenticated;
revoke all on function public.sync_task_meeting_link() from public, anon, authenticated;
revoke all on function public.log_task_change() from public, anon, authenticated;
revoke all on function public.notify_task_update() from public, anon, authenticated;

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
-- Needs at least 2 profiles (1 admin + 1 member).
--
-- begin;
--   do $$
--   declare
--     v_admin  uuid := (select id from public.profiles where role = 'admin' order by created_at limit 1);
--     v_member uuid := (select id from public.profiles where role <> 'admin' order by created_at limit 1);
--     v_m1     uuid;
--     v_m2     uuid;
--     v_task   uuid;
--     v_link   public.task_meetings;
--     v_mid    uuid;
--   begin
--     perform set_config('request.jwt.claims',
--       json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
--     set local role authenticated;
--     insert into public.meetings (title, meeting_date, created_by)
--     values ('M1', '2026-10-01T00:00:00Z', v_member) returning id into v_m1;
--     insert into public.meetings (title, meeting_date, created_by)
--     values ('M2', '2026-11-01T00:00:00Z', v_member) returning id into v_m2;
--     insert into public.tasks (title, department, status, manual_progress, meeting_id, created_by, assignee_ids)
--     values ('Check 0040', 'IT', 'in_progress', 20, v_m1, v_member, array[v_admin]) returning id into v_task;
--     insert into public.task_meetings (task_id, meeting_id, recorded_status, recorded_progress)
--     values (v_task, v_m2, 'done', 99);
--     select * into v_link from public.task_meetings where task_id = v_task and meeting_id = v_m2;
--     if v_link.recorded_status <> 'in_progress' or v_link.recorded_progress <> 20 or v_link.added_by <> v_member then
--       raise exception 'snapshot not filled from DB: %', v_link;
--     end if;
--     select meeting_id into v_mid from public.tasks where id = v_task;
--     if v_mid <> v_m2 then raise exception 'expected latest meeting %, got %', v_m2, v_mid; end if;
--     raise notice 'ok';
--   end $$;
-- rollback;
