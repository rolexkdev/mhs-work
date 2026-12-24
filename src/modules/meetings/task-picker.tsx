"use client";

import { useMemo, useState } from "react";
import { AlertCircle, RefreshCw, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { norm } from "@/lib/text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { TASK_STATUS_META } from "@/modules/tasks/constants";
import { useTasks } from "@/modules/tasks/hooks";
import { useMeetings, useTaskMeetings } from "@/modules/meetings/hooks";
import {
  carryOverTasks,
  formatDayMonth,
  orderedTaskMeetings,
} from "@/modules/meetings/meeting-links";
import type { Task } from "@/types/database";

/**
 * Searchable multi-select over active tasks, grouped into "Việc còn tồn"
 * (unfinished tasks already discussed in earlier meetings) and other tasks.
 * Tasks already linked to `meetingId` are hidden.
 */
export function TaskPicker({
  meetingId,
  selected,
  onChange,
  listClassName = "max-h-64",
}: {
  meetingId?: string | null;
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Height of the scrolling list; defaults to a compact 16rem. */
  listClassName?: string;
}) {
  const tasksQuery = useTasks();
  const meetingsQuery = useMeetings();
  const linksQuery = useTaskMeetings();
  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const meetings = useMemo(() => meetingsQuery.data ?? [], [meetingsQuery.data]);
  const links = useMemo(() => linksQuery.data ?? [], [linksQuery.data]);
  const [query, setQuery] = useState("");

  const isError =
    tasksQuery.isError || meetingsQuery.isError || linksQuery.isError;
  const isLoading =
    !isError &&
    (tasksQuery.isLoading || meetingsQuery.isLoading || linksQuery.isLoading);

  const retryLoad = () => {
    if (tasksQuery.isError) void tasksQuery.refetch();
    if (meetingsQuery.isError) void meetingsQuery.refetch();
    if (linksQuery.isError) void linksQuery.refetch();
  };

  const meetingsById = useMemo(
    () => new Map(meetings.map((m) => [m.id, m])),
    [meetings],
  );

  const alreadyInMeeting = useMemo(() => {
    const set = new Set<string>();
    if (!meetingId) return set;
    for (const l of links) {
      if (l.meeting_id === meetingId) set.add(l.task_id);
    }
    return set;
  }, [links, meetingId]);

  const carryOver = useMemo(
    () => carryOverTasks(tasks, links, meetingsById, meetingId),
    [tasks, links, meetingsById, meetingId],
  );

  const carryOverIds = useMemo(
    () => new Set(carryOver.map((c) => c.task.id)),
    [carryOver],
  );

  const otherTasks = useMemo(() => {
    return tasks.filter(
      (t) => !alreadyInMeeting.has(t.id) && !carryOverIds.has(t.id),
    );
  }, [tasks, alreadyInMeeting, carryOverIds]);

  const q = norm(query.trim());

  const visibleCarryOver = useMemo(
    () => (q ? carryOver.filter((c) => norm(c.task.title).includes(q)) : carryOver),
    [carryOver, q],
  );

  const visibleOther = useMemo(
    () => (q ? otherTasks.filter((t) => norm(t.title).includes(q)) : otherTasks),
    [otherTasks, q],
  );

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const allCarryOverSelected =
    carryOver.length > 0 && carryOver.every((c) => selectedSet.has(c.task.id));

  const toggle = (id: string) =>
    onChange(
      selectedSet.has(id)
        ? selected.filter((s) => s !== id)
        : [...selected, id],
    );

  const toggleAllCarryOver = () => {
    if (allCarryOverSelected) {
      onChange(selected.filter((id) => !carryOverIds.has(id)));
    } else {
      const next = new Set(selected);
      for (const c of carryOver) next.add(c.task.id);
      onChange(Array.from(next));
    }
  };

  const renderRow = (
    task: Task,
    metaSub?: string | null,
  ) => {
    const meta = TASK_STATUS_META[task.status];
    return (
      <label
        key={task.id}
        className="flex min-w-0 cursor-pointer items-start gap-2 border-b px-3 py-2 last:border-b-0 hover:bg-muted/50"
      >
        <Checkbox
          className="mt-0.5 shrink-0"
          checked={selectedSet.has(task.id)}
          onCheckedChange={() => toggle(task.id)}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm" title={task.title}>
            {task.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span
              className={cn(
                "rounded border px-1.5 text-[11px] font-medium",
                meta.badge,
              )}
            >
              {meta.label}
            </span>
            {metaSub && <span className="truncate">{metaSub}</span>}
          </span>
        </span>
      </label>
    );
  };

  const totalVisible = visibleCarryOver.length + visibleOther.length;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm công việc theo tên..."
            className="pl-8"
          />
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">
          Đã chọn {selected.length} việc
        </span>
      </div>

      <div className={cn("overflow-y-auto rounded-md border", listClassName)}>
        {isError ? (
          <div className="flex flex-col items-start gap-2 p-3 text-xs text-destructive">
            <p className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Không thể tải danh sách công việc. Vui lòng thử lại.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs text-foreground"
              onClick={retryLoad}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Thử lại
            </Button>
          </div>
        ) : isLoading ? (
          <p className="p-3 text-xs text-muted-foreground">Đang tải...</p>
        ) : totalVisible === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            Không có công việc phù hợp.
          </p>
        ) : (
          <>
            {visibleCarryOver.length > 0 && (
              <div>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-muted/80 px-3 py-1.5 backdrop-blur-sm">
                  <span className="min-w-0 truncate text-xs font-semibold text-foreground">
                    Việc còn tồn ({carryOver.length})
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllCarryOver}
                    className="shrink-0 text-xs font-medium text-primary hover:underline"
                  >
                    {allCarryOverSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                  </button>
                </div>
                {visibleCarryOver.map((c) =>
                  renderRow(
                    c.task,
                    `Qua ${c.meetingCount} kỳ họp · từ ${formatDayMonth(c.firstDate)}`,
                  ),
                )}
              </div>
            )}

            {visibleOther.length > 0 && (
              <div>
                {carryOver.length > 0 && (
                  <div className="sticky top-0 z-10 border-b bg-muted/80 px-3 py-1.5 text-xs font-semibold text-muted-foreground backdrop-blur-sm">
                    Công việc khác ({visibleOther.length})
                  </div>
                )}
                {visibleOther.map((t) => {
                  const ordered = orderedTaskMeetings(t.id, links, meetingsById);
                  const sub =
                    ordered.length > 0
                      ? `Qua ${ordered.length} kỳ họp · từ ${formatDayMonth(ordered[0].meeting.meeting_date)}`
                      : null;
                  return renderRow(t, sub);
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
