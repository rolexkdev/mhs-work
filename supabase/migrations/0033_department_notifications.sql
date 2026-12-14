-- =============================================================
-- 0033 — Department notifications
-- Accounts get a department, and the bell reaches more people:
--   * profiles.department       — the account's department (same values
--     as tasks.department; null = none).
--   * profiles.watch_all_tasks  — supervisors who follow every department.
--   Both are set by admins only, in /accounts.
--
-- Every notification now goes to the "watchers" of the task: its
-- assignees, every account of the task's department, and every account
-- with watch_all_tasks (0025: assignees only). The actor is never told
-- about their own action.
--   * 'created'    — new task. The people it is assigned to get
--     'assigned' instead.
--   * 'assigned'   — someone was added to the task. data.assignee_ids
--     lists who, so the bell can say "to you" or name them.
--   * 'unassigned' — someone was removed from the task; they are told
--     too. data.assignee_ids lists who.
--   * 'due_date'   — the due date changed.
--   * 'comment'    — a new comment.
--   * 'update'     — someone edited the task: status, progress, latest
--     report, title, description, note, category, start date,
--     department, priority, recurrence or meeting.
--   * 'deleted' / 'restored' — the task went to the trash or came back.
--   * 'category_deleted' — a category that still had tasks was deleted.
--     One row per account of that department and per supervisor, not
--     one per task; task_id is null.
--
-- Title, description, note and latest report are auto-saved while
-- typing and the progress dial saves on every step, so an 'update'
-- notification that the recipient has not read yet is updated in place
-- when the same person edits the same task again within 10 minutes,
-- instead of adding a new row.
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0032)
-- BEFORE deploying the app version that uses it.
-- =============================================================

-- ---------- Account department / supervisor flag ----------
alter table public.profiles
  add column if not exists department text,
  add column if not exists watch_all_tasks boolean not null default false;

-- ---------- Profile guard ----------
-- Same body as 0032 plus the two new columns. Service-role clients and
-- the SQL Editor have no JWT, so auth.uid() is null and changes stay
-- allowed for them.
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

  if (new.department is distinct from old.department
      or new.watch_all_tasks is distinct from old.watch_all_tasks)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only administrators may change the department or the supervisor flag.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_guard_protected on public.profiles;
create trigger trg_profiles_guard_protected
  before update on public.profiles
  for each row execute function public.guard_profile_protected_columns();

-- ---------- New notification kinds ----------
alter table public.notifications
  drop constraint if exists notifications_kind_check;
alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('assigned', 'comment', 'due_date', 'update', 'created',
                  'unassigned', 'deleted', 'restored', 'category_deleted'));

-- ---------- Helper: who follows a task ----------
create or replace function public.task_watchers(
  p_assignee_ids uuid[],
  p_department   text
)
returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(u), '{}')
    from (
      select unnest(coalesce(p_assignee_ids, '{}')) as u
      union
      select p.id
        from public.profiles p
       where p.watch_all_tasks
          or (p_department is not null and p.department = p_department)
    ) w;
$$;

revoke all on function public.task_watchers(uuid[], text)
  from public, anon, authenticated;

-- ---------- Tasks: created / assigned / unassigned / due date ----------
create or replace function public.notify_task_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor    uuid := coalesce(auth.uid(), new.created_by);
  added    uuid[];
  removed  uuid[];
  watchers uuid[];
