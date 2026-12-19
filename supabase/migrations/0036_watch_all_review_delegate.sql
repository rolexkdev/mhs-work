-- =============================================================
-- 0036 — Allow watch_all_tasks users to act as delegate reviewers
--
--   * review_approve / review_return — extend permission check so a
--     non-admin user with profiles.watch_all_tasks = true can approve
--     or return a pending review request on behalf of the designated
--     reviewer, except when they are the requester themselves.
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0035)
-- BEFORE deploying the app version that uses it.
-- =============================================================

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
  update public.tasks set status = 'in_progress' where id = r.task_id;
  perform set_config('app.notify_skip_user', '', true);

  perform public.notify_users(
    array[r.requester_id],
    uid,
    r.task_id,
    'review_approved',
    jsonb_build_object('title', t.title, 'department', t.department)
  );
end;
$$;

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
  update public.tasks set status = 'in_progress' where id = r.task_id;
  insert into public.task_comments (task_id, user_id, content, mentioned_ids)
  values (
    r.task_id,
    uid,
    '@' || coalesce(v_requester_name, 'user') || ' ' || v_reason,
    array[r.requester_id]
  );
  perform set_config('app.notify_skip_user', '', true);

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

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
-- Needs at least 3 profiles (1 admin + 2 non-admins).
-- Covers AC-1..AC-4.
--
-- begin;
--   do $$
--   declare
--     v_admin uuid := (select id from public.profiles where role = 'admin' order by created_at limit 1);
--     v_a     uuid := (select id from public.profiles where role <> 'admin' order by created_at limit 1);
--     v_w     uuid := (select id from public.profiles where role <> 'admin' and id <> v_a order by created_at limit 1);
--     v_task  uuid;
--     v_req   uuid;
--     v_cnt   integer;
--     v_st    text;
--     v_dec   uuid;
--   begin
--     if v_admin is null or v_a is null or v_w is null then
--       raise exception 'Need at least 3 profiles (1 admin + 2 non-admins)';
--     end if;
--
--     update public.profiles set department = null, watch_all_tasks = false;
--     update public.profiles set department = 'IT' where id = v_a;
--
--     -- A creates a task and requests review from admin.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     insert into public.tasks (title, department, created_by, assignee_ids)
--     values ('0036 check', 'IT', v_a, array[v_a]) returning id into v_task;
--     v_req := public.review_request_send(v_task, v_admin, 'please review');
--
--     -- AC-4: regular non-admin W (watch_all_tasks = false) cannot approve or return.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
--     begin
--       perform public.review_approve(v_req);
--       raise exception 'AC-4: regular user approve should fail';
--     exception when others then
--       if sqlerrm not like '%Not allowed to review this request%' then raise; end if;
--     end;
--     begin
--       perform public.review_return(v_req, 'nope');
--       raise exception 'AC-4: regular user return should fail';
--     exception when others then
--       if sqlerrm not like '%Not allowed to review this request%' then raise; end if;
--     end;
--
--     -- Grant watch_all_tasks to W (as admin / SQL Editor).
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
--     update public.profiles set watch_all_tasks = true where id = v_w;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
--
--     -- AC-1: W approves A's request on behalf of admin.
--     delete from public.notifications where task_id = v_task;
--     perform public.review_approve(v_req);
--     select status, decided_by into v_st, v_dec
--       from public.task_review_requests where id = v_req;
--     if v_st <> 'approved' or v_dec <> v_w then
--       raise exception 'AC-1: expected approved by W, got % / %', v_st, v_dec;
--     end if;
--     select status into v_st from public.tasks where id = v_task;
--     if v_st <> 'in_progress' then
--       raise exception 'AC-1: expected task in_progress, got %', v_st;
--     end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a and kind = 'review_approved' and actor_id = v_w;
--     if v_cnt <> 1 then raise exception 'AC-1: expected 1 review_approved for A by W, got %', v_cnt; end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a and kind = 'update';
--     if v_cnt <> 0 then raise exception 'AC-1: expected 0 update for A, got %', v_cnt; end if;
--
--     -- AC-2: A sends another request to admin; W returns it with a reason.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_admin, 'round 2');
--     delete from public.notifications where task_id = v_task;
--
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_w, 'role', 'authenticated')::text, true);
--     perform public.review_return(v_req, 'can bo sung so lieu');
--     select status, decided_by into v_st, v_dec
--       from public.task_review_requests where id = v_req;
--     if v_st <> 'returned' or v_dec <> v_w then
--       raise exception 'AC-2: expected returned by W, got % / %', v_st, v_dec;
--     end if;
--     select count(*) into v_cnt from public.task_comments
--      where task_id = v_task and user_id = v_w and v_a = any (mentioned_ids);
--     if v_cnt <> 1 then raise exception 'AC-2: expected 1 return comment by W mentioning A, got %', v_cnt; end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a and kind = 'review_returned' and actor_id = v_w;
--     if v_cnt <> 1 then raise exception 'AC-2: expected 1 review_returned for A by W, got %', v_cnt; end if;
--
--     -- AC-3: W sends a request to A and tries to self-approve / self-return -> blocked.
--     v_req := public.review_request_send(v_task, v_a, 'self check');
--     begin
--       perform public.review_approve(v_req);
--       raise exception 'AC-3: watcher self-approve should fail';
--     exception when others then
--       if sqlerrm not like '%Not allowed to review this request%' then raise; end if;
--     end;
--     begin
--       perform public.review_return(v_req, 'self return');
--       raise exception 'AC-3: watcher self-return should fail';
--     exception when others then
--       if sqlerrm not like '%Not allowed to review this request%' then raise; end if;
--     end;
--
--     raise notice 'ok';
--   end $$;
-- rollback;
-- =============================================================
