-- =============================================================
-- 0035 — Comment mentions, one-level replies, and task review requests
--
--   * task_comments.parent_id     — one-level reply to a top-level comment.
--   * task_comments.mentioned_ids — user ids mentioned in the comment.
--   * task_comments.deleted_at    — soft-delete marker when a top-level
--     comment still has replies (content & edit history are cleared).
--   * comment_delete(p_comment_id) — security definer RPC: soft-deletes a
--     top-level comment with replies (clearing content/edits), hard-deletes
--     otherwise, and cleans up an orphaned placeholder when its last reply
--     is removed. Drops the direct DELETE policy comments_delete_own_or_admin
--     so deletes go only through comment_delete.
--   * task_review_requests        — explicit review requests to one person
--     (pending / approved / returned / cancelled), with realtime enabled.
--   * review_request_send / review_approve / review_return — security
--     definer RPCs managing task status, request state, and notifications.
--   * Leaving status 'review' any other way or trashing cancels any pending
--     request.
--   * notify_task_comment fires on insert and on update of mentioned_ids
--     (new ids only), enforcing one notification per person by priority:
--     review_* > mention > reply > comment / update, never the actor.
--
-- Idempotent. Run manually in the Supabase SQL Editor (after 0034)
-- BEFORE deploying the app version that uses it.
-- =============================================================

-- =============================================================
-- Section 1: task_comments — replies, mentions, soft delete
-- =============================================================

alter table public.task_comments
  add column if not exists parent_id uuid
    references public.task_comments (id) on delete cascade,
  add column if not exists mentioned_ids uuid[] not null default '{}',
  add column if not exists deleted_at timestamptz;

create index if not exists idx_comments_parent
  on public.task_comments (parent_id) where parent_id is not null;

-- Enforce one-level replies on insert and update.
create or replace function public.check_task_comment_parent()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_parent public.task_comments;
begin
  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'A comment cannot reply to itself';
  end if;

  select * into v_parent
    from public.task_comments
   where id = new.parent_id;

  if v_parent.id is null then
    raise exception 'Parent comment not found';
  end if;

  if v_parent.task_id is distinct from new.task_id then
    raise exception 'Reply must belong to the same task as its parent comment';
  end if;

  if v_parent.parent_id is not null then
    raise exception 'Replies can only be one level deep';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_check_task_comment_parent on public.task_comments;
create trigger trg_check_task_comment_parent
  before insert or update of parent_id, task_id on public.task_comments
  for each row execute function public.check_task_comment_parent();

-- Replaces 0028 touch_task_comment: guards immutable columns and deleted_at,
-- skips edit history during soft delete, and blocks editing a deleted comment.
create or replace function public.touch_task_comment()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_deleting boolean :=
    coalesce(current_setting('app.comment_delete', true), '') = 'on';
begin
  if new.task_id is distinct from old.task_id
     or new.user_id is distinct from old.user_id
     or new.parent_id is distinct from old.parent_id then
    raise exception 'task_id, user_id and parent_id of a comment cannot change';
  end if;

  if new.deleted_at is distinct from old.deleted_at and not v_deleting then
    raise exception 'Use comment_delete to delete a comment';
  end if;

  if old.deleted_at is not null then
    raise exception 'Cannot edit a deleted comment';
  end if;

  -- Soft delete clears content without recording edit history.
  if new.deleted_at is not null then
    return new;
  end if;

  if new.content is distinct from old.content then
    if btrim(new.content) = '' then
      raise exception 'Comment content cannot be empty';
    end if;
    new.edited_at := now();
    insert into public.task_comment_edits (comment_id, content, edited_by)
    values (old.id, old.content, auth.uid());
  end if;

  return new;
end;
$$;

drop trigger if exists trg_touch_task_comment on public.task_comments;
create trigger trg_touch_task_comment
  before update on public.task_comments
  for each row execute function public.touch_task_comment();

