// Morning report (0040): sent Monday–Saturday at 07:30 Vietnam time and
// covering everything since the previous report (Monday covers Saturday
// morning onward). Shared by /api/push/digest and the /morning page, so both
// work on Vietnam calendar days whatever the server's time zone.

/** Vietnam is UTC+7 all year (no daylight saving time). */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const SEND_HOUR = 7;
const SEND_MINUTE = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days ahead (after today) that count as "due soon". */
export const DUE_SOON_DAYS = 3;

const WEEKDAYS = [
  "Chủ nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

/** The same instant shifted so its UTC fields read as Vietnam wall-clock time. */
function vnClock(at: Date | number): Date {
  return new Date(new Date(at).getTime() + VN_OFFSET_MS);
}

/** Latest report time at or before `now` (Monday–Saturday, 07:30). */
export function lastDigestAt(now: Date | number = new Date()): Date {
  const local = vnClock(now);
  const send = new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate(),
      SEND_HOUR,
      SEND_MINUTE,
    ),
  );
  if (send > local) send.setUTCDate(send.getUTCDate() - 1);
  while (send.getUTCDay() === 0) send.setUTCDate(send.getUTCDate() - 1);
  return new Date(send.getTime() - VN_OFFSET_MS);
}

/** Start of the period a report sent at `sentAt` covers: the report before it. */
export function digestSince(sentAt: Date): Date {
  return lastDigestAt(sentAt.getTime() - 1);
}

/** "Thứ Bảy 21/12" for an instant, in Vietnam time. */
export function vnDayLabel(at: Date | number): string {
  const d = vnClock(at);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${WEEKDAYS[d.getUTCDay()]} ${dd}/${mm}`;
}

/** Vietnam calendar day of an instant, as a day number (for differences). */
function vnDayNumber(at: Date | number | string): number {
  return Math.floor(vnClock(new Date(at)).getTime() / DAY_MS);
}

export type DueBucket = "overdue" | "today" | "soon";

/**
 * Where an unfinished task stands against its due date, by Vietnam calendar
 * day: past due, due today, or due within DUE_SOON_DAYS. Done and "pending"
 * tasks never count, as in `isTaskOverdue`.
 */
export function dueBucket(
  task: { status: string; due_date: string | null },
  now: Date | number = new Date(),
): DueBucket | null {
  if (task.status === "done" || task.status === "pending" || !task.due_date) {
    return null;
  }
  const days = vnDayNumber(task.due_date) - vnDayNumber(now);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= DUE_SOON_DAYS) return "soon";
  return null;
}

/** Task log actions the report counts as activity. */
export const DIGEST_ACTIONS = [
  "created",
  "status",
  "latest_update",
  "manual_progress",
] as const;