begin
  if new.deleted_at is not null then
    return new;
  end if;

  watchers := public.task_watchers(new.assignee_ids, new.department);

  if tg_op = 'INSERT' then
    added := coalesce(new.assignee_ids, '{}');
    perform public.notify_users(
      added, actor, new.id, 'assigned',
      jsonb_build_object('title', new.title, 'department', new.department,
                         'due_date', new.due_date,
                         'assignee_ids', to_jsonb(added)));
    perform public.notify_users(
      array(select u from unnest(watchers) as u where not (u = any (added))),
      actor, new.id, 'created',
      jsonb_build_object('title', new.title, 'department', new.department,
                         'due_date', new.due_date,
                         'assignee_ids', to_jsonb(added)));
    return new;
  end if;

  -- Trashing and restoring are told by notify_task_trash().
  if old.deleted_at is not null then
    return new;
  end if;

  select coalesce(array_agg(u), '{}') into added
    from unnest(coalesce(new.assignee_ids, '{}')) as u
   where not (u = any (coalesce(old.assignee_ids, '{}')));

  select coalesce(array_agg(u), '{}') into removed
    from unnest(coalesce(old.assignee_ids, '{}')) as u
   where not (u = any (coalesce(new.assignee_ids, '{}')));

  if cardinality(added) > 0 then
    perform public.notify_users(
      watchers, actor, new.id, 'assigned',
      jsonb_build_object('title', new.title, 'department', new.department,
                         'due_date', new.due_date,
                         'assignee_ids', to_jsonb(added)));
  end if;

  -- The people removed are no longer watchers, so add them back. Depth > 1
  -- is remove_profile_from_tasks() (0015) cleaning up a deleted account:
  -- nobody took that person off the task.
  if cardinality(removed) > 0 and pg_trigger_depth() <= 1 then
    perform public.notify_users(
      watchers || removed, actor, new.id, 'unassigned',
      jsonb_build_object('title', new.title, 'department', new.department,
                         'assignee_ids', to_jsonb(removed)));
  end if;

  -- Due date changed. The people just added are skipped: their 'assigned'
  -- notification already carries the due date.
  if new.due_date is distinct from old.due_date then
    perform public.notify_users(
      array(select u from unnest(watchers) as u where not (u = any (added))),
      actor, new.id, 'due_date',
      jsonb_build_object('title', new.title, 'department', new.department,
                         'due_date', new.due_date,
                         'old_due_date', old.due_date));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_notify on public.tasks;
create trigger trg_task_notify
  after insert or update of assignee_ids, due_date on public.tasks
  for each row execute function public.notify_task_change();

-- ---------- Tasks: trash / restore ----------
-- deleted_at only changes through task_trash / task_restore (0024).
create or replace function public.notify_task_trash()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.deleted_at is null) = (new.deleted_at is null) then
    return new;
  end if;

  perform public.notify_users(
    public.task_watchers(new.assignee_ids, new.department),
    auth.uid(), new.id,
    case when new.deleted_at is not null then 'deleted' else 'restored' end,
    jsonb_build_object('title', new.title, 'department', new.department));
  return new;
end;
$$;

drop trigger if exists trg_task_trash_notify on public.tasks;
create trigger trg_task_trash_notify
  after update of deleted_at on public.tasks
  for each row execute function public.notify_task_trash();

-- ---------- Categories: deleted with tasks in it ----------
-- The FK clears category_id on every task of the category. That is told
-- once here (before the tasks lose it, so they can be counted) and
-- skipped by notify_task_update().
create or replace function public.notify_category_deleted()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  select count(*) into n
    from public.tasks
   where category_id = old.id and deleted_at is null;

  -- No signed-in user (SQL Editor, service role): nobody to name.
  if n > 0 and auth.uid() is not null then
    perform public.notify_users(
      public.task_watchers('{}', old.department),
      auth.uid(), null, 'category_deleted',
      jsonb_build_object('category', old.name, 'department', old.department,
                         'task_count', n));
  end if;
  return old;
end;
$$;

drop trigger if exists trg_category_delete_notify on public.task_categories;
create trigger trg_category_delete_notify
  before delete on public.task_categories
  for each row execute function public.notify_category_deleted();

-- ---------- Comments ----------
create or replace function public.notify_task_comment()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = new.task_id;
  if t.id is null or t.deleted_at is not null then
    return new;
  end if;

  perform public.notify_users(
    public.task_watchers(t.assignee_ids, t.department),
    new.user_id, t.id, 'comment',
    jsonb_build_object('title', t.title, 'department', t.department,
                       'comment', left(new.content, 200)));
  return new;
end;
$$;

drop trigger if exists trg_comment_notify on public.task_comments;
create trigger trg_comment_notify
  after insert on public.task_comments
  for each row execute function public.notify_task_comment();

