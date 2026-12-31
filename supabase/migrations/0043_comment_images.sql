-- =============================================================
-- 0043 — Images in task comments
--   * task_comments.images: up to 5 {path, width, height}. The files are in
--     the private bucket task-attachments, under
--     comments/<task id>/<author id>/.
--   * A comment may have images and no text; notifications then show
--     '[Hình ảnh]'.
--   * Changing the images marks the comment as edited and adds a row to the
--     edit history: the text, and how many images were added and removed.
--     Removed images themselves are not kept.
--   * Admins may delete files under comments/, because they may delete any
--     comment. The app removes the files after the comment is changed.
--
-- Same bodies as 0035 (touch_task_comment, comment_delete) and 0041
-- (notify_task_comment) except for the images. Idempotent. Run manually in
-- the Supabase SQL Editor AFTER 0042.
-- =============================================================

-- ---------- Column ----------
alter table public.task_comments
  add column if not exists images jsonb not null default '[]'::jsonb;

alter table public.task_comments
  drop constraint if exists task_comments_images_check;
-- Signature of an earlier draft of this migration.
drop function if exists public.comment_images_valid(jsonb, uuid);

-- The app deletes the listed files with the comment, also when an admin
-- deletes it. So a path must point into the author's own folder: otherwise a
-- comment could list a colleague's image and take it down with it.
create or replace function public.comment_images_valid(
  p_images  jsonb,
  p_task_id uuid,
  p_user_id uuid
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_images) <> 'array' then false
    when jsonb_array_length(p_images) > 5 then false
    else coalesce((
      select bool_and(coalesce(
               jsonb_typeof(i -> 'path') = 'string'
               and (i ->> 'path') ~ ('^comments/' || p_task_id || '/' || p_user_id
                                      || '/[A-Za-z0-9_-]+\.[a-z]+$')
               and jsonb_typeof(i -> 'width') = 'number'
               and jsonb_typeof(i -> 'height') = 'number',
             false))
        from jsonb_array_elements(p_images) as i
    ), true)
  end;
$$;

alter table public.task_comments
  add constraint task_comments_images_check
  check (public.comment_images_valid(images, task_id, user_id));

-- ---------- Editing ----------
alter table public.task_comment_edits
  add column if not exists images_added   int not null default 0,
  add column if not exists images_removed int not null default 0;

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

  if new.content is distinct from old.content
     or new.images is distinct from old.images then
    if btrim(new.content) = '' and new.images = '[]'::jsonb then
      raise exception 'Comment content cannot be empty';
    end if;
    new.edited_at := now();
    insert into public.task_comment_edits
      (comment_id, content, edited_by, images_added, images_removed)
    values (
      old.id, old.content, auth.uid(),
      (select count(*) from jsonb_array_elements(new.images) as n
        where not exists (
          select 1 from jsonb_array_elements(old.images) as o
           where o ->> 'path' = n ->> 'path')),
      (select count(*) from jsonb_array_elements(old.images) as o
        where not exists (
          select 1 from jsonb_array_elements(new.images) as n
           where n ->> 'path' = o ->> 'path'))
    );
  end if;

  return new;
end;
$$;

-- ---------- Deleting ----------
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
             images        = '[]'::jsonb,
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

-- ---------- Notifications ----------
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
    'comment',    case
                    when btrim(new.content) = '' and new.images <> '[]'::jsonb
                      then '[Hình ảnh]'
                    else left(new.content, 200)
                  end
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
    from (
      select unnest(public.task_watchers(t.assignee_ids, t.department))
      union
      select unnest(public.task_commenters(t.id))
    ) as w (u)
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

-- ---------- Storage ----------
drop policy if exists "comment_images_delete_admin" on storage.objects;
create policy "comment_images_delete_admin" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-attachments'
    and name like 'comments/%'
    and public.is_admin()
  );

-- PostgREST caches the schema; reload it so the new column is visible.
notify pgrst, 'reload schema';

-- Verification script (run on dev; rolls back).
-- begin;
-- do $test$
-- declare
--   v_task   public.tasks;
--   v_author uuid;
--   v_other  uuid;
--   v_id     uuid;
--   v_img    jsonb;
--   v_row    public.task_comments;
-- begin
--   select id into v_author from public.profiles order by created_at limit 1;
--   select id into v_other  from public.profiles where id <> v_author order by created_at limit 1;
--   perform set_config('request.jwt.claims', json_build_object('sub', v_author, 'role', 'authenticated')::text, true);
--   insert into public.tasks (title, created_by, assignee_ids)
--   values ('QA 0043', v_author, array[v_other]) returning * into v_task;
--   v_img := jsonb_build_array(jsonb_build_object(
--     'path', 'comments/' || v_task.id || '/' || v_author || '/a-1.png', 'width', 10, 'height', 20));
--
--   -- Images without text are saved and notified as [Hình ảnh].
--   insert into public.task_comments (task_id, user_id, content, images)
--   values (v_task.id, v_author, '', v_img) returning id into v_id;
--   assert exists (select 1 from public.notifications
--                   where task_id = v_task.id and user_id = v_other
--                     and kind = 'comment' and data ->> 'comment' = '[Hình ảnh]'), 'notification';
--
--   -- Removing the last image of a comment without text is rejected.
--   begin
--     update public.task_comments set images = '[]' where id = v_id;
--     raise exception 'empty comment accepted';
--   exception when others then
--     assert sqlerrm = 'Comment content cannot be empty', sqlerrm;
--   end;
--
--   -- An image change marks the comment as edited and is counted in the history.
--   update public.task_comments
--      set images = replace((v_img || v_img)::text, 'a-1.png', 'b-1.png')::jsonb
--    where id = v_id;
--   select * into v_row from public.task_comments where id = v_id;
--   assert v_row.edited_at is not null, 'edited_at';
--   assert (select images_added = 2 and images_removed = 1 and content = ''
--             from public.task_comment_edits where comment_id = v_id), 'history of images';
--   update public.task_comments set content = 'text' where id = v_id;
--   assert (select count(*) = 2 and min(images_added + images_removed) = 0
--             from public.task_comment_edits where comment_id = v_id), 'history of text';
--
--   -- Somebody else's image is rejected.
--   begin
--     insert into public.task_comments (task_id, user_id, content, images)
--     values (v_task.id, v_other, 'x', v_img);
--     raise exception 'image of another author accepted';
--   exception when check_violation then null;
--   end;
--
--   -- Bad lists are rejected: another folder, more than 5, not a list.
--   assert not public.comment_images_valid(jsonb_build_array(jsonb_build_object(
--     'path', v_task.id || '/a.png', 'width', 1, 'height', 1)), v_task.id, v_author), 'folder';
--   assert not public.comment_images_valid(v_img || v_img || v_img || v_img || v_img || v_img, v_task.id, v_author), 'six';
--   assert not public.comment_images_valid('{}', v_task.id, v_author), 'object';
--   assert not public.comment_images_valid('[1]', v_task.id, v_author), 'number';
--
--   -- The placeholder kept for replies has no images.
--   insert into public.task_comments (task_id, user_id, content, parent_id)
--   values (v_task.id, v_author, 'reply', v_id);
--   perform public.comment_delete(v_id);
--   select * into v_row from public.task_comments where id = v_id;
--   assert v_row.deleted_at is not null and v_row.images = '[]'::jsonb, 'placeholder';
--   raise notice 'ok';
-- end;
-- $test$;
-- rollback;
