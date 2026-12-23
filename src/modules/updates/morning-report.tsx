"use client";

import { useMemo, useState } from "react";
import {
  AlarmClock,
  CalendarClock,
  CircleAlert,
  CircleCheckBig,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { dueLabel, formatDateTime } from "@/lib/format";
import {
  digestSince,
  dueBucket,
  lastDigestAt,
  vnDayLabel,
  DUE_SOON_DAYS,
  type DueBucket,
} from "@/lib/digest";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ProgressDial } from "@/modules/tasks/components/progress-dial";
import { StatusBadge } from "@/modules/tasks/components/task-badges";
import { TaskDetailPanel } from "@/modules/tasks/components/task-detail-panel";
import { useTasks } from "@/modules/tasks/hooks";
import { useTaskActivity } from "@/modules/tasks/log-hooks";
import { useMeetings } from "@/modules/meetings/hooks";
import { useProfiles } from "@/modules/auth/use-profiles";
import { useCurrentUserId } from "@/modules/auth/use-current-user";
import { DEPARTMENTS } from "@/modules/tasks/constants";
import type { Profile, Task, TaskLog } from "@/types/database";

const NO_DEPARTMENT = "Chưa có phòng ban";

const BUCKETS: {
  key: DueBucket;
  label: string;
  icon: typeof CircleAlert;
  tone: string;
}[] = [
  { key: "overdue", label: "Quá hạn", icon: CircleAlert, tone: "text-red-600" },
  { key: "today", label: "Hạn hôm nay", icon: AlarmClock, tone: "text-amber-600" },
  {
    key: "soon",
    label: `Sắp đến hạn (${DUE_SOON_DAYS} ngày tới)`,
    icon: CalendarClock,
    tone: "text-sky-600",
  },
];

/** What happened to one task since the previous report. */
type TaskActivity = {
  task: Task;
  /** Newest report text written in the period. */
  report: TaskLog | null;
  progress: { from: number; to: number } | null;
  created: boolean;
  finished: boolean;
  actorIds: string[];
  lastAt: string;
};

/** Logs arrive newest first; fold them into one summary per live task. */
function summarize(logs: TaskLog[], taskById: Map<string, Task>): TaskActivity[] {
  const byTask = new Map<string, TaskActivity>();
  for (const l of logs) {
    const task = taskById.get(l.task_id);
    if (!task) continue; // deleted (trash) or no longer visible
    let a = byTask.get(l.task_id);
    if (!a) {
      a = {
        task,
        report: null,
        progress: null,
        created: false,
        finished: false,
        actorIds: [],
        lastAt: l.created_at,
      };
      byTask.set(l.task_id, a);
    }
    if (l.created_by && !a.actorIds.includes(l.created_by)) a.actorIds.push(l.created_by);
    if (l.action === "created") a.created = true;
    if (l.action === "latest_update" && !a.report) a.report = l;
    if (l.action === "status" && l.new_value === "done" && task.status === "done") {
      a.finished = true;
    }
    if (l.action === "manual_progress") {
      const from = Number(l.old_value ?? 0);
      // The first log seen is the newest: it holds the end value; older ones
      // move `from` back to the start of the period.
      if (a.progress) a.progress.from = from;
      else a.progress = { from, to: Number(l.new_value ?? 0) };
    }
  }
  return [...byTask.values()];
}

