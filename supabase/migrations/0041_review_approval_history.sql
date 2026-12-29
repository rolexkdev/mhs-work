-- =============================================================
-- 0041 — Record explicit review decisions in task_logs
--
--   * log_task_change() (from 0040) skips the generic 'status' log
--     when the transaction-local flag app.task_log_skip_status = 'on'.
--   * review_approve() and review_return() (from 0036) set that flag
--     around their status update and write 'review_approved' /
--     'review_returned' rows to task_logs instead, so task history
--     clearly shows the review decision rather than a plain status
--     change.
--   * Backfills existing 'status' (review -> in_progress) log rows
--     that correspond to an approved or returned task_review_requests
--     row.
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0040)
-- BEFORE deploying the app version that uses it.
-- =============================================================

-- Same body as 0040 plus the app.task_log_skip_status guard on status.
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
  if new.status is distinct from old.status
     and coalesce(current_setting('app.task_log_skip_status', true), '') <> 'on' then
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

revoke all on function public.log_task_change() from public, anon, authenticated;

-- Same body as 0036, replacing the generic 'status' log with 'review_approved'.
create or replace function public.review_approve(p_request_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  r   public.task_review_requests;
  t   public.tasks;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  select * into r
    from public.task_review_requests
   where id = p_request_id
   for update;

  if r.id is null then
    raise exception 'Review request not found';
  end if;

  if r.reviewer_id <> uid
     and not public.is_admin()
     and not (
       r.requester_id <> uid
       and exists (
         select 1
           from public.profiles
          where id = uid
            and watch_all_tasks = true
       )
     ) then
    raise exception 'Not allowed to review this request';
  end if;

  if r.status <> 'pending' then
    raise exception 'Review request is no longer pending';
  end if;

  select * into t
    from public.tasks
   where id = r.task_id
     and deleted_at is null
   for update;

  if t.id is null then
    raise exception 'Task not found';
  end if;

  update public.task_review_requests
     set status     = 'approved',
         decided_at = now(),
         decided_by = uid
   where id = r.id;

  perform set_config('app.notify_skip_user', r.requester_id::text, true);
  perform set_config('app.task_log_skip_status', 'on', true);
  update public.tasks set status = 'in_progress' where id = r.task_id;
  perform set_config('app.task_log_skip_status', '', true);
  perform set_config('app.notify_skip_user', '', true);

  insert into public.task_logs (task_id, action, old_value, new_value, created_by)
  values (r.task_id, 'review_approved', to_jsonb(t.status), to_jsonb('in_progress'::text), uid);

  perform public.notify_users(
    array[r.requester_id],
    uid,
    r.task_id,
    'review_approved',
    jsonb_build_object('title', t.title, 'department', t.department)
  );
end;
$$;

-- Same body as 0036, replacing the generic 'status' log with 'review_returned'.
create or replace function public.review_return(
  p_request_id uuid,
  p_reason     text
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  uid              uuid := auth.uid();
  r                public.task_review_requests;
  t                public.tasks;
  v_reason         text := btrim(coalesce(p_reason, ''));
  v_requester_name text;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  if v_reason = '' then
    raise exception 'Return reason is required';
  end if;

  select * into r
    from public.task_review_requests
   where id = p_request_id
   for update;

  if r.id is null then
    raise exception 'Review request not found';
  end if;

  if r.reviewer_id <> uid
     and not public.is_admin()
     and not (
       r.requester_id <> uid
       and exists (
         select 1
           from public.profiles
          where id = uid
            and watch_all_tasks = true
       )
     ) then
    raise exception 'Not allowed to review this request';
  end if;

  if r.status <> 'pending' then
    raise exception 'Review request is no longer pending';
  end if;

  select * into t
    from public.tasks
   where id = r.task_id
     and deleted_at is null
   for update;

  if t.id is null then
    raise exception 'Task not found';
  end if;

  update public.task_review_requests
     set status     = 'returned',
         reason     = v_reason,
         decided_at = now(),
         decided_by = uid
   where id = r.id;

  select coalesce(nullif(btrim(full_name), ''), email)
    into v_requester_name
    from public.profiles
   where id = r.requester_id;

  perform set_config('app.notify_skip_user', r.requester_id::text, true);
  perform set_config('app.task_log_skip_status', 'on', true);
  update public.tasks set status = 'in_progress' where id = r.task_id;
  perform set_config('app.task_log_skip_status', '', true);
  insert into public.task_comments (task_id, user_id, content, mentioned_ids)
  values (
    r.task_id,
    uid,
    '@' || coalesce(v_requester_name, 'user') || ' ' || v_reason,
    array[r.requester_id]
  );
  perform set_config('app.notify_skip_user', '', true);

  insert into public.task_logs (task_id, action, old_value, new_value, created_by)
  values (r.task_id, 'review_returned', to_jsonb(t.status), to_jsonb(left(v_reason, 200)), uid);

  perform public.notify_users(
    array[r.requester_id],
    uid,
    r.task_id,
    'review_returned',
    jsonb_build_object(
      'title',      t.title,
      'department', t.department,
      'reason',     left(v_reason, 200)
    )
  );
end;
$$;

revoke all on function public.review_approve(uuid)       from public, anon;
revoke all on function public.review_return(uuid, text) from public, anon;
grant execute on function public.review_approve(uuid)       to authenticated;
grant execute on function public.review_return(uuid, text) to authenticated;

-- Backfill past approvals that were recorded as plain status changes.
update public.task_logs l
   set action = 'review_approved'
 where l.action = 'status'
   and l.old_value = '"review"'::jsonb
   and l.new_value = '"in_progress"'::jsonb
   and exists (
     select 1
       from public.task_review_requests r
      where r.task_id = l.task_id
        and r.status = 'approved'
        and r.decided_by is not distinct from l.created_by
        and r.decided_at is not null
        and abs(extract(epoch from (l.created_at - r.decided_at))) <= 2
   );

-- Backfill past returns that were recorded as plain status changes.
update public.task_logs l
   set action    = 'review_returned',
       new_value = (
         select case
                  when nullif(btrim(coalesce(r.reason, '')), '') is not null
                    then to_jsonb(left(btrim(r.reason), 200))
                  else null
                end
           from public.task_review_requests r
          where r.task_id = l.task_id
            and r.status = 'returned'
            and r.decided_by is not distinct from l.created_by
            and r.decided_at is not null
            and abs(extract(epoch from (l.created_at - r.decided_at))) <= 2
          order by abs(extract(epoch from (l.created_at - r.decided_at))) asc
          limit 1
       )
 where l.action = 'status'
   and l.old_value = '"review"'::jsonb
   and l.new_value = '"in_progress"'::jsonb
   and exists (
     select 1
       from public.task_review_requests r
      where r.task_id = l.task_id
        and r.status = 'returned'
        and r.decided_by is not distinct from l.created_by
        and r.decided_at is not null
        and abs(extract(epoch from (l.created_at - r.decided_at))) <= 2
   );

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
--
-- begin;
--   do $$
--   declare
--     v_a    uuid := (select id from public.profiles order by created_at limit 1);
--     v_b    uuid := (select id from public.profiles where id <> v_a order by created_at limit 1);
--     v_task uuid;
--     v_req  uuid;
--     v_cnt  integer;
--   begin
--     if v_a is null or v_b is null then
--       raise exception 'Need at least 2 profiles';
--     end if;
--
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     insert into public.tasks (title, department, created_by, assignee_ids)
--     values ('0041 check', 'IT', v_a, array[v_a]) returning id into v_task;
--     v_req := public.review_request_send(v_task, v_b, 'check');
--     delete from public.task_logs where task_id = v_task;
--
--     -- Approve logs 'review_approved' only (no generic 'status').
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     perform public.review_approve(v_req);
--
--     select count(*) into v_cnt from public.task_logs
--      where task_id = v_task and action = 'review_approved' and created_by = v_b;
--     if v_cnt <> 1 then
--       raise exception 'expected 1 review_approved log, got %', v_cnt;
--     end if;
--     select count(*) into v_cnt from public.task_logs
--      where task_id = v_task and action = 'status';
--     if v_cnt <> 0 then
--       raise exception 'expected 0 status logs on approve, got %', v_cnt;
--     end if;
--
--     -- Return logs 'review_returned' with reason (no generic 'status').
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_b, 'round 2');
--     delete from public.task_logs where task_id = v_task;
--
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     perform public.review_return(v_req, 'can bo sung so lieu');
--
--     select count(*) into v_cnt from public.task_logs
--      where task_id = v_task
--        and action = 'review_returned'
--        and created_by = v_b
--        and new_value = '"can bo sung so lieu"'::jsonb;
--     if v_cnt <> 1 then
--       raise exception 'expected 1 review_returned log with reason, got %', v_cnt;
--     end if;
--     select count(*) into v_cnt from public.task_logs
--      where task_id = v_task and action = 'status';
--     if v_cnt <> 0 then
--       raise exception 'expected 0 status logs on return, got %', v_cnt;
--     end if;
--
--     -- Manual status change still logs 'status'.
--     update public.tasks set status = 'done' where id = v_task;
--     select count(*) into v_cnt from public.task_logs
--      where task_id = v_task and action = 'status';
--     if v_cnt <> 1 then
--       raise exception 'expected 1 status log on manual update, got %', v_cnt;
--     end if;
--
--     raise notice 'ok';
--   end $$;
-- rollback;
-- =============================================================
