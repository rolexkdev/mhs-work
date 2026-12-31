# AGENTS.md

Guidance for AI coding agents (Claude Code, Antigravity, …) working in this repository.

## Overview
TaskApp: internal task manager (≤ 30 users), flow Meeting → Task → Progress → Review → Done.
Next.js 15 (App Router) + Supabase (Postgres, Auth, Storage, Realtime, RLS). No backend server:
only Supabase Edge Functions (`supabase/functions/`) and the Zalo proxy `zalo-bridge/`.

## Commands (Node ≥ 22)
- `npm run dev` / `build` / `lint` / `lint:fix` / `typecheck`. No test suite: after changes run `typecheck` and `lint`.
- Test on the local Supabase copy, never production: `npm run db:start`, `db:pull`, `db:restore` (README). Run new migrations locally first.

## Structure
- `src/app/(app)/`: authenticated routes (dashboard, meetings, tasks, documents, updates, tools, accounts = admin only); `src/app/login/`.
- `src/modules/<domain>/`: feature code, TanStack Query hooks (`hooks.ts`, `*-hooks.ts`) and components.
- `src/lib/supabase/`: `client.ts` (browser), `server.ts` (server), `admin.ts` (service role, bypasses RLS).
- `src/lib/query-keys.ts` (all query keys), `src/lib/errors.ts` (`friendlyError()`), `src/store/ui-store.ts` (Zustand UI state).
- `src/types/database.ts`: hand-maintained `Database` types. `src/components/ui/`: shadcn. `realtime-sync.tsx`: Realtime → query invalidation.
- `supabase/migrations/00NN_*.sql`: schema history (the source of truth for the domain rules below).

## Conventions
- Server state via TanStack Query hooks using `queryKeys` (no inline arrays); mutation errors via `toast.error(friendlyError(err))`. UI-only state in Zustand.
- Client hooks: `createClient()` from `@/lib/supabase/client`, typed with `Database`.
- Use the `@/` alias and `cn()` from `@/lib/utils`; add UI primitives via shadcn, not by hand.
- UI text in Vietnamese; code, comments, docs, commits, branches and PRs in English.
- DB change: new migration with the next number, idempotent (`drop … if exists` / `create or replace`), and update `src/types/database.ts`. Migrations are applied manually in the SQL Editor: never assume they ran.

## Git
- Never commit to `main`; branch + PR. Branch `<type>/<kebab-description>` (lowercase ASCII), one topic, off the latest `main`.
- Types: feat, fix, refactor, perf, docs, style, test, chore, ci.
- Conventional Commits `<type>(<scope>): <summary>`: imperative, lowercase, no period, ≤ 72 chars. Scopes e.g. tasks, meetings, dashboard, accounts, auth, db, zalo, zalo-bridge. Breaking change: `!` plus a `BREAKING CHANGE:` footer.
- One logical change per commit; no secrets, ignored files or unrelated edits.

## Security
- `SUPABASE_SERVICE_ROLE_KEY` is server-only: import `@/lib/supabase/admin` only from Server Actions / Route Handlers, never from `"use client"`.
- Never read or commit `.env.local`, `backup-*.json`, `tai-khoan-nhan-vien.csv`; use `.env.example`.

## Domain rules (read the named migration before changing one)
- RLS: no teams; every authenticated user views and edits all tasks (0007, 0009), history in `task_logs`. Admin-only features are enforced in the app and via the admin client.
- Tasks are soft-deleted (0024) via the `task_trash` RPC; every task query filters `deleted_at is null`. Only admins restore or hard-delete.
- Notifications (0025, 0033, 0035) are written only by DB triggers, never for the actor, to `task_watchers()` (assignees, same-department members, `watch_all_tasks`). People with a comment on the task (`task_commenters()`, 0041) also get `comment`, and `update` when status or progress changes, in the bell only. New kind = extend the triggers and the `kind` check. Renaming a department must update `profiles.department`.
- Web push (0037): devices are saved via `push_subscribe` / `push_unsubscribe` (`push-hooks.ts`, switch in the bell; sign-out unlinks the device). A trigger on `notifications` calls `POST /api/push` through pg_net for the kinds that concern the recipient directly, plus `update` for assignees and the task's department when status or progress changes, at most once an hour per task and recipient except on completion (0038, `task_update_pushes`); a new kind stays bell-only until it is added there and to `push-text.ts`. Service worker: `public/sw.js`. Setup: `supabase/web-push-setup.sql`. Device history for finding out why pushes stopped: `push_events` (0042), written best effort by `push-log.ts` and `/api/push`.
- Comments (0028, 0035): one reply level, mentions in `mentioned_ids`, edit history in `task_comment_edits`; delete only via the `comment_delete` RPC. Images (0043): `images` holds up to 5 `{path, width, height}`, files under `comments/<task id>/<author id>/` (checked by a constraint) in `task-attachments`, shrunk in the browser (`comment-editor.tsx`) and uploaded on send; the client deletes the files after an edit or delete, admins by a storage policy. Text may be empty when there are images.
- Review (0035, 0036): status `review` is set only by `review_request_send` (UI: `review-dialog.tsx`); `review_approve` / `review_return` (designated reviewer, admin, or `watch_all_tasks` on others' requests) set the task back to `in_progress`; leaving `review` otherwise cancels the request.
- Meetings are epics (0027, 0040): task-to-meeting links live in `task_meetings` (recorded status/progress filled by DB trigger); `tasks.meeting_id` is a DB-maintained cache of the latest meeting (do not write it from app code except initial task creation). Only admins delete meetings. `meeting_items` is a read-only archive. Importing minutes (.docx/.md, `parse-minutes.ts`) only fills `meetings.description`, never creates tasks.
- Categories (0031) are per department (`task_categories`); only `is_leader_or_admin()` manages them. Task dates are validated client-side only (`src/modules/tasks/dates.ts`).
- Documents: progress changes only via security definer RPCs (0018–0020, 0022, 0026), all requiring `can_update_document(id)`; `can_manage_documents()` = admin or `is_doc_manager` (0032). Client mirrors it with `useCanManageDocuments()` / `canUpdateDocument()`. `doc_undo` keeps no history.
- Zalo rejects non-Vietnamese IPs: Edge Functions call Zalo through `zalo-bridge`; read `zalo-bridge/README.md` first.
- Staff tools (`/tools/email`): email templates live in `src/modules/tools/email/templates.ts` (images in `public/email/`); the generated HTML (`<font>` tags, em-space indents, single-cell 900px table) is tuned for Zimbra webmail — do not simplify it without re-testing in Zimbra. The closing and signature strip follow the email language; the strip text is drawn into the images (`scripts/make-bilingual-footers.py`). Content images are data URIs made by `content-image.ts`; `readBlocks` drops any other `<img>`.
- Image notices (second tab of `/tools/email`, `src/modules/tools/email/notice/`): one 900px JPEG in Vietnamese, English and Chinese, drawn in the browser from an SVG, so photo, logo and fonts (`public/email/notice/`) are embedded and `NOTICE_CSS` must not contain `<` or `&`. Texts are `{vi, en, zh}`; a plain string cell (date, time, amount) is shared by all languages. Edited or restored text goes through `cleanInlineHtml`; a stored draft that no longer matches its template is dropped.
