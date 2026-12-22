-- =============================================================
-- 0038 — Push task edits to assignees and the department
-- 'update' notifications (someone edited a task: status, progress,
-- latest report, or other fields, see 0033) are now also pushed when the
-- recipient is assigned to the task or belongs to its department
-- (profiles.department = tasks.department). Supervisors who only follow
-- every department (watch_all_tasks) keep them in the bell.
--
-- notify_task_update() folds further edits by the same person into the
-- recipient's unread row for 10 minutes (an UPDATE, not an INSERT), so
-- one round of edits sends one push, not one per auto-save.
--
-- Same body as 0037 plus the 'update' rule. Idempotent. Run manually in
-- the Supabase SQL Editor (after 0037).
-- =============================================================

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
