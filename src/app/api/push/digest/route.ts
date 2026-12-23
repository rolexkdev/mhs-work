// Morning report: one push per person with a device turned on, summing up
// their own unfinished tasks by due date and everyone's task activity since
// the previous report. Called by pg_cron through pg_net (0040) with the header
// `x-push-secret: PUSH_WEBHOOK_SECRET`. Body: {} for everyone, or
// { user_id } to send only to one person (for testing).
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DIGEST_ACTIONS,
  digestSince,
  dueBucket,
  lastDigestAt,
  vnDayLabel,
  type DueBucket,
} from "@/lib/digest";
import {
  isBanned,
  pushConfig,
  sameSecret,
  sendToDevices,
  type PushDevice,
} from "@/lib/web-push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  const config = pushConfig();
  if (!config) {
    return NextResponse.json({ message: "Push is not configured" }, { status: 503 });
  }
  if (!sameSecret(req.headers.get("x-push-secret"), config.secret)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const { user_id: onlyUser } = (await req.json().catch(() => ({}))) as {
    user_id?: string;
  };

  const now = new Date();
  const sentAt = lastDigestAt(now);
  const since = digestSince(sentAt);

  const db = createAdminClient();
  let devicesQuery = db
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth");
  if (onlyUser) devicesQuery = devicesQuery.eq("user_id", onlyUser);
  const [devicesRes, tasksRes, logsRes, usersRes] = await Promise.all([
    devicesQuery,
    db
      .from("tasks")
      .select("id, status, due_date, assignee_ids")
      .is("deleted_at", null),
    db
      .from("task_logs")
      .select("task_id, action, new_value")
      .in("action", [...DIGEST_ACTIONS])
      .gte("created_at", since.toISOString()),
    db.auth.admin.listUsers({ perPage: 1000 }),
  ]);
  const failed = devicesRes.error ?? tasksRes.error ?? logsRes.error ?? usersRes.error;
  if (failed) return NextResponse.json({ message: failed.message }, { status: 500 });

  // Activity of every live task since the previous report.
  const tasks = tasksRes.data ?? [];
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const touched = new Set<string>();
  const finished = new Set<string>();
  for (const l of logsRes.data ?? []) {
    const task = taskById.get(l.task_id);
    if (!task) continue;
    touched.add(l.task_id);
    if (l.action === "status" && l.new_value === "done" && task.status === "done") {
      finished.add(l.task_id);
    }
  }
  const sinceLabel =
    sentAt.getTime() - since.getTime() === DAY_MS
      ? "sáng hôm qua"
      : `sáng ${vnDayLabel(since)}`;
  const activityLine = touched.size
    ? `Từ ${sinceLabel}: ${touched.size} công việc có cập nhật` +
      (finished.size ? `, ${finished.size} việc hoàn thành` : "")
    : `Từ ${sinceLabel}: chưa có cập nhật nào`;

  const banned = new Set(
    usersRes.data.users.filter((u) => isBanned(u.banned_until)).map((u) => u.id),
  );
  const devicesByUser = new Map<string, PushDevice[]>();
  for (const d of devicesRes.data ?? []) {
    if (banned.has(d.user_id)) continue;
    const list = devicesByUser.get(d.user_id) ?? [];
    list.push(d);
    devicesByUser.set(d.user_id, list);
  }

  let sent = 0;
  let removed = 0;
  await Promise.all(
    [...devicesByUser].map(async ([userId, devices]) => {
      const counts: Record<DueBucket, number> = { overdue: 0, today: 0, soon: 0 };
      for (const t of tasks) {
        if (!t.assignee_ids.includes(userId)) continue;
        const bucket = dueBucket(t, now);
        if (bucket) counts[bucket]++;
      }
      const mine = [
        counts.overdue && `${counts.overdue} việc quá hạn`,
        counts.today && `${counts.today} việc hạn hôm nay`,
        counts.soon && `${counts.soon} việc sắp đến hạn`,
      ].filter(Boolean);
      const mineLine = mine.length
        ? `Việc của bạn: ${mine.join(" · ")}`
        : "Việc của bạn: không có việc nào quá hạn hay sắp đến hạn";

      const result = await sendToDevices(db, config, devices, {
        title: `Báo cáo sáng ${vnDayLabel(sentAt)}`,
        body: `${mineLine}\n${activityLine}`,
        url: "/morning",
        // A newer report replaces an unread older one on the device.
        tag: "daily-digest",
      });
      sent += result.sent;
      removed += result.removed;
    }),
  );

  return NextResponse.json({
    people: devicesByUser.size,
    sent,
    removed,
    since: since.toISOString(),
  });
}