-- ---------- Tasks: edits ----------
-- data: { title, department, old_status, status, old_progress, progress,
--         latest_update, fields }. Only what changed is present; `fields`
-- lists the other edited fields: title, description, note, category,
-- start_date, department, priority, recurrence, meeting.
create or replace function public.notify_task_update()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor          uuid := auth.uid();
  v_fields       text[];
  changes        jsonb;
  report_cleared boolean;
  recipients     uuid[];
  merged         uuid[];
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
    -- Deleting a category or a meeting clears it on all of its tasks (FK
    -- set null): that is not an edit of the task, and the row is already
    -- gone. notify_category_deleted() tells the category case once.
    case when new.category_id is distinct from old.category_id
          and (new.category_id is not null or exists (
                 select 1 from public.task_categories c
                  where c.id = old.category_id))
         then 'category' end,
    case when new.meeting_id is distinct from old.meeting_id
          and (new.meeting_id is not null or exists (
                 select 1 from public.meetings m
                  where m.id = old.meeting_id))
         then 'meeting' end,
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

  if changes = '{}'::jsonb and not report_cleared then
    return new;
  end if;

  select coalesce(array_agg(u), '{}') into recipients
    from unnest(public.task_watchers(new.assignee_ids, new.department)) as u
   where u <> actor;

  -- Fold into the recipient's unread notification about the same task by
  -- the same person: keep the values from before the first change and
  -- every field edited so far.
  with folded as (
    update public.notifications n
       set data = (case when report_cleared
                        then n.data - 'latest_update' else n.data end)
                  || changes
                  || jsonb_build_object('title', new.title,
                                        'department', new.department)
                  || jsonb_strip_nulls(jsonb_build_object(
                       'old_status',   n.data -> 'old_status',
                       'old_progress', n.data -> 'old_progress',
                       'fields', (
                         select jsonb_agg(f)
                           from (
                             select jsonb_array_elements_text(
                                      coalesce(n.data -> 'fields', '[]'::jsonb))
                             union
                             select unnest(v_fields)
                           ) as x (f)
                       ))),
           created_at = now()
     where n.user_id = any (recipients)
       and n.task_id = new.id
       and n.kind = 'update'
       and n.actor_id = actor
       and n.read_at is null
       and n.created_at > now() - interval '10 minutes'
    returning n.user_id
  )
  select coalesce(array_agg(user_id), '{}') into merged from folded;

  if changes <> '{}'::jsonb then
    perform public.notify_users(
      array(select u from unnest(recipients) as u where not (u = any (merged))),
      actor, new.id, 'update',
      changes || jsonb_build_object('title', new.title,
                                    'department', new.department));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_update_notify on public.tasks;
create trigger trg_task_update_notify
  after update of status, manual_progress, latest_update, title, description,
                  note, category_id, start_date, department, priority,
                  recurrence, meeting_id
  on public.tasks
  for each row execute function public.notify_task_update();

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
-- Uses the first three accounts as actor / department colleague /
-- supervisor and a new IT task.
--
-- begin;
--   do $$
--   declare
--     ids     uuid[] := array(select id from public.profiles order by created_at limit 3);
--     v_actor uuid := ids[1];
--     v_mate  uuid := ids[2];
--     v_boss  uuid := ids[3];
--     v_task  uuid;
--     n       integer;
--   begin
--     update public.profiles set department = null, watch_all_tasks = false;
--     update public.profiles set department = 'IT' where id in (v_actor, v_mate);
--     update public.profiles set watch_all_tasks = true where id = v_boss;
--
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_actor)::text, true);
--
--     insert into public.tasks (title, department, created_by, assignee_ids)
--     values ('0033 check', 'IT', v_actor, array[v_actor]) returning id into v_task;
--     select count(*) into n from public.notifications
--      where task_id = v_task and kind = 'created';
--     if n <> 2 then raise exception 'expected 2 created rows, got %', n; end if;
--
--     update public.tasks set manual_progress = 30 where id = v_task;
--     update public.tasks set manual_progress = 50, latest_update = 'Xong phần A',
--                             note = 'x'
--      where id = v_task;
--
--     select count(*) into n from public.notifications
--      where task_id = v_task and kind = 'update';
--     if n <> 2 then raise exception 'expected 2 update rows (mate, boss), got %', n; end if;
--     if exists (select 1 from public.notifications
--                 where task_id = v_task and user_id = v_actor)
--       then raise exception 'actor was notified'; end if;
--     if (select data from public.notifications
--          where task_id = v_task and user_id = v_mate and kind = 'update')
--        <> '{"title":"0033 check","department":"IT","old_progress":0,"progress":50,"latest_update":"Xong phần A","fields":["note"]}'::jsonb
--       then raise exception 'unexpected folded data'; end if;
--
--     insert into public.task_comments (task_id, user_id, content)
--     values (v_task, v_actor, 'ghi chú');
--     select count(*) into n from public.notifications
--      where task_id = v_task and kind = 'comment';
--     if n <> 2 then raise exception 'expected 2 comment rows, got %', n; end if;
--
--     raise notice 'ok';
--   end $$;
-- rollback;
-- =============================================================
