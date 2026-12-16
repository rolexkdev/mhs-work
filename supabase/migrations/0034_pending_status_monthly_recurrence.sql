-- =============================================================
-- 0034 — Add 'pending' task status and 'monthly' recurrence
--
-- • Adds enum value 'pending' ("📌 Cần xử lý sau") to public.task_status.
--   Not referenced in this migration so it can run inside a transaction.
-- • Replaces the inline recurrence CHECK constraint from 0011 to allow
--   'monthly' ("Hàng tháng") alongside 'none', 'daily', 'weekly'.
-- Idempotent: safe to run more than once.
-- =============================================================

alter type public.task_status add value if not exists 'pending';

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = any (c.conkey)
    where c.conrelid = 'public.tasks'::regclass
      and c.contype = 'c'
      and array_length(c.conkey, 1) = 1
      and a.attname = 'recurrence'
  loop
    execute format('alter table public.tasks drop constraint if exists %I', v_constraint);
  end loop;
end $$;

alter table public.tasks
  add constraint tasks_recurrence_check
  check (recurrence in ('none', 'daily', 'weekly', 'monthly'));
