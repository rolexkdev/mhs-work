# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Overview

TaskApp is an internal task manager for a small team (≤ 30 users) following the flow
**Meeting → Task → Progress → Review → Done**. It is a Next.js 15 (App Router) app backed
entirely by Supabase (Postgres, Auth, Storage, Realtime, RLS). There is no separate backend
server; the only extra services are Supabase Edge Functions and a small Zalo proxy.

## Commands

Node ≥ 22 (see `.nvmrc`).

```bash
npm run dev        # start dev server
npm run build      # production build
npm run lint       # eslint . (flat config in eslint.config.mjs)
npm run lint:fix   # eslint . --fix
npm run typecheck  # tsc --noEmit
```

There is no test suite. After changing code, run `npm run typecheck` and `npm run lint`.

Test against the local Supabase copy of production, not production itself:
`npm run db:start`, `npm run db:pull`, `npm run db:restore` (see README, "Local test
database"). Run new migrations on the local DB first.

## Project structure

- `src/app/(app)/` — authenticated routes: dashboard (`page.tsx`), `meetings`, `tasks`,
  `documents`, `updates`, `accounts` (admin only). `src/app/login/` — login page.
- `src/middleware.ts` + `src/lib/supabase/middleware.ts` — session refresh / auth redirect.
- `src/modules/<domain>/` — feature code per domain (`auth`, `admin`, `dashboard`,
  `meetings`, `tasks`, `documents`, `updates`, `notifications`): TanStack Query hooks (`hooks.ts`, `*-hooks.ts`) and components.
- `src/lib/supabase/` — `client.ts` (browser), `server.ts` (server components / actions),
  `admin.ts` (service role, bypasses RLS).
- `src/lib/query-keys.ts` — all React Query keys. `src/lib/errors.ts` — `friendlyError()`
  for user-facing error messages. `src/lib/export-report.ts` — Excel export (exceljs).
- `src/store/ui-store.ts` — Zustand UI state (filters, view mode).
- `src/types/database.ts` — hand-maintained Supabase `Database` types.
- `src/components/ui/` — shadcn/ui components; `src/components/` — app shell, command
  palette, `realtime-sync.tsx` (Supabase Realtime → query invalidation).
- `supabase/migrations/00NN_*.sql` — schema history. `supabase/functions/` — Edge Functions
  `zalo-auth`, `zalo-daily-reminder`, shared helpers in `_shared/zalo.ts`.
- `zalo-bridge/server.mjs` — Node proxy giving Zalo API calls a Vietnamese IP.

## Conventions

- Server state goes through TanStack Query hooks in `src/modules/*`; always use keys from
  `queryKeys`, never inline arrays. Mutations show errors via `toast.error(friendlyError(err))`
  (sonner). UI-only state goes in Zustand.
- In client hooks, create the Supabase client with `createClient()` from
  `@/lib/supabase/client` and type it with `Database` from `@/types/database`.
- Use the `@/` path alias. Combine class names with `cn()` from `@/lib/utils`. Add new UI
  primitives via shadcn (`components.json`) rather than writing them from scratch.
- User-facing text is in **Vietnamese**; code identifiers are in English.
- Database changes: add a new migration with the next number (e.g. `0021_<name>.sql`),
  keep it idempotent (`drop ... if exists` / `create or replace`), and update
  `src/types/database.ts` to match. Migrations are applied manually in the Supabase SQL
  Editor — do not assume they have been run.

## Rules

### Language

- Branch names, commit messages, PR titles/descriptions, code comments and documentation
  (`README.md`, `CLAUDE.md`, migration headers) are written in **English**.
- Only user-facing UI text stays in Vietnamese.

### Branches

- Never commit directly to `main`; every change goes through a branch and a PR.
- Format: `<type>/<short-kebab-case-description>`, lowercase, ASCII only, e.g.
  `feat/document-submission`, `fix/zalo-auth-401`, `docs/claude-md`.
- Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `style`, `test`, `chore`, `ci`.
- Keep one topic per branch; branch off the latest `main`.

### Commits

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <summary>

<optional body: what changed and why>
```

- `type`: same list as branches. `scope` (optional): the area touched, e.g. `tasks`,
  `meetings`, `dashboard`, `accounts`, `auth`, `db`, `zalo`, `zalo-bridge`.
- Summary: imperative mood, lowercase first word, no trailing period, ≤ 72 characters,
  e.g. `feat(tasks): support multiple assignees per task`.
- A breaking change (e.g. a migration that drops data) uses `!` after the type/scope and a
  `BREAKING CHANGE:` footer.
- One logical change per commit. No vague messages like `fix` or `update`.
- Never commit secrets or files ignored by `.gitignore`; do not commit unrelated changes
  (e.g. stray `package.json` edits) together with a feature.

## Important notes

- `SUPABASE_SERVICE_ROLE_KEY` is server-only. Import `@/lib/supabase/admin` only from
  Server Actions / Route Handlers, never from a `"use client"` file.
- Do not read or commit `.env.local`, `backup-*.json`, or `tai-khoan-nhan-vien.csv`
  (they contain secrets / employee data). Use `.env.example` for reference.
- RLS: there is no team concept. Since migrations 0007 and 0009, every authenticated user
  can view and edit all tasks and task details; history is traced via `task_logs`.
  Admin-only features (e.g. `/accounts`) are enforced in the app and via the admin client.
- Tasks are soft-deleted (0024): deleting calls the `task_trash` RPC, which sets
  `deleted_at` / `deleted_by`. Every task query must filter `deleted_at is null`
  (`useTasks` does unless `withDeleted`). Only admins can restore (`task_restore`) from
  `/tasks/trash` or hard-delete (RLS allows DELETE for admins on trashed tasks only).
- Bell notifications (0025) are written only by DB triggers on `tasks` and
  `task_comments`, never for the actor. Since 0033 every kind goes to the task's
  watchers (`task_watchers()`): its assignees, every account whose
  `profiles.department` equals `tasks.department`, and every account with
  `profiles.watch_all_tasks` (supervisors). Only admins set those two profile columns,
  in `/accounts`. Kinds: `created`, `assigned` / `unassigned` (`data.assignee_ids` =
  who was added / removed; removed people are told too), `due_date`, `comment`,
  `deleted` / `restored` (trash), and `update` (status, `manual_progress`,
  `latest_update`, or the fields listed in `data.fields`: title, description, note,
  category, start date, department, priority, recurrence, meeting). An unread `update`
  row is updated in place when the same person edits the same task again within 10
  minutes, because several fields auto-save while typing. `category_deleted` is the
  only kind without a task: deleting a category that still has tasks writes one row
  per watcher of that department (trigger on `task_categories`), and the per-task
  `update` is skipped; deleting a meeting is silent. Add a new kind by extending those
  triggers and the `kind` check. Renaming a department must
  also update `profiles.department`. Since 0035 there are also `mention`, `reply`,
  `review_request`, `review_approved` and `review_returned`; each person gets at most
  one row per action, by priority review_* > mention > reply > comment / update. The
  review RPCs set the transaction-local `app.notify_skip_user` so the other triggers
  skip the person who gets the review_* row.
- Comments (0035): one level of replies (`task_comments.parent_id` must point at a
  top-level comment) and mentions (`mentioned_ids`, picked with `@` in
  `mention-textarea.tsx`; editing notifies only newly added ids). Deletes go only
  through the `comment_delete` RPC (the direct DELETE policy was dropped): a
  top-level comment with replies becomes a placeholder (`deleted_at`, empty content,
  edit history removed), and the placeholder goes with its last reply.
- Review requests (0035): `task_review_requests` holds one reviewer per request
  (`pending` / `approved` / `returned` / `cancelled`). Status `review` is set only by
  `review_request_send` (every UI path to "Chờ duyệt" opens `review-dialog.tsx`; the
  task form does not offer it). `review_approve` and `review_return` (reason required,
  posted as a comment mentioning the requester) are allowed for the reviewer and
  admins, and both set the task back to `in_progress`. Leaving `review` any other way,
  or trashing the task, cancels the pending request.
- Meetings are epics (0027): a meeting groups tasks through `tasks.meeting_id` (one
  meeting per task). Any authenticated user can create and update meetings; only admins
  delete. Linking and unlinking tasks are plain `tasks` updates, and `log_task_change`
  records them as `meeting` rows in `task_logs`. `meeting_items` is a read-only archive:
  nothing creates items any more. Task comments can be edited by their author (the
  trigger sets `edited_at`); authors and admins can delete them. Since 0028 the trigger
  also keeps each previous text in `task_comment_edits` (readable by everyone, written
  only by the trigger).
- Categories (Hạng mục) are per department since 0031: `task_categories`
  (`department`, `name`, `sort_order`, `color` — a `TagColor` key leaders pick) and
  `tasks.category_id` (one category per task,
  `on delete set null`). Everyone reads them; only leaders and admins
  (`is_leader_or_admin()`) create, rename, reorder or delete them. A trigger clears
  `category_id` when it does not belong to the task's department, and `log_task_change`
  writes `category` rows with the category names — the same shape as the text column
  `tasks.category` dropped in 0029, so old and new history rows render alike. The tasks
  page opens on the category overview (`category-overview.tsx`); the `category` URL
  param holds a category id, `none:<department>` (uncategorised) or `all`. Start date and due date
  are validated client-side only (`src/modules/tasks/dates.ts`), no DB constraint.
- Document progress changes go only through the security definer RPCs in
  `0018_document_actions.sql`, `0019_document_handback.sql`,
  `0020_document_report_missing.sql` and `0026_document_self_service.sql`. Every RPC
  (including `doc_sender_confirm` and `doc_undo`) requires `can_update_document(id)`:
  a document manager, the document creator or its sender. Since 0032,
  `can_manage_documents()` is admin or `profiles.is_doc_manager` (0026 had made it admin
  only): flagged members get admin rights on every document, including editing and
  deleting, and nothing outside documents. Only admins toggle the flag, in `/accounts`.
  The client mirrors the rule with `useCanManageDocuments()` and `canUpdateDocument()`
  in `src/modules/documents/`. These RPCs set the transaction-local flag `app.doc_rpc`
  so the guard trigger lets them write progress columns.
- After the route ends (Chờ nhận lại) `doc_complete` (0026) finishes the document
  directly (`complete` event) instead of the hand-back; its undo restores Chờ nhận lại.
- Undo keeps no history: `doc_undo` (`0022_document_undo_no_history.sql`) restores the
  document and deletes the reverted event; no `undo` event is ever written.
- The route is set by the document creator: it is required when creating a document.
  Since 0026, `doc_set_route` lets the creator, the sender, admins and document managers
  edit it any time while the route is still open (0023 limited the creator to drafts).
- Zalo APIs reject non-Vietnamese IPs, so Edge Functions call Zalo through `zalo-bridge`.
  See `zalo-bridge/README.md` before changing anything in the Zalo flow.
