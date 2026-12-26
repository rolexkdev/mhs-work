-- =============================================================
-- 0041 — Commenting on a task follows it
-- Whoever has a comment on a task (top level or reply, not deleted) is now
-- told in the bell about:
--   * new comments on the task ('comment');
--   * status and progress changes ('update'). Edits of the report, title,
--     description, … still go to task_watchers() only.
-- Deleting all of one's comments on the task stops this. Existing comments
-- count. No new table or notification kind.
--
-- task_watchers() is unchanged, so the other kinds (assigned, due_date,
-- deleted, …) and the web push rules (0038) are unchanged too: people who
-- only commented get these in the bell, not as a push.
--
-- Same bodies as 0035 (notify_task_comment) and 0040
-- (notify_task_update_fields) except for the recipients. Idempotent. Run
-- manually in the Supabase SQL Editor AFTER 0040.
-- =============================================================

create index if not exists idx_comments_task_user
  on public.task_comments (task_id, user_id) where deleted_at is null;

-- ---------- Helper: who commented on a task ----------
create or replace function public.task_commenters(p_task_id uuid)
returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct c.user_id), '{}')
    from public.task_comments c
   where c.task_id = p_task_id
     and c.deleted_at is null;
$$;

revoke all on function public.task_commenters(uuid)
  from public, anon, authenticated;

-- ---------- Comments ----------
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

-- ---------- Tasks: edits ----------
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
    from (
      select unnest(public.task_watchers(p_assignee_ids, p_department))
      union
      -- Commenters: status and progress changes only.
      select unnest(public.task_commenters(p_task_id))
       where p_changes ?| array['status', 'old_status', 'progress', 'old_progress']
    ) as w (u)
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
