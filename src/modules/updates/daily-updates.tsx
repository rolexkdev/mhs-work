"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { addDays, endOfDay, format, isToday, startOfDay } from "date-fns";
import { vi } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { isTaskInPeriod } from "@/lib/period";
import {
  AssigneeStack,
  peopleOf,
} from "@/modules/tasks/components/assignee-stack";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ProgressDial } from "@/modules/tasks/components/progress-dial";
import { FormattedComment } from "@/modules/tasks/components/formatted-comment";
import { useTasks } from "@/modules/tasks/hooks";
import { useDailyUpdates } from "@/modules/tasks/log-hooks";
import { useProfiles } from "@/modules/auth/use-profiles";
import { TASK_STATUS_META } from "@/modules/tasks/constants";
import type { Profile } from "@/types/database";

export function DailyUpdates() {
  const [date, setDate] = useState<Date>(() => new Date());
  const dateISO = date.toISOString();

  const { data: tasks = [], isLoading: tasksLoading } = useTasks();
  const { data: logs = [], isLoading: logsLoading } = useDailyUpdates(dateISO);
  const { data: profiles = [] } = useProfiles();

  const profileById = useMemo(() => {
    const m = new Map<string, Profile>();
    profiles.forEach((p) => m.set(p.id, p));
    return m;
  }, [profiles]);
  const nameOf = (id: string | null) =>
    id ? profileById.get(id)?.full_name ?? profileById.get(id)?.email ?? null : null;

  // Log cập nhật mới nhất trong ngày theo từng task (logs đã sắp giảm dần).
  const updateByTask = useMemo(() => {
    const m = new Map<string, (typeof logs)[number]>();
    for (const l of logs)
      if (l.action === "latest_update" && !m.has(l.task_id)) m.set(l.task_id, l);
    return m;
  }, [logs]);

  /**
   * Tiến độ đã nhích bao nhiêu trong ngày, theo từng task.
   * Log giảm dần nên lần gặp đầu tiên là mốc cuối ngày; những lần gặp sau lùi
   * dần về đầu ngày, cứ ghi đè `from` là ra mốc đầu ngày.
   */
  const progressByTask = useMemo(() => {
    const m = new Map<string, { from: number; to: number }>();
    for (const l of logs) {
      if (l.action !== "manual_progress") continue;
      const from = Number(l.old_value ?? 0);
      const to = Number(l.new_value ?? 0);
      const seen = m.get(l.task_id);
      if (seen) seen.from = from;
      else m.set(l.task_id, { from, to });
    }
    return m;
  }, [logs]);

  // Tasks to follow on this day: active in the week containing it and not yet
  // done by the start of the day. A task finished on (or after) this day, or
  // one that got an update logged this day, still belongs in the report.
  const period = { mode: "week" as const, anchor: dateISO };
  const dayStart = startOfDay(date).getTime();
  const activeTasks = useMemo(
    () =>
      tasks.filter((t) => {
        if (updateByTask.has(t.id) || progressByTask.has(t.id)) return true;
        if (!isTaskInPeriod(t, period)) return false;
        if (t.status !== "done") return true;
        const doneAt = new Date(t.completed_at ?? t.updated_at).getTime();
        return doneAt >= dayStart;
      }),
    [tasks, dateISO, updateByTask, progressByTask], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Completion time when the task was marked done on the viewed day. */
  const doneOnDay = (t: (typeof tasks)[number]) => {
    if (t.status !== "done") return null;
    const at = t.completed_at ?? t.updated_at;
    const ms = new Date(at).getTime();
    return ms >= dayStart && ms <= endOfDay(date).getTime() ? at : null;
  };

  const rows = useMemo(() => {
    const list = activeTasks.map((t) => ({
      task: t,
      log: updateByTask.get(t.id),
      doneAt: doneOnDay(t),
    }));
    // Việc vừa báo cáo lên đầu (mới nhất trước), việc chưa cập nhật xuống dưới.
    // sort ổn định nên nhóm chưa cập nhật giữ nguyên thứ tự sẵn có.
    return list.sort((a, b) => {
      const aAt = a.log?.created_at ?? a.doneAt;
      const bAt = b.log?.created_at ?? b.doneAt;
      if (!!aAt !== !!bAt) return aAt ? -1 : 1;
      if (aAt && bAt) return bAt.localeCompare(aAt);
      return 0;
    });
  }, [activeTasks, updateByTask]); // eslint-disable-line react-hooks/exhaustive-deps

  const updatedN = rows.filter((r) => r.log || r.doneAt).length;
  const isLoading = tasksLoading || logsLoading;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Mobile: bộ chọn ngày chiếm trọn bề ngang, nhãn ngày co giãn ở giữa */}
        <div className="flex w-full items-center rounded-md border sm:w-auto">
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 shrink-0 sm:h-9 sm:w-8"
            onClick={() => setDate((d) => addDays(d, -1))}
            title="Ngày trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-0 flex-1 truncate px-2 text-center text-sm font-medium sm:min-w-[190px] sm:flex-none">
            {format(date, "EEEE, dd/MM/yyyy", { locale: vi })}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 shrink-0 sm:h-9 sm:w-8"
            onClick={() => setDate((d) => addDays(d, 1))}
            title="Ngày sau"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start">
          {!isLoading && (
            <span className="text-sm text-muted-foreground">
              Đã cập nhật{" "}
              <span className="font-semibold text-foreground">
                {updatedN}/{rows.length}
              </span>{" "}
              công việc
            </span>
          )}
          {!isToday(date) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDate(new Date())}
            >
              Hôm nay
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
          Không có công việc cần cập nhật trong tuần của ngày này.
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map(({ task, log, doneAt }) => {
            const meta = TASK_STATUS_META[task.status];
            const content =
              typeof log?.new_value === "string" ? log.new_value : null;
            const updater = nameOf(log?.created_by ?? null);
            const moved = progressByTask.get(task.id);
            const delta = moved ? moved.to - moved.from : 0;
            return (
              <Card key={task.id} className={cn(!log && !doneAt && "border-dashed")}>
                <CardContent className="flex items-start gap-3 p-3">
                  {log || doneAt ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  ) : (
                    <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground/50" />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/tasks?task=${task.id}`}
                        className="truncate text-sm font-medium hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span
                        className={cn(
                          "rounded border px-1.5 py-0.5 text-[11px] font-medium",
                          meta.badge,
                        )}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <AssigneeStack
                        people={peopleOf(
                          task.assignee_ids,
                          nameOf,
                          (id) => profileById.get(id ?? "")?.avatar_url ?? null,
                        )}
                        avatarClassName="h-4 w-4"
                        fallbackClassName="text-[8px]"
                        empty="Chưa giao"
                      />
                    </div>

                    {log ? (
                      <div className="mt-2 rounded-md bg-muted/40 p-2 text-sm">
                        {content ? (
                          <FormattedComment content={content} />
                        ) : (
                          <span className="text-muted-foreground">
                            (Đã xoá nội dung cập nhật)
                          </span>
                        )}
                        <span className="mt-1 block text-[11px] text-muted-foreground">
                          {updater ? `${updater} · ` : ""}
                          {formatDateTime(log.created_at)}
                        </span>
                      </div>
                    ) : doneAt ? (
                      <p className="mt-2 text-xs font-medium text-emerald-600">
                        Hoàn thành lúc {formatDateTime(doneAt)}
                      </p>
                    ) : (
                      <p className="mt-2 text-xs font-medium text-amber-600">
                        Chưa cập nhật hôm nay
                      </p>
                    )}
                  </div>

                  {/* Tiến độ hiện tại + mức nhích được trong ngày */}
                  <div className="flex shrink-0 flex-col items-center gap-1">
                    <ProgressDial
                      value={task.manual_progress}
                      readOnly
                      size={46}
                      strokeWidth={5}
                    />
                    {delta !== 0 && moved && (
                      <span
                        className={cn(
                          "whitespace-nowrap text-[11px] font-semibold",
                          delta > 0 ? "text-emerald-600" : "text-amber-600",
                        )}
                      >
                        {moved.from}% → {moved.to}%
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
