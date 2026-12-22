-- =============================================================
-- 0039 — Sub-task deadline
-- Adds an optional due date (calendar day, `date`) to `task_checklists`
-- so each sub-task can carry its own deadline without time zone shifts.
-- Existing rows, RLS policies, Realtime publication and progress
-- calculation stay unchanged.
--
-- Idempotent and independent of 0038. Run manually in the Supabase SQL
-- Editor before deploying the app.
-- =============================================================

alter table public.task_checklists
  add column if not exists due_date date;
