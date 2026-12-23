-- =============================================================
-- Web push setup: run once in the Supabase SQL Editor AFTER migration
-- 0037 and after the app is deployed with the push env variables:
--   NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  (npx web-push generate-vapid-keys)
--   PUSH_WEBHOOK_SECRET                              (any long random string)
-- Fill in the same PUSH_WEBHOOK_SECRET below. Do NOT commit a copy with
-- the real secret filled in.
-- =============================================================

create extension if not exists pg_net;

-- Remove old values first so this script can be run again.
delete from vault.secrets where name in ('web_push_url', 'web_push_secret');

select vault.create_secret('https://mhs-work.vercel.app/api/push', 'web_push_url');
select vault.create_secret('<PUSH_WEBHOOK_SECRET>', 'web_push_secret');

-- Check (after a notification for someone with a device turned on):
--   select * from public.push_subscriptions order by updated_at desc;
--   select status_code, content, error_msg from net._http_response
--    order by created desc limit 5;
-- Turn pushes off: delete from vault.secrets where name = 'web_push_url';
-- The morning report (0040) uses the same two secrets: no extra setup.
