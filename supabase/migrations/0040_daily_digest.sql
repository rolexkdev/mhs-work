-- =============================================================
-- 0040: morning report push.
-- Monday–Saturday at 07:30 Vietnam time (00:30 UTC; pg_cron runs in UTC)
-- pg_cron calls POST <web_push_url>/digest through pg_net. The route
-- (src/app/api/push/digest) sends each person with a device turned on one
-- push: their unfinished tasks by due date and the task activity since the
-- previous report. The page it opens is /morning.
-- Needs the Vault secrets of supabase/web-push-setup.sql (0037).
-- Idempotent: safe to run again.
-- =============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.queue_daily_digest()
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'web_push_url';
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'web_push_secret';
  if v_url is null or v_secret is null then
    return;  -- push not set up (or turned off)
  end if;

  perform net.http_post(
    url     := rtrim(v_url, '/') || '/digest',
    headers := jsonb_build_object('Content-Type',  'application/json',
                                  'x-push-secret', v_secret),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function public.queue_daily_digest() from public, anon, authenticated;

-- cron.schedule with an existing job name replaces that job.
select cron.schedule('daily-digest', '30 0 * * 1-6',
                     'select public.queue_daily_digest()');

-- Check:   select * from cron.job where jobname = 'daily-digest';
--          select status, return_message, start_time from cron.job_run_details
--           order by start_time desc limit 5;
-- Send now (test): select public.queue_daily_digest();
-- Turn off: select cron.unschedule('daily-digest');
