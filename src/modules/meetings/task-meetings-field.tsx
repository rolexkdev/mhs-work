"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarDays, Plus, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TASK_STATUS_META } from "@/modules/tasks/constants";
import {
  useLinkTasksToMeeting,
  useTaskMeetings,
  useUnlinkTaskFromMeeting,
} from "@/modules/meetings/hooks";
import { orderedTaskMeetings } from "@/modules/meetings/meeting-links";
import type { Meeting } from "@/types/database";

/**
 * Full meeting trail for a task inside TaskDetailPanel:
 * - Summary line from 2 meetings on ("Qua n kỳ họp, từ dd/MM/yyyy")
 * - Oldest-first list with date, meeting link, recorded status & progress, added date
 * - Add to another meeting (Select, matching other pickers in the Sheet) and remove with confirmation
 */
export function TaskMeetingsField({
  taskId,
  taskTitle,
  meetings,
  onOverlayOpenChange,
}: {
  taskId: string;
  taskTitle: string;
  meetings: Meeting[];
  /** Notifies parent Sheet so Escape closes the menu/dialog instead of the sheet. */
  onOverlayOpenChange?: (open: boolean) => void;
}) {
  const linksQuery = useTaskMeetings();
  const links = useMemo(() => linksQuery.data ?? [], [linksQuery.data]);
  const linkTasks = useLinkTasksToMeeting();
  const unlinkTask = useUnlinkTaskFromMeeting();

  const [addOpen, setAddOpen] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Meeting | null>(null);

  useEffect(() => {
    onOverlayOpenChange?.(addOpen || pendingRemove !== null);
  }, [addOpen, pendingRemove, onOverlayOpenChange]);

  useEffect(() => {
    return () => {
      onOverlayOpenChange?.(false);
    };
  }, [onOverlayOpenChange]);

  const meetingsById = useMemo(
    () => new Map(meetings.map((m) => [m.id, m])),
    [meetings],
  );

  const entries = useMemo(
    () => orderedTaskMeetings(taskId, links, meetingsById),
    [taskId, links, meetingsById],
  );

  const linkedIds = useMemo(
    () => new Set(entries.map((e) => e.meeting.id)),
    [entries],
  );

  const availableMeetings = useMemo(
    () => meetings.filter((m) => !linkedIds.has(m.id)),
    [meetings, linkedIds],
  );

  const handleAdd = (meetingId: string) => {
    setAddOpen(false);
    linkTasks.mutate({ meetingId, taskIds: [taskId] });
  };

  return (
    <div className="min-w-0 space-y-2 border-t pt-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays className="h-4 w-4 shrink-0" />
          <span className="font-medium text-foreground">Cuộc họp</span>
          {linksQuery.isSuccess && entries.length >= 2 && (
            <span className="truncate text-xs text-muted-foreground">
              · Qua {entries.length} kỳ họp, từ{" "}
              {formatDate(entries[0].meeting.meeting_date)}
            </span>
          )}
        </div>

        <Select
          value=""
          open={addOpen}
          onOpenChange={setAddOpen}
          onValueChange={handleAdd}
          disabled={
            !linksQuery.isSuccess ||
            availableMeetings.length === 0 ||
            linkTasks.isPending
          }
        >
          <SelectTrigger
            aria-label="Thêm cuộc họp"
            className="h-7 w-auto shrink-0 gap-1.5 bg-background px-2 text-xs font-medium shadow-none hover:bg-accent hover:text-accent-foreground"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <SelectValue placeholder="Thêm cuộc họp" />
          </SelectTrigger>
          <SelectContent
            align="end"
            className="w-72 max-w-[calc(100vw-2rem)]"
          >
            {availableMeetings.map((m) => (
              <SelectItem
                key={m.id}
                value={m.id}
                className="[&>span:last-child]:min-w-0 [&>span:last-child]:flex-1"
              >
                <span className="block truncate font-medium">{m.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatDate(m.meeting_date)}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {linksQuery.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            Không thể tải danh sách cuộc họp.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs text-foreground"
            onClick={() => void linksQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </Button>
        </div>
      ) : linksQuery.isLoading || !linksQuery.isSuccess ? (
        <p className="text-xs text-muted-foreground">Đang tải...</p>
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">Chưa gắn cuộc họp nào.</p>
      ) : (
        <ul className="space-y-1.5">
          {entries.map(({ link, meeting }) => {
            const statusMeta = link.recorded_status
              ? TASK_STATUS_META[link.recorded_status]
              : null;
            return (
              <li
                key={meeting.id}
                className="flex min-w-0 items-start justify-between gap-2 rounded-md border bg-muted/20 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatDate(meeting.meeting_date)}
                    </span>
                    <Link
                      href={`/meetings/${meeting.id}`}
                      className="min-w-0 truncate font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {meeting.title}
                    </Link>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span>
                      Ghi nhận:{" "}
                      {statusMeta ? (
                        <span
                          className={cn(
                            "inline-block rounded border px-1 py-0 text-[10px] font-medium",
                            statusMeta.badge,
                          )}
                        >
                          {statusMeta.label}
                        </span>
                      ) : (
                        "—"
                      )}{" "}
                      ·{" "}
                      <span className="font-medium tabular-nums text-foreground">
                        {link.recorded_progress !== null
                          ? `${link.recorded_progress}%`
                          : "—"}
                      </span>
                    </span>
                    {link.added_at && (
                      <span className="tabular-nums">
                        · Thêm ngày {formatDate(link.added_at)}
                      </span>
                    )}
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive"
                  title="Gỡ khỏi cuộc họp"
                  aria-label={`Gỡ khỏi ${meeting.title}`}
                  disabled={unlinkTask.isPending}
                  onClick={() => setPendingRemove(meeting)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={pendingRemove !== null}
        onOpenChange={(v) => {
          if (!v) setPendingRemove(null);
        }}
        title="Gỡ công việc khỏi cuộc họp?"
        description={
          pendingRemove
            ? `"${taskTitle}" sẽ bị gỡ khỏi "${pendingRemove.title}" và mất mốc tiến độ đã ghi nhận tại cuộc họp này.`
            : undefined
        }
        confirmLabel="Gỡ khỏi họp"
        destructive
        onConfirm={() => {
          if (pendingRemove) {
            unlinkTask.mutate({ taskId, meetingId: pendingRemove.id });
          }
          setPendingRemove(null);
        }}
      />
    </div>
  );
}
