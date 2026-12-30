"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, RefreshCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { MEETING_STATUS_META } from "@/modules/tasks/constants";
import { useTasks } from "@/modules/tasks/hooks";
import {
  useCreateMeeting,
  useLinkTasksToMeeting,
  useMeetings,
  useTaskMeetings,
  useUpdateMeeting,
} from "@/modules/meetings/hooks";
import { carryOverTasks } from "@/modules/meetings/meeting-links";
import { TaskPicker } from "@/modules/meetings/task-picker";
import { MinutesField } from "@/modules/meetings/minutes-field";
import type { ParsedMinutes } from "@/modules/meetings/parse-minutes";
import type { Meeting, MeetingStatus } from "@/types/database";

const STATUS_ORDER: MeetingStatus[] = ["planned", "ongoing", "closed"];

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 16);
}

export function MeetingFormDialog({
  open,
  onOpenChange,
  meeting,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  meeting?: Meeting | null;
}) {
  const isEdit = !!meeting;
  const router = useRouter();
  const createMeeting = useCreateMeeting();
  const updateMeeting = useUpdateMeeting();
  const linkTasks = useLinkTasksToMeeting();

  const tasksQuery = useTasks();
  const meetingsQuery = useMeetings();
  const linksQuery = useTaskMeetings();
  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const meetings = useMemo(() => meetingsQuery.data ?? [], [meetingsQuery.data]);
  const links = useMemo(() => linksQuery.data ?? [], [linksQuery.data]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<MeetingStatus>("planned");
  const [taskIds, setTaskIds] = useState<string[]>([]);
  const preselectedRef = useRef(false);

  const meetingsById = useMemo(
    () => new Map(meetings.map((m) => [m.id, m])),
    [meetings],
  );

  const pickerReady =
    isEdit ||
    (tasksQuery.isSuccess && meetingsQuery.isSuccess && linksQuery.isSuccess);
  const pickerError =
    !isEdit &&
    (tasksQuery.isError || meetingsQuery.isError || linksQuery.isError);
  const pickerLoading = !isEdit && !pickerReady && !pickerError;

  const retryPickerLoad = () => {
    if (tasksQuery.isError) void tasksQuery.refetch();
    if (meetingsQuery.isError) void meetingsQuery.refetch();
    if (linksQuery.isError) void linksQuery.refetch();
  };

  useEffect(() => {
    if (!open) {
      preselectedRef.current = false;
      return;
    }
    setTitle(meeting?.title ?? "");
    setDescription(meeting?.description ?? "");
    setDate(
      toLocalInput(meeting?.meeting_date ?? new Date().toISOString()),
    );
    setStatus(meeting?.status ?? "planned");
    setTaskIds([]);
  }, [open, meeting]);

  /** A new meeting also takes its title and date from the minutes. */
  function handleImported(parsed: ParsedMinutes) {
    if (isEdit) return;
    if (parsed.title && !title.trim()) setTitle(parsed.title);
    if (parsed.date) setDate(toLocalInput(parsed.date.toISOString()));
  }

  // Pre-tick unfinished carried-over tasks once per dialog opening, only after
  // all three queries succeed. Refetches / Realtime never re-tick.
  useEffect(() => {
    if (!open || isEdit || preselectedRef.current || !pickerReady) return;
    preselectedRef.current = true;
    const ids = carryOverTasks(tasks, links, meetingsById).map((c) => c.task.id);
    setTaskIds(ids);
  }, [open, isEdit, pickerReady, tasks, links, meetingsById]);

  const pending =
    createMeeting.isPending || updateMeeting.isPending || linkTasks.isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (!isEdit && (!pickerReady || !preselectedRef.current)) return;
    void save();
  }

  async function save() {
    const meeting_date = date
      ? new Date(date).toISOString()
      : new Date().toISOString();

    if (isEdit && meeting) {
      await updateMeeting.mutateAsync({
        id: meeting.id,
        title: title.trim(),
        description: description.trim() || null,
        meeting_date,
        status,
      });
    } else {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const created = await createMeeting.mutateAsync({
        title: title.trim(),
        description: description.trim() || null,
        meeting_date,
        created_by: user.id,
      });
      if (taskIds.length) {
        // The meeting already exists; a failed link (toast shown by the hook)
        // must not leave the dialog open for a duplicate submit.
        await linkTasks
          .mutateAsync({ meetingId: created.id, taskIds })
          .catch(() => undefined);
      }
      onOpenChange(false);
      router.push(`/meetings/${created.id}`);
      return;
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Chỉnh sửa cuộc họp" : "Tạo cuộc họp giao ban"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="m-title">Tiêu đề *</Label>
            <Input
              id="m-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Giao ban tuần 26 — tháng 6/2026"
              autoFocus
              required
            />
          </div>

          <MinutesField
            value={description}
            onChange={setDescription}
            onImported={handleImported}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="m-date">Thời gian họp</Label>
              <Input
                id="m-date"
                type="datetime-local"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label>Trạng thái</Label>
              <Select
                value={status}
                onValueChange={(v) => setStatus(v as MeetingStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_ORDER.map((s) => (
                    <SelectItem key={s} value={s}>
                      {MEETING_STATUS_META[s].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!isEdit && (
            <div className="min-w-0 space-y-1.5">
              <Label>Gắn công việc vào cuộc họp</Label>
              {pickerError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <span className="flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    Không thể tải danh sách công việc còn tồn. Vui lòng thử lại.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs text-foreground"
                    onClick={retryPickerLoad}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Thử lại
                  </Button>
                </div>
              ) : (
                <TaskPicker selected={taskIds} onChange={setTaskIds} />
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" disabled={pending || !pickerReady}>
              {pending
                ? "Đang lưu..."
                : pickerLoading
                  ? "Đang tải..."
                  : isEdit
                    ? "Lưu"
                    : "Tạo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
