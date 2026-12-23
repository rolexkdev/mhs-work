"use client";

import { useEffect, useRef, useState } from "react";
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
import { FormatTextarea } from "@/modules/tasks/components/format-textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  taskDepartmentsFor,
  RECURRENCE_LABEL,
  RECURRENCE_ORDER,
} from "@/modules/tasks/constants";
import { toast } from "sonner";
import { useCreateTask, useUpdateTask } from "@/modules/tasks/hooks";
import { DATE_RANGE_ERROR, isDateRangeValid } from "@/modules/tasks/dates";
import {
  AssigneePicker,
  AssigneeStack,
  peopleOf,
} from "@/modules/tasks/components/assignee-stack";
import { useProfiles } from "@/modules/auth/use-profiles";
import {
  categoriesOf,
  useTaskCategories,
} from "@/modules/tasks/category-hooks";
import type { Task, Meeting } from "@/types/database";

const NO_MEETING = "__none__";
const NO_DEPT = "__none__";
const NO_CATEGORY = "__none__";

function toDateInput(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}
function toIso(dateInput: string): string | null {
  return dateInput ? new Date(dateInput).toISOString() : null;
}

export function TaskFormDialog({
  open,
  onOpenChange,
  task,
  meetings,
  defaultMeetingId,
  lockMeeting,
  defaultDepartment,
  defaultCategoryId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  task?: Task | null;
  meetings: Meeting[];
  defaultMeetingId?: string | null;
  /** Khoá chọn cuộc họp (khi tạo task từ trong trang chi tiết họp) */
  lockMeeting?: boolean;
  /** Prefilled for a new task (e.g. the category being viewed). */
  defaultDepartment?: string | null;
  defaultCategoryId?: string | null;
}) {
  const isEdit = !!task;
  const { data: profiles = [] } = useProfiles();
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const { data: allCategories = [] } = useTaskCategories();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignees, setAssignees] = useState<string[]>([]);
  const [meetingId, setMeetingId] = useState<string>(NO_MEETING);
  const [department, setDepartment] = useState<string>(NO_DEPT);
  const [categoryId, setCategoryId] = useState<string>(NO_CATEGORY);
  const [status, setStatus] = useState<Task["status"]>("todo");
  const [recurrence, setRecurrence] = useState<Task["recurrence"]>("none");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");

  const wasOpen = useRef(false);
  const loadedTaskId = useRef<string | null>(null);

  // Reset only when opening (closed -> open) or switching to a different task,
  // so changing URL defaults or realtime refetches do not wipe typed input.
  useEffect(() => {
    const nextTaskId = task?.id ?? null;
    if (!open) {
      wasOpen.current = false;
      loadedTaskId.current = null;
      return;
    }
    if (wasOpen.current && loadedTaskId.current === nextTaskId) return;
    wasOpen.current = true;
    loadedTaskId.current = nextTaskId;

    setTitle(task?.title ?? "");
    setDescription(task?.description ?? "");
    setAssignees(task?.assignee_ids ?? []);
    setMeetingId(task?.meeting_id ?? defaultMeetingId ?? NO_MEETING);
    setDepartment(
      (task ? task.department : defaultDepartment) ?? NO_DEPT,
    );
    setCategoryId(
      (task ? task.category_id : defaultCategoryId) ?? NO_CATEGORY,
    );
    setStatus(task?.status ?? "todo");
    setRecurrence(task?.recurrence ?? "none");
    setStartDate(toDateInput(task?.start_date ?? null));
    setDueDate(toDateInput(task?.due_date ?? null));
  }, [open, task, defaultMeetingId, defaultDepartment, defaultCategoryId]);

  const categoryOptions = categoriesOf(
    allCategories,
    department === NO_DEPT ? null : department,
  );

  function handleDepartmentChange(v: string) {
    setDepartment(v);
    // Categories belong to one department.
    setCategoryId(NO_CATEGORY);
  }

  const pending = createTask.isPending || updateTask.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (!isDateRangeValid(startDate, dueDate)) {
      toast.error(DATE_RANGE_ERROR);
      return;
    }

    const common = {
      title: title.trim(),
      description: description.trim() || null,
      assignee_ids: assignees,
      meeting_id: meetingId === NO_MEETING ? null : meetingId,
      department: department === NO_DEPT ? null : department,
      category_id: categoryOptions.some((c) => c.id === categoryId)
        ? categoryId
        : null,
      status,
      recurrence,
      start_date: toIso(startDate),
      due_date: toIso(dueDate),
    };

    if (isEdit && task) {
      await updateTask.mutateAsync({ id: task.id, ...common });
    } else {
      await createTask.mutateAsync(common);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle className="text-lg">
            {isEdit ? "Chỉnh sửa công việc" : "Tạo công việc mới"}
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            {isEdit
              ? "Cập nhật thông tin và phân loại công việc."
              : "Điền tiêu đề và phân loại để giao việc cho thành viên."}
          </p>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {/* --- Nội dung --- */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="title">Tiêu đề công việc *</FieldLabel>
                <Input
                  id="title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Mua CPU để kết nối TV phòng họp"
                  className="h-11 text-base font-medium"
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel htmlFor="desc">Mô tả</FieldLabel>
                <FormatTextarea
                  id="desc"
                  value={description}
                  onChange={(v) => setDescription(v)}
                  placeholder="Chi tiết công việc, yêu cầu cần đạt..."
                  minRows={3}
                  recalcKey={open}
                />
              </div>
            </div>

            {/* --- Phân loại --- */}
            <Section title="Phân loại & phân công">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <FieldLabel>Người thực hiện</FieldLabel>
                  <AssigneePicker
                    value={assignees}
                    options={profiles.map((p) => ({
                      value: p.id,
                      label: p.full_name ?? p.email,
                      avatarUrl: p.avatar_url,
                    }))}
                    onChange={setAssignees}
                  >
                    <button
                      type="button"
                      className="flex h-10 w-full min-w-0 items-center rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <AssigneeStack
                        people={peopleOf(
                          assignees,
                          (id) => {
                            const p = profiles.find((x) => x.id === id);
                            return p ? p.full_name ?? p.email : null;
                          },
                          (id) =>
                            profiles.find((x) => x.id === id)?.avatar_url ?? null,
                        )}
                        empty="Chưa giao"
                      />
                    </button>
                  </AssigneePicker>
                </div>

                <div className="space-y-1.5">
                  <FieldLabel>Trạng thái</FieldLabel>
                  <Select
                    value={status}
                    onValueChange={(v) => {
                      if (v !== "review") setStatus(v as Task["status"]);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TASK_STATUS_ORDER.filter(
                        (s) => s !== "review" || status === "review",
                      ).map((s) => (
                        <SelectItem
                          key={s}
                          value={s}
                          disabled={s === "review"}
                        >
                          {TASK_STATUS_META[s].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <FieldLabel>Phòng/Nhóm</FieldLabel>
                  <Select value={department} onValueChange={handleDepartmentChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_DEPT}>Chưa phân phòng</SelectItem>
                      {taskDepartmentsFor(department === NO_DEPT ? null : department).map((d) => (
                        <SelectItem key={d.value} value={d.value}>
                          {d.value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <FieldLabel>Hạng mục</FieldLabel>
                  <Select
                    value={categoryId}
                    onValueChange={setCategoryId}
                    disabled={categoryOptions.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_CATEGORY}>
                        {department === NO_DEPT
                          ? "Chọn phòng/nhóm trước"
                          : "Chưa phân hạng mục"}
                      </SelectItem>
                      {categoryOptions.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <FieldLabel>Cuộc họp</FieldLabel>
                  <Select
                    value={meetingId}
                    onValueChange={setMeetingId}
                    disabled={lockMeeting}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_MEETING}>Không gắn họp</SelectItem>
                      {meetings.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </Section>

            {/* --- Thời gian --- */}
            <Section title="Thời gian">
              <div className="mb-4 space-y-1.5">
                <FieldLabel>Lặp lại</FieldLabel>
                <Select
                  value={recurrence}
                  onValueChange={(v) =>
                    setRecurrence(v as Task["recurrence"])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RECURRENCE_ORDER.map((r) => (
                      <SelectItem key={r} value={r}>
                        {RECURRENCE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Việc lặp lại sẽ luôn hiển thị ở mọi tuần.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="start">Ngày bắt đầu</FieldLabel>
                  <Input
                    id="start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <FieldLabel htmlFor="due">Hạn chót</FieldLabel>
                  <Input
                    id="due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>
            </Section>
          </div>

          <DialogFooter className="border-t bg-muted/30 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Đang lưu..." : isEdit ? "Lưu thay đổi" : "Tạo công việc"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Label nhỏ, đồng nhất cho mọi trường trong form. */
function FieldLabel({
  children,
  htmlFor,
}: {
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <Label
      htmlFor={htmlFor}
      className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
    >
      {children}
    </Label>
  );
}

/** Nhóm trường có tiêu đề + đường kẻ phân cách. */
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-foreground/70">
          {title}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>
      {children}
    </div>
  );
}