export function MorningReport() {
  // Frozen at mount: the same period the morning push described.
  const [{ now, sentAt, since }] = useState(() => {
    const now = new Date();
    const sentAt = lastDigestAt(now);
    return { now, sentAt, since: digestSince(sentAt) };
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const openTask = (id: string) => {
    setDetailId(id);
    setDetailOpen(true);
  };

  const me = useCurrentUserId();
  const { data: tasks = [], isLoading: tasksLoading } = useTasks();
  const { data: logs = [], isLoading: logsLoading } = useTaskActivity(
    since.toISOString(),
  );
  const { data: profiles = [] } = useProfiles();
  const { data: meetings = [] } = useMeetings();

  const profileById = useMemo(() => {
    const m = new Map<string, Profile>();
    profiles.forEach((p) => m.set(p.id, p));
    return m;
  }, [profiles]);
  const nameOf = (id: string) =>
    profileById.get(id)?.full_name?.trim() || profileById.get(id)?.email || "Ai đó";

  const mine = useMemo(() => {
    const groups: Record<DueBucket, Task[]> = { overdue: [], today: [], soon: [] };
    if (!me) return groups;
    for (const t of tasks) {
      if (!t.assignee_ids.includes(me)) continue;
      const bucket = dueBucket(t, now);
      if (bucket) groups[bucket].push(t);
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => a.due_date!.localeCompare(b.due_date!));
    }
    return groups;
  }, [tasks, me, now]);
  const mineCount = mine.overdue.length + mine.today.length + mine.soon.length;

  const activity = useMemo(() => {
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    return summarize(logs, taskById);
  }, [logs, tasks]);

  // Departments in their usual order ("Ban lãnh đạo" first), then any other
  // value, then tasks without a department; newest activity first inside.
  const groups = useMemo(() => {
    const order = DEPARTMENTS.map((d) => d.value);
    const map = new Map<string, TaskActivity[]>();
    for (const a of activity) {
      const key = a.task.department || NO_DEPARTMENT;
      map.set(key, [...(map.get(key) ?? []), a]);
    }
    const rank = (k: string) =>
      k === NO_DEPARTMENT ? Infinity : order.includes(k) ? order.indexOf(k) : order.length;
    return [...map.entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([dept, list]) => ({
        dept,
        list: list.sort((x, y) => y.lastAt.localeCompare(x.lastAt)),
      }));
  }, [activity]);

  const finishedN = activity.filter((a) => a.finished).length;
  const createdN = activity.filter((a) => a.created).length;
  const isLoading = tasksLoading || logsLoading;
  const isYesterday = sentAt.getTime() - since.getTime() === 24 * 60 * 60 * 1000;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Báo cáo sáng {vnDayLabel(sentAt)}
        </h1>
        <p className="text-sm text-muted-foreground">
          Việc của bạn cần chú ý và các cập nhật từ 7:30{" "}
          {isYesterday ? "sáng hôm qua" : `sáng ${vnDayLabel(since)}`} đến giờ.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Việc của tôi{mineCount ? ` (${mineCount})` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading || !me ? (
            <Skeleton className="h-20 w-full" />
          ) : mineCount === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Không có việc nào quá hạn hay sắp đến hạn.
            </p>
          ) : (
            BUCKETS.filter((b) => mine[b.key].length).map(({ key, label, icon: Icon, tone }) => (
              <div key={key} className="space-y-1.5">
                <p className={cn("flex items-center gap-1.5 text-sm font-medium", tone)}>
                  <Icon className="h-4 w-4" />
                  {label} ({mine[key].length})
                </p>
                <ul className="divide-y rounded-md border">
                  {mine[key].map((t) => {
                    const due = dueLabel(t.due_date);
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => openTask(t.id)}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50"
                        >
                          <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                          <span className="hidden sm:inline-flex">
                            <StatusBadge status={t.status} />
                          </span>
                          <span className={cn("shrink-0 text-xs font-medium", tone)}>
                            {due.text}
                          </span>
                          <span className="w-9 shrink-0 text-right text-xs text-muted-foreground">
                            {t.manual_progress}%
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Hoạt động mọi người</h2>
          {!isLoading && (
            <p className="text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{activity.length}</span> công
              việc có cập nhật
              {finishedN > 0 && ` · ${finishedN} hoàn thành`}
              {createdN > 0 && ` · ${createdN} việc mới`}
            </p>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Chưa có cập nhật nào trong khoảng này.
          </div>
        ) : (
          groups.map(({ dept, list }) => (
            <section key={dept} className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">
                {dept} ({list.length})
              </h3>
              {list.map((a) => {
                const text =
                  typeof a.report?.new_value === "string" ? a.report.new_value.trim() : "";
                const delta = a.progress ? a.progress.to - a.progress.from : 0;
                return (
                  <Card key={a.task.id}>
                    <CardContent className="flex items-start gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTask(a.task.id)}
                            className="truncate text-left text-sm font-medium hover:underline"
                          >
                            {a.task.title}
                          </button>
                          <StatusBadge status={a.task.status} />
                          {a.finished && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                              <CircleCheckBig className="h-3.5 w-3.5" />
                              Hoàn thành
                            </span>
                          )}
                          {a.created && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-violet-600">
                              <Sparkles className="h-3.5 w-3.5" />
                              Việc mới
                            </span>
                          )}
                        </div>
                        {text && (
                          <p className="mt-2 line-clamp-3 whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-sm">
                            {text}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {a.actorIds.map(nameOf).join(", ") || "Hệ thống"} ·{" "}
                          {formatDateTime(a.lastAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-center gap-1">
                        <ProgressDial
                          value={a.task.manual_progress}
                          readOnly
                          size={42}
                          strokeWidth={5}
                        />
                        {delta !== 0 && a.progress && (
                          <span
                            className={cn(
                              "whitespace-nowrap text-[11px] font-semibold",
                              delta > 0 ? "text-emerald-600" : "text-amber-600",
                            )}
                          >
                            {a.progress.from}% → {a.progress.to}%
                          </span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ))
        )}
      </div>

      <TaskDetailPanel
        taskId={detailId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        meetings={meetings}
      />
    </div>
  );
}
