import type { Meeting, Task, TaskMeeting } from "@/types/database";

export interface TaskMeetingEntry {
  link: TaskMeeting;
  meeting: Meeting;
}

export interface MeetingProgressLabel {
  /** 1-based position in the task's meetings (always >= 2 for a label). */
  nth: number;
  /** ISO date of the task's earliest meeting. */
  firstDate: string;
  /** Recorded progress at the previous meeting, if any. */
  prevProgress: number | null;
  /** Recorded progress at this meeting, if any. */
  currProgress: number | null;
  /** True when both recorded values exist and are equal. */
  unchanged: boolean;
  /** Full label text, e.g. "Kỳ thứ 3 · từ 09/10 · 20% → 35%" or "Kỳ thứ 2 · từ 09/10". */
  text: string;
  /** Progress segment only (for highlighting when unchanged), or null if either side is missing. */
  progressText: string | null;
  /** Prefix before the progress segment, e.g. "Kỳ thứ 3 · từ 09/10". */
  prefixText: string;
}

export interface CarryOverCandidate {
  task: Task;
  meetingCount: number;
  firstDate: string;
}

export type MeetingTaskCount = { total: number; done: number };

/** Format an ISO timestamp as "dd/MM" in local time. */
export function formatDayMonth(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
}

/**
 * Deterministic oldest-first order for meetings, matching migration 0040's
 * reverse order (meeting_date desc, created_at desc, id desc).
 */
export function compareMeetingsAsc(a: Meeting, b: Meeting): number {
  const da = Date.parse(a.meeting_date);
  const db = Date.parse(b.meeting_date);
  if (!Number.isNaN(da) && !Number.isNaN(db) && da !== db) return da - db;
  if (a.meeting_date !== b.meeting_date) {
    return a.meeting_date < b.meeting_date ? -1 : 1;
  }
  const ca = Date.parse(a.created_at);
  const cb = Date.parse(b.created_at);
  if (!Number.isNaN(ca) && !Number.isNaN(cb) && ca !== cb) return ca - cb;
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? -1 : 1;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** All meetings a task belongs to, sorted oldest-first. */
export function orderedTaskMeetings(
  taskId: string,
  links: readonly TaskMeeting[],
  meetingsById: ReadonlyMap<string, Meeting>,
): TaskMeetingEntry[] {
  const entries: TaskMeetingEntry[] = [];
  for (const link of links) {
    if (link.task_id !== taskId) continue;
    const meeting = meetingsById.get(link.meeting_id);
    if (!meeting) continue;
    entries.push({ link, meeting });
  }
  entries.sort((a, b) => compareMeetingsAsc(a.meeting, b.meeting));
  return entries;
}

/**
 * Label shown under a task title on a meeting page when the task appeared in
 * at least one earlier meeting. Compares recorded progress between the task's
 * previous meeting and this meeting (never against current task progress).
 * Returns null on the task's first meeting or if the task is not linked here.
 */
export function meetingProgressLabel(
  taskId: string,
  meetingId: string,
  links: readonly TaskMeeting[],
  meetingsById: ReadonlyMap<string, Meeting>,
): MeetingProgressLabel | null {
  const entries = orderedTaskMeetings(taskId, links, meetingsById);
  const index = entries.findIndex((e) => e.meeting.id === meetingId);
  if (index <= 0) return null;

  const nth = index + 1;
  const firstDate = entries[0].meeting.meeting_date;
  const prevProgress = entries[index - 1].link.recorded_progress;
  const currProgress = entries[index].link.recorded_progress;

  const prefixText = `Kỳ thứ ${nth} · từ ${formatDayMonth(firstDate)}`;
  if (prevProgress !== null && currProgress !== null) {
    const unchanged = prevProgress === currProgress;
    const progressText = unchanged
      ? `${currProgress}%, không đổi`
      : `${prevProgress}% → ${currProgress}%`;
    return {
      nth,
      firstDate,
      prevProgress,
      currProgress,
      unchanged,
      prefixText,
      progressText,
      text: `${prefixText} · ${progressText}`,
    };
  }

  return {
    nth,
    firstDate,
    prevProgress,
    currProgress,
    unchanged: false,
    prefixText,
    progressText: null,
    text: prefixText,
  };
}

/**
 * Unfinished active tasks that were in at least one meeting and are not
 * already in `excludeMeetingId` ("Việc còn tồn" in the picker).
 */
export function carryOverTasks(
  tasks: readonly Task[],
  links: readonly TaskMeeting[],
  meetingsById: ReadonlyMap<string, Meeting>,
  excludeMeetingId?: string | null,
): CarryOverCandidate[] {
  const linksByTask = new Map<string, TaskMeeting[]>();
  for (const link of links) {
    const list = linksByTask.get(link.task_id);
    if (list) list.push(link);
    else linksByTask.set(link.task_id, [link]);
  }

  const out: CarryOverCandidate[] = [];
  for (const task of tasks) {
    if (task.deleted_at !== null || task.status === "done") continue;
    const taskLinks = linksByTask.get(task.id);
    if (!taskLinks || taskLinks.length === 0) continue;
    if (
      excludeMeetingId &&
      taskLinks.some((l) => l.meeting_id === excludeMeetingId)
    ) {
      continue;
    }
    const ordered = orderedTaskMeetings(task.id, taskLinks, meetingsById);
    if (ordered.length === 0) continue;
    out.push({
      task,
      meetingCount: ordered.length,
      firstDate: ordered[0].meeting.meeting_date,
    });
  }
  return out;
}

/** Counts active (non-trashed) tasks and done tasks per meeting from links. */
export function countTasksByMeeting(
  tasks: readonly Task[],
  links: readonly TaskMeeting[],
): Record<string, MeetingTaskCount> {
  const activeById = new Map<string, Task>();
  for (const t of tasks) {
    if (t.deleted_at === null) activeById.set(t.id, t);
  }
  const counts: Record<string, MeetingTaskCount> = {};
  for (const link of links) {
    const task = activeById.get(link.task_id);
    if (!task) continue;
    const c = (counts[link.meeting_id] ??= { total: 0, done: 0 });
    c.total += 1;
    if (task.status === "done") c.done += 1;
  }
  return counts;
}