-- Delete a comment (author or admin). Keeps a placeholder when a top-level
-- comment still has replies; removes the placeholder when its last reply goes.
create or replace function public.comment_delete(p_comment_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c   public.task_comments;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  select * into c
    from public.task_comments
   where id = p_comment_id
   for update;

  if c.id is null or c.deleted_at is not null then
    return;
  end if;

  if c.user_id <> uid and not public.is_admin() then
    raise exception 'Not allowed to delete this comment';
  end if;

  if c.parent_id is null then
    if exists (
      select 1 from public.task_comments where parent_id = c.id
    ) then
      perform set_config('app.comment_delete', 'on', true);
      delete from public.task_comment_edits where comment_id = c.id;
      update public.task_comments
         set content       = '',
             mentioned_ids = '{}',
             edited_at     = null,
             deleted_at    = now()
       where id = c.id;
      perform set_config('app.comment_delete', 'off', true);
    else
      delete from public.task_comments where id = c.id;
    end if;
  else
    delete from public.task_comments where id = c.id;
    -- Clean up an orphaned soft-deleted parent when its last reply is gone.
    delete from public.task_comments p
     where p.id = c.parent_id
       and p.deleted_at is not null
       and not exists (
         select 1 from public.task_comments r where r.parent_id = p.id
       );
  end if;
end;
$$;

revoke all on function public.comment_delete(uuid) from public, anon;
grant execute on function public.comment_delete(uuid) to authenticated;

-- Direct DELETE would cascade and wipe other people's replies; force deletes
-- through comment_delete().
drop policy if exists "comments_delete_own_or_admin" on public.task_comments;

-- =============================================================
-- Section 2: task_review_requests table, RLS, realtime, cancel trigger
-- =============================================================

create table if not exists public.task_review_requests (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references public.tasks (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  reviewer_id  uuid not null references public.profiles (id) on delete cascade,
  note         text,
  status       text not null default 'pending'
                 check (status in ('pending', 'approved', 'returned', 'cancelled')),
  reason       text,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid references public.profiles (id) on delete set null
);

create index if not exists idx_review_requests_task
  on public.task_review_requests (task_id, created_at desc);

create unique index if not exists idx_review_requests_task_pending
  on public.task_review_requests (task_id) where status = 'pending';

create index if not exists idx_review_requests_reviewer_pending
  on public.task_review_requests (reviewer_id, created_at desc) where status = 'pending';

alter table public.task_review_requests enable row level security;

drop policy if exists "review_requests_select_all" on public.task_review_requests;
create policy "review_requests_select_all" on public.task_review_requests
  for select to authenticated using (true);

do $$
begin
  alter publication supabase_realtime add table public.task_review_requests;
exception when duplicate_object then null;
end $$;

alter table public.task_review_requests replica identity full;

-- Cancel any pending request when the task leaves 'review' or is trashed.
create or replace function public.cancel_pending_review_on_task_change()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if (old.status = 'review' and new.status is distinct from 'review')
     or (old.deleted_at is null and new.deleted_at is not null) then
    update public.task_review_requests
       set status     = 'cancelled',
           decided_at = now(),
           decided_by = auth.uid()
     where task_id = new.id
       and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_task_cancel_review on public.tasks;
create trigger trg_task_cancel_review
  after update of status, deleted_at on public.tasks
  for each row execute function public.cancel_pending_review_on_task_change();

-- =============================================================
-- Section 3: notifications — new kinds & updated triggers
-- =============================================================

alter table public.notifications
  drop constraint if exists notifications_kind_check;
alter table public.notifications
  add constraint notifications_kind_check
  check (kind in (
    'assigned', 'comment', 'due_date', 'update', 'created',
    'unassigned', 'deleted', 'restored', 'category_deleted',
    'mention', 'reply',
    'review_request', 'review_approved', 'review_returned'
  ));

-- Comments: insert notifies by priority mention > reply > comment (one row per
-- user); update of mentioned_ids notifies only newly added users. Respects the
-- transaction-local app.notify_skip_user flag set by review RPCs.
create or replace function public.notify_task_comment()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  t                    public.tasks;
  v_skip_text          text := nullif(coalesce(current_setting('app.notify_skip_user', true), ''), '');
  v_skip               uuid := case when v_skip_text is not null then v_skip_text::uuid else null end;
  v_data               jsonb;
  v_mentions           uuid[];
  v_notified           uuid[];
  v_parent_author      uuid;
  v_comment_recipients uuid[];
begin
  if new.deleted_at is not null then
    return new;
  end if;

  select * into t from public.tasks where id = new.task_id;
  if t.id is null or t.deleted_at is not null then
    return new;
  end if;

  v_data := jsonb_build_object(
    'title',      t.title,
    'department', t.department,
    'comment',    left(new.content, 200)
  );

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(distinct u), '{}') into v_mentions
      from unnest(coalesce(new.mentioned_ids, '{}')) as u
     where not (u = any (coalesce(old.mentioned_ids, '{}')))
       and u is distinct from new.user_id
       and u is distinct from v_skip;

    if cardinality(v_mentions) > 0 then
      perform public.notify_users(v_mentions, new.user_id, t.id, 'mention', v_data);
    end if;
    return new;
  end if;

  -- INSERT: mention > reply > comment
  select coalesce(array_agg(distinct u), '{}') into v_mentions
    from unnest(coalesce(new.mentioned_ids, '{}')) as u
   where u is distinct from new.user_id
     and u is distinct from v_skip;

  if cardinality(v_mentions) > 0 then
    perform public.notify_users(v_mentions, new.user_id, t.id, 'mention', v_data);
  end if;

  v_notified := v_mentions;

  if new.parent_id is not null then
    select c.user_id into v_parent_author
      from public.task_comments c
     where c.id = new.parent_id
       and c.deleted_at is null;

    if v_parent_author is not null
       and v_parent_author is distinct from new.user_id
       and v_parent_author is distinct from v_skip
       and not (v_parent_author = any (v_notified)) then
      perform public.notify_users(
        array[v_parent_author], new.user_id, t.id, 'reply', v_data
      );
      v_notified := array_append(v_notified, v_parent_author);
    end if;
  end if;

  select coalesce(array_agg(u), '{}') into v_comment_recipients
    from unnest(public.task_watchers(t.assignee_ids, t.department)) as u
   where u is distinct from new.user_id
     and u is distinct from v_skip
     and not (u = any (v_notified));

  if cardinality(v_comment_recipients) > 0 then
    perform public.notify_users(
      v_comment_recipients, new.user_id, t.id, 'comment', v_data
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_comment_notify on public.task_comments;
create trigger trg_comment_notify
  after insert or update of mentioned_ids on public.task_comments
  for each row execute function public.notify_task_comment();

-- Same body as 0033 plus the transaction-local app.notify_skip_user filter so
-- review RPCs do not send a duplicate 'update' notification to the person who
-- receives review_request / review_approved / review_returned.
create or replace function public.notify_task_update()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  actor          uuid := auth.uid();
  v_skip_text    text := nullif(coalesce(current_setting('app.notify_skip_user', true), ''), '');
  v_skip         uuid := case when v_skip_text is not null then v_skip_text::uuid else null end;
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
   where u <> actor
     and u is distinct from v_skip;

  if cardinality(recipients) = 0 then
    return new;
  end if;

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

-- =============================================================
-- Section 4: review RPCs
-- =============================================================

create or replace function public.review_request_send(
  p_task_id     uuid,
  p_reviewer_id uuid,
  p_note        text default null
)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  uid      uuid := auth.uid();
  t        public.tasks;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
  v_req_id uuid;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  if p_reviewer_id is null then
    raise exception 'Reviewer is required';
  end if;

  if p_reviewer_id = uid then
    raise exception 'Cannot request a review from yourself';
  end if;

  if not exists (select 1 from public.profiles where id = p_reviewer_id) then
    raise exception 'Reviewer not found';
  end if;

  select * into t
    from public.tasks
   where id = p_task_id
     and deleted_at is null
   for update;

  if t.id is null then
    raise exception 'Task not found';
  end if;

  -- Cancel any existing pending request before creating the new one.
  update public.task_review_requests
     set status     = 'cancelled',
         decided_at = now(),
         decided_by = uid
   where task_id = p_task_id
     and status = 'pending';

  insert into public.task_review_requests (
    task_id, requester_id, reviewer_id, note, status
  )
  values (p_task_id, uid, p_reviewer_id, v_note, 'pending')
  returning id into v_req_id;

  if t.status is distinct from 'review' then
    perform set_config('app.notify_skip_user', p_reviewer_id::text, true);
    update public.tasks set status = 'review' where id = p_task_id;
    perform set_config('app.notify_skip_user', '', true);
  end if;

  perform public.notify_users(
    array[p_reviewer_id],
    uid,
    p_task_id,
    'review_request',
    jsonb_strip_nulls(jsonb_build_object(
      'title',      t.title,
      'department', t.department,
      'note',       left(v_note, 200)
    ))
  );

  return v_req_id;
end;
$$;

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

  if r.reviewer_id <> uid and not public.is_admin() then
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

  if r.reviewer_id <> uid and not public.is_admin() then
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

revoke all on function public.review_request_send(uuid, uuid, text) from public, anon;
revoke all on function public.review_approve(uuid)                   from public, anon;
revoke all on function public.review_return(uuid, text)             from public, anon;
grant execute on function public.review_request_send(uuid, uuid, text) to authenticated;
grant execute on function public.review_approve(uuid)                   to authenticated;
grant execute on function public.review_return(uuid, text)             to authenticated;

-- =============================================================
-- Verification (run in the SQL Editor; everything is rolled back).
-- Needs at least 3 profiles (at least one admin and one non-admin).
-- Covers AC-1..AC-5, AC-8..AC-11.
--
-- begin;
--   do $$
--   declare
--     v_admin uuid := (select id from public.profiles where role = 'admin' order by created_at limit 1);
--     v_a     uuid := (select id from public.profiles where id <> v_admin order by created_at limit 1);
--     v_b     uuid := (select id from public.profiles where id not in (v_admin, v_a) order by created_at limit 1);
--     v_task  uuid;
--     v_c1    uuid;
--     v_r1    uuid;
--     v_req   uuid;
--     v_cnt   integer;
--     v_st    text;
--   begin
--     if v_admin is null or v_a is null or v_b is null then
--       raise exception 'Need at least 3 profiles (1 admin + 2 others)';
--     end if;
--
--     -- Isolate watchers: A and B are watchers of IT, admin is not.
--     update public.profiles set department = null, watch_all_tasks = false;
--     update public.profiles set department = 'IT' where id in (v_a, v_b);
--
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--
--     insert into public.tasks (title, department, created_by, assignee_ids)
--     values ('0035 check', 'IT', v_a, array[v_a]) returning id into v_task;
--     delete from public.notifications where task_id = v_task;
--
--     -- AC-1 & AC-3: A mentions B (watcher); B gets 1 mention, 0 comment.
--     insert into public.task_comments (task_id, user_id, content, mentioned_ids)
--     values (v_task, v_a, '@B xem giup', array[v_b]) returning id into v_c1;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_b and kind = 'mention';
--     if v_cnt <> 1 then raise exception 'AC-1: expected 1 mention for B, got %', v_cnt; end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_b and kind = 'comment';
--     if v_cnt <> 0 then raise exception 'AC-3: expected 0 comment for B, got %', v_cnt; end if;
--
--     -- AC-2: A edits comment to also mention admin; only admin gets new mention.
--     update public.task_comments
--        set content = '@B @Admin xem giup', mentioned_ids = array[v_b, v_admin]
--      where id = v_c1;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_b and kind = 'mention';
--     if v_cnt <> 1 then raise exception 'AC-2: B should still have 1 mention, got %', v_cnt; end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_admin and kind = 'mention';
--     if v_cnt <> 1 then raise exception 'AC-2: admin should have 1 mention, got %', v_cnt; end if;
--
--     -- AC-4: B replies to A's comment; A gets reply (0 comment). Reply-to-reply blocked.
--     delete from public.notifications where task_id = v_task;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     insert into public.task_comments (task_id, user_id, parent_id, content)
--     values (v_task, v_b, v_c1, 'da xem') returning id into v_r1;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a and kind = 'reply';
--     if v_cnt <> 1 then raise exception 'AC-4: expected 1 reply for A, got %', v_cnt; end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a and kind = 'comment';
--     if v_cnt <> 0 then raise exception 'AC-4: expected 0 comment for A, got %', v_cnt; end if;
--     begin
--       insert into public.task_comments (task_id, user_id, parent_id, content)
--       values (v_task, v_a, v_r1, 'nested');
--       raise exception 'AC-4: nested reply was allowed';
--     exception when raise_exception then
--       if sqlerrm like '%was allowed' then raise; end if;
--     end;
--
--     -- AC-5: A deletes top-level comment with reply -> placeholder, edits wiped.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     perform public.comment_delete(v_c1);
--     if not exists (select 1 from public.task_comments
--                     where id = v_c1 and deleted_at is not null and content = '') then
--       raise exception 'AC-5: expected soft-deleted placeholder';
--     end if;
--     if exists (select 1 from public.task_comment_edits where comment_id = v_c1) then
--       raise exception 'AC-5: edit history was not cleared';
--     end if;
--     -- Deleting last reply removes placeholder too.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     perform public.comment_delete(v_r1);
--     if exists (select 1 from public.task_comments where id = v_c1) then
--       raise exception 'AC-5: orphaned placeholder was not removed';
--     end if;
--
--     -- AC-6 & AC-8: A sends review to B; B gets review_request only; B approves -> in_progress, A gets review_approved only.
--     delete from public.notifications where task_id = v_task;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_b, 'nho duyet');
--     if (select status::text from public.tasks where id = v_task) <> 'review' then
--       raise exception 'AC-6: task status should be review';
--     end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_b;
--     if v_cnt <> 1 or not exists (
--       select 1 from public.notifications
--        where task_id = v_task and user_id = v_b and kind = 'review_request'
--     ) then
--       raise exception 'AC-6: B should get only review_request';
--     end if;
--
--     delete from public.notifications where task_id = v_task;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     perform public.review_approve(v_req);
--     if (select status::text from public.tasks where id = v_task) <> 'in_progress' then
--       raise exception 'AC-8: task status should be in_progress';
--     end if;
--     if (select status from public.task_review_requests where id = v_req) <> 'approved' then
--       raise exception 'AC-8: request should be approved';
--     end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a;
--     if v_cnt <> 1 or not exists (
--       select 1 from public.notifications
--        where task_id = v_task and user_id = v_a and kind = 'review_approved'
--     ) then
--       raise exception 'AC-8: A should get only review_approved, got %', v_cnt;
--     end if;
--
--     -- AC-9: A sends again; B returns with reason -> in_progress, comment mentioning A, A gets review_returned only.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_b, null);
--     delete from public.notifications where task_id = v_task;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
--     perform public.review_return(v_req, 'sua muc 2');
--     if (select status::text from public.tasks where id = v_task) <> 'in_progress' then
--       raise exception 'AC-9: task status should be in_progress';
--     end if;
--     if not exists (
--       select 1 from public.task_comments
--        where task_id = v_task and user_id = v_b and v_a = any (mentioned_ids)
--     ) then
--       raise exception 'AC-9: return comment mentioning A missing';
--     end if;
--     select count(*) into v_cnt from public.notifications
--      where task_id = v_task and user_id = v_a;
--     if v_cnt <> 1 or not exists (
--       select 1 from public.notifications
--        where task_id = v_task and user_id = v_a and kind = 'review_returned'
--     ) then
--       raise exception 'AC-9: A should get only review_returned, got %', v_cnt;
--     end if;
--
--     -- AC-10: non-reviewer non-admin cannot approve; admin can.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_b, null);
--     begin
--       perform public.review_approve(v_req);
--       raise exception 'AC-10: requester was allowed to approve';
--     exception when raise_exception then
--       if sqlerrm like '%was allowed%' then raise; end if;
--     end;
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
--     perform public.review_approve(v_req);
--     if (select status from public.task_review_requests where id = v_req) <> 'approved' then
--       raise exception 'AC-10: admin approve failed';
--     end if;
--
--     -- AC-11: leaving status review cancels pending request.
--     perform set_config('request.jwt.claims',
--                        json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
--     v_req := public.review_request_send(v_task, v_b, null);
--     update public.tasks set status = 'in_progress' where id = v_task;
--     select status into v_st from public.task_review_requests where id = v_req;
--     if v_st <> 'cancelled' then
--       raise exception 'AC-11: expected cancelled, got %', v_st;
--     end if;
--
--     raise notice 'ok';
--   end $$;
-- rollback;
-- =============================================================
