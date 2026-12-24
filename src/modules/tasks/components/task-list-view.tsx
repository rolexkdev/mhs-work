"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Circle,
  MoreHorizontal,
  Unlink,
  Pencil,
  Trash2,
  EyeOff,
  Copy,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { dueLabel, formatDate } from "@/lib/format";
import { stripFormatting } from "@/modules/tasks/comment-format";
import { FormattedComment } from "@/modules/tasks/components/formatted-comment";
import { Button } from "@/components/ui/button";
import { EditableTitle, InlineDateCell } from "@/components/inline-edit-cells";
import { ProgressDial } from "@/modules/tasks/components/progress-dial";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InlineSelectCell,
  type CellOption,
} from "@/modules/tasks/components/tag-cells";
import {
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  DEPARTMENTS,
  taskDepartmentsFor,
  TAG_COLOR_CLASS,
  categoryColor,
  colorOf,
  type TagColor,
} from "@/modules/tasks/constants";
import {
  AssigneePicker,
  AssigneeStack,
  peopleOf,
  type AssigneeOption,
  type Person,
} from "@/modules/tasks/components/assignee-stack";
import type { MeetingProgressLabel } from "@/modules/meetings/meeting-links";
import type {
  Task,
  TaskStatus,
  Profile,
  Meeting,
  TaskCategory,
} from "@/types/database";

export type GroupBy =
  | "none"
  | "department"
  | "category"
  | "assignee"
  | "status"
  | "meeting";

const DUE_TONE: Record<string, string> = {
  overdue: "text-red-600 font-medium",
  today: "text-amber-600 font-medium",
  soon: "text-amber-600",
  normal: "text-foreground",
  none: "text-muted-foreground",
};

const deptOptionsFor = (current: string | null): CellOption[] =>
  taskDepartmentsFor(current).map((d) => ({
    value: d.value,
    label: d.value,
    className: TAG_COLOR_CLASS[d.color],
  }));

const STATUS_OPTIONS: CellOption[] = TASK_STATUS_ORDER.map((s) => ({
  value: s,
  label: TASK_STATUS_META[s].label,
  className: TASK_STATUS_META[s].badge,
}));

// Màu chấm tròn đậm theo màu pill (để dấu hiệu màu ở thanh nhóm rõ hơn) và viền
// dọc bên trái: kéo màu của nhóm chạy suốt các hàng thuộc nhóm đó, để nhìn là
// biết ngay khối này thuộc phòng nào mà không phải dò ngược lên header.
// Class names stay literal so Tailwind can see them.
const ACCENT_CLASS: Record<TagColor, { dot: string; border: string }> = {
  gray: { dot: "bg-slate-400", border: "border-l-slate-400" },
  blue: { dot: "bg-blue-500", border: "border-l-blue-500" },
  navy: { dot: "bg-blue-800", border: "border-l-blue-800" },
  indigo: { dot: "bg-indigo-500", border: "border-l-indigo-500" },
  green: { dot: "bg-emerald-500", border: "border-l-emerald-500" },
  orange: { dot: "bg-orange-500", border: "border-l-orange-500" },
  red: { dot: "bg-red-500", border: "border-l-red-500" },
  crimson: { dot: "bg-red-800", border: "border-l-red-800" },
  purple: { dot: "bg-purple-500", border: "border-l-purple-500" },
  brown: { dot: "bg-amber-600", border: "border-l-amber-600" },
  pink: { dot: "bg-pink-500", border: "border-l-pink-500" },
  sky: { dot: "bg-sky-500", border: "border-l-sky-500" },
  yellow: { dot: "bg-yellow-500", border: "border-l-yellow-500" },
  teal: { dot: "bg-teal-500", border: "border-l-teal-500" },
};

const STATUS_BORDER: Record<TaskStatus, string> = {
  pending: "border-l-purple-500",
  todo: "border-l-slate-400",
  in_progress: "border-l-blue-500",
  blocked: "border-l-orange-500",
  review: "border-l-amber-500",
  done: "border-l-emerald-500",
};

/** Lớp màu cho thanh header và viền trái của từng nhóm. */
function groupAccent(
  groupBy: GroupBy,
  key: string,
  categories: TaskCategory[],
): { bar: string; dot: string; border: string } {
  // A category group takes the color the leader picked for it.
  const category =
    groupBy === "category" ? categories.find((c) => c.id === key) : undefined;
  if (category) {
    const c = categoryColor(category);
    return {
      bar: cn(TAG_COLOR_CLASS[c], "hover:brightness-95"),
      ...ACCENT_CLASS[c],
    };
  }
  const dept = groupBy === "department" ? key : "__none__";
  if (dept !== "__none__") {
    const c = colorOf(DEPARTMENTS, dept);
    return {
      bar: cn(TAG_COLOR_CLASS[c], "hover:brightness-95"),
      ...ACCENT_CLASS[c],
    };
  }
  if (groupBy === "status") {
    const meta = TASK_STATUS_META[key as TaskStatus];
    return {
      bar: cn(meta.badge, "hover:brightness-95"),
      dot: meta.dot,
      border: STATUS_BORDER[key as TaskStatus],
    };
  }
  return {
    bar: "bg-muted/20 hover:bg-muted/40",
    dot: "bg-muted-foreground/40",
    border: "border-l-muted-foreground/30",
  };
}

type Group = { key: string; label: string; tasks: Task[] };

function buildGroups(
  tasks: Task[],
  groupBy: GroupBy,
  profiles: Profile[],
  meetings: Meeting[],
  categories: TaskCategory[],
): Group[] {
  if (groupBy === "none") return [{ key: "all", label: "", tasks }];

  const map = new Map<string, Task[]>();
  const push = (k: string, t: Task) => {
    const arr = map.get(k) ?? [];
    arr.push(t);
    map.set(k, arr);
  };
  for (const t of tasks) {
    if (groupBy === "status") push(t.status, t);
    else if (groupBy === "department") push(t.department ?? "__none__", t);
    else if (groupBy === "category") push(t.category_id ?? "__none__", t);
    else if (groupBy === "assignee") {
      // Nhiều người phụ trách: việc hiện ở nhóm của từng người
      for (const id of t.assignee_ids.length ? t.assignee_ids : ["__none__"]) {
        push(id, t);
      }
    }
    else if (groupBy === "meeting") push(t.meeting_id ?? "__none__", t);
    else push("__none__", t);
  }

  const labelFor = (key: string): string => {
    if (key === "__none__") {
      if (groupBy === "assignee") return "Chưa giao";
      if (groupBy === "department") return "Chưa phân phòng";
      if (groupBy === "meeting") return "Không gắn họp";
      if (groupBy === "category") return "Chưa phân hạng mục";
    }
    if (groupBy === "category") {
      const c = categories.find((x) => x.id === key);
      return c ? `${c.department} · ${c.name}` : "Hạng mục đã xoá";
    }
    if (groupBy === "status") return TASK_STATUS_META[key as TaskStatus].label;
    if (groupBy === "assignee")
      return profiles.find((p) => p.id === key)?.full_name ?? "—";
    if (groupBy === "meeting")
      return meetings.find((m) => m.id === key)?.title ?? "—";
    return key; // department dùng chính text
  };

  let order: string[];
  if (groupBy === "status") order = [...TASK_STATUS_ORDER];
  else if (groupBy === "department")
    order = [...DEPARTMENTS.map((d) => d.value), "__none__"];
  else if (groupBy === "meeting")
    order = [...meetings.map((m) => m.id), "__none__"];
  else if (groupBy === "category") {
    // Department order of DEPARTMENTS, then the category order inside it.
    const deptIndex = (d: string) => {
      const i = DEPARTMENTS.findIndex((x) => x.value === d);
      return i < 0 ? DEPARTMENTS.length : i;
    };
    order = [
      ...[...categories]
        .sort(
          (a, b) =>
            deptIndex(a.department) - deptIndex(b.department) ||
            a.sort_order - b.sort_order,
        )
        .map((c) => c.id),
      "__none__",
    ];
  }
  else order = [...profiles.map((p) => p.id), "__none__"];

  const groups: Group[] = [];
  for (const key of order) {
    const t = map.get(key);
    if (t && t.length) groups.push({ key, label: labelFor(key), tasks: t });
  }
  // các nhóm còn lại không nằm trong order (vd phòng tự nhập)
  for (const [key, t] of map) {
    if (!groups.find((g) => g.key === key))
      groups.push({ key, label: labelFor(key), tasks: t });
  }
  return groups;
}

export function TaskListView({
  tasks,
  groupBy,
  profiles,
  meetings,
  categories = [],
  nameOf,
  onOpen,
  onDelete,
  onPatch,
  canHideWeek = false,
  onToggleWeekHidden,
  onUnlinkMeeting,
  meetingLabelOf,
}: {
  tasks: Task[];
  groupBy: GroupBy;
  profiles: Profile[];
  meetings: Meeting[];
  /** Needed for grouping by category. */
  categories?: TaskCategory[];
  nameOf: (id: string | null) => string | null;
  onOpen: (t: Task) => void;
  onDelete: (t: Task) => void;
  onPatch: (taskId: string, patch: Partial<Task>) => void;
  canHideWeek?: boolean;
  onToggleWeekHidden?: (t: Task) => void;
  /** Set on a meeting page: removes the task from the meeting (keeps the task). */
  onUnlinkMeeting?: (t: Task) => void;
  /** Set on a meeting page: carry-over label shown under the task title. */
  meetingLabelOf?: (taskId: string) => MeetingProgressLabel | null;
}) {
  const groups = useMemo(
    () => buildGroups(tasks, groupBy, profiles, meetings, categories),
    [tasks, groupBy, profiles, meetings, categories],
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const showDept = groupBy !== "department";

  // Bố cục cột (inline style để Tailwind không phải sinh class động)
  const template = [
    "minmax(220px,1.6fr)", // Công việc
    showDept ? "150px" : null, // Phòng/Nhóm
    "170px", // Người phụ trách
    "160px", // Trạng thái
    "90px", // Tiến độ
    "105px", // Ngày bắt đầu
    "105px", // Ngày kết thúc
    "minmax(240px,1.3fr)", // Báo cáo mới nhất
    "44px", // actions
  ]
    .filter(Boolean)
    .join(" ");

  const gridStyle = { gridTemplateColumns: template };

  const assigneeOptions: AssigneeOption[] = profiles.map((p) => ({
    value: p.id,
    label: p.full_name ?? p.email,
    avatarUrl: p.avatar_url,
  }));
  const avatarOf = (id: string | null) =>
    id ? profiles.find((p) => p.id === id)?.avatar_url ?? null : null;

  const renderGroupHeader = (g: Group) => {
    const isCollapsed = collapsed.has(g.key);
    const done = g.tasks.filter((t) => t.status === "done").length;
    const accent = groupAccent(groupBy, g.key, categories);
    return (
      <button
        onClick={() => toggle(g.key)}
        className={cn(
          "flex w-full items-center gap-2 border-b px-3 py-2.5 text-left transition sm:gap-2.5",
          accent.bar,
        )}
      >
        {isCollapsed ? (
          <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
        )}
        <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", accent.dot)} />
        <span className="min-w-0 truncate text-sm font-bold uppercase tracking-wide">
          {g.label}
        </span>
        <span className="shrink-0 rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-semibold">
          {g.tasks.length} việc
        </span>

        {/* Tỷ lệ hoàn thành của nhóm — nhìn thanh là biết phòng nào đang đuối */}
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs font-medium">
          <span className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-black/10 sm:block">
            <span
              className="block h-full rounded-full bg-current opacity-50"
              style={{
                width: `${Math.round((done / g.tasks.length) * 100)}%`,
              }}
            />
          </span>
          {done}/{g.tasks.length} xong
        </span>
      </button>
    );
  };

  return (
    <>
      {/* ── Điện thoại: mỗi việc là một thẻ, chạm để mở chi tiết ── */}
      <div className="space-y-3 md:hidden">
        {groups.map((g) => {
          const accent = groupAccent(groupBy, g.key, categories);
          return (
            <div
              key={g.key}
              className={cn(
                "overflow-hidden rounded-lg border bg-card",
                groupBy !== "none" && cn("border-l-4", accent.border),
              )}
            >
              {groupBy !== "none" && renderGroupHeader(g)}
              {!collapsed.has(g.key) && (
                <div className="divide-y">
                  {g.tasks.map((t) => (
                    <MobileTaskRow
                      key={t.id}
                      task={t}
                      showDept={showDept}
                      assignees={peopleOf(t.assignee_ids, nameOf, avatarOf)}
                      onOpen={() => onOpen(t)}
                      onPatch={(p) => onPatch(t.id, p)}
                      onDelete={() => onDelete(t)}
                      canHideWeek={canHideWeek}
                      onToggleWeekHidden={
                        onToggleWeekHidden ? () => onToggleWeekHidden(t) : undefined
                      }
                      onUnlinkMeeting={
                        onUnlinkMeeting ? () => onUnlinkMeeting(t) : undefined
                      }
                      meetingLabel={meetingLabelOf?.(t.id) ?? null}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Máy tính: bảng đầy đủ, sửa nhanh ngay trên dòng ── */}
      <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
      <div className="min-w-[1400px]">
        {/* Header */}
        <div
          className="grid items-center gap-x-4 border-b bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground"
          style={gridStyle}
        >
          <span className="truncate">Công việc</span>
          {showDept && <span className="truncate">Phòng/Nhóm</span>}
          <span className="truncate">Người phụ trách</span>
          <span className="truncate">Trạng thái</span>
          <span className="truncate">Tiến độ</span>
          <span className="truncate">Ngày bắt đầu</span>
          <span className="truncate">Ngày kết thúc</span>
          <span className="truncate">Báo cáo mới nhất</span>
          <span />
        </div>

        {groups.map((g) => {
          const isCollapsed = collapsed.has(g.key);
          const accent = groupAccent(groupBy, g.key, categories);
          return (
            <div
              key={g.key}
              className={cn(groupBy !== "none" && cn("border-l-4", accent.border))}
            >
              {groupBy !== "none" && renderGroupHeader(g)}

              {!isCollapsed &&
                g.tasks.map((t) => {
                  const isDone = t.status === "done";
                  const due = dueLabel(t.due_date, {
                    done: isDone || t.status === "pending",
                  });
                  return (
                    <div
                      key={t.id}
                      className="grid items-center gap-x-4 border-b px-4 py-2 last:border-0 hover:bg-muted/30"
                      style={gridStyle}
                    >
                      {/* Công việc */}
                      <div className="flex min-w-0 items-center gap-2.5">
                        <button
                          onClick={() =>
                            onPatch(t.id, {
                              status: isDone ? "in_progress" : "done",
                            })
                          }
                          title={isDone ? "Bỏ hoàn thành" : "Đánh dấu xong"}
                        >
                          {isDone ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0 text-muted-foreground hover:text-foreground" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <EditableTitle
                            value={t.title}
                            isDone={isDone}
                            onOpen={() => onOpen(t)}
                            onRename={(title) => onPatch(t.id, { title })}
                          />
                          {(() => {
                            const lbl = meetingLabelOf?.(t.id);
                            if (!lbl) return null;
                            return (
                              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                {lbl.prefixText}
                                {lbl.progressText && (
                                  <>
                                    {" · "}
                                    <span
                                      className={cn(
                                        lbl.unchanged &&
                                          "font-medium text-amber-600 dark:text-amber-400",
                                      )}
                                    >
                                      {lbl.progressText}
                                    </span>
                                  </>
                                )}
                              </p>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Phòng/Nhóm */}
                      {showDept && (
                        <div className="min-w-0">
                          <InlineSelectCell
                            value={t.department}
                            options={deptOptionsFor(t.department)}
                            onChange={(v) => onPatch(t.id, { department: v })}
                          />
                        </div>
                      )}

                      {/* Người phụ trách */}
                      <div className="min-w-0">
                        <AssigneePicker
                          value={t.assignee_ids}
                          options={assigneeOptions}
                          onChange={(ids) =>
                            onPatch(t.id, { assignee_ids: ids })
                          }
                        >
                          <button className="flex min-w-0 max-w-full items-center rounded px-1 py-0.5 text-xs hover:bg-muted/60">
                            <AssigneeStack
                              people={peopleOf(t.assignee_ids, nameOf, avatarOf)}
                              empty={
                                <span className="text-muted-foreground/60">
                                  + Trống
                                </span>
                              }
                            />
                          </button>
                        </AssigneePicker>
                      </div>

                      {/* Trạng thái */}
                      <div className="min-w-0">
                        <InlineSelectCell
                          value={t.status}
                          options={STATUS_OPTIONS}
                          allowEmpty={false}
                          onChange={(v) =>
                            v && onPatch(t.id, { status: v as TaskStatus })
                          }
                        />
                      </div>

                      {/* Tiến độ */}
                      <div className="flex min-w-0 items-center">
                        <ProgressDial
                          value={t.manual_progress}
                          readOnly
                          size={36}
                          strokeWidth={4}
                        />
                      </div>

                      {/* Ngày bắt đầu */}
                      <InlineDateCell
                        value={t.start_date}
                        label={t.start_date ? formatDate(t.start_date) : "—"}
                        className="text-muted-foreground"
                        onChange={(iso) => onPatch(t.id, { start_date: iso })}
                      />

                      {/* Ngày kết thúc */}
                      <InlineDateCell
                        value={t.due_date}
                        label={due.text}
                        className={DUE_TONE[due.tone]}
                        onChange={(iso) => onPatch(t.id, { due_date: iso })}
                      />

                      {/* Báo cáo mới nhất */}
                      <LatestUpdateCell
                        value={t.latest_update}
                        title={t.title}
                        onOpen={() => onOpen(t)}
                      />

                      {/* Actions */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onOpen(t)}>
                            <Pencil className="h-4 w-4" /> Mở chi tiết
                          </DropdownMenuItem>
                          {canHideWeek && onToggleWeekHidden && (
                            <DropdownMenuItem
                              onClick={() => onToggleWeekHidden(t)}
                            >
                              <EyeOff className="h-4 w-4" /> Ẩn khỏi tuần này
                            </DropdownMenuItem>
                          )}
                          {onUnlinkMeeting && (
                            <DropdownMenuItem onClick={() => onUnlinkMeeting(t)}>
                              <Unlink className="h-4 w-4" /> Gỡ khỏi họp
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onClick={() => onDelete(t)}
                            className="text-red-600 focus:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" /> Xoá
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
      </div>
    </>
  );
}

/**
 * Một công việc trên điện thoại.
 *
 * Bảng ngang 1400px không cuộn nổi bằng ngón tay, nên mobile xếp mọi thông tin
 * theo chiều dọc: chạm vào thẻ là mở chi tiết (nơi sửa được mọi trường), chỉ
 * giữ lại nút đánh dấu xong ngay tại thẻ vì đó là thao tác dùng nhiều nhất.
 */
function MobileTaskRow({
  task: t,
  showDept,
  assignees,
  onOpen,
  onPatch,
  onDelete,
  canHideWeek,
  onToggleWeekHidden,
  onUnlinkMeeting,
  meetingLabel,
}: {
  task: Task;
  showDept: boolean;
  assignees: Person[];
  onOpen: () => void;
  onPatch: (patch: Partial<Task>) => void;
  onDelete: () => void;
  canHideWeek?: boolean;
  onToggleWeekHidden?: () => void;
  onUnlinkMeeting?: () => void;
  meetingLabel?: MeetingProgressLabel | null;
}) {
  const isDone = t.status === "done";
  const due = dueLabel(t.due_date, { done: isDone || t.status === "pending" });
  const status = TASK_STATUS_META[t.status];
  const deptColor = t.department ? colorOf(DEPARTMENTS, t.department) : null;

  return (
    <div className="flex items-start gap-2 px-3 py-3 active:bg-muted/40">
      {/* Đánh dấu xong — vùng chạm 44px theo khuyến nghị của iOS/Android */}
      <button
        onClick={() => onPatch({ status: isDone ? "in_progress" : "done" })}
        aria-label={isDone ? "Bỏ hoàn thành" : "Đánh dấu xong"}
        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center"
      >
        {isDone ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        ) : (
          <Circle className="h-5 w-5 text-muted-foreground" />
        )}
      </button>

      <button onClick={onOpen} className="min-w-0 flex-1 space-y-1.5 text-left">
        <p
          className={cn(
            "line-clamp-2 text-[15px] font-medium leading-snug",
            isDone && "text-muted-foreground line-through",
          )}
        >
          {t.title}
        </p>

        {meetingLabel && (
          <p className="break-words text-[11px] text-muted-foreground">
            {meetingLabel.prefixText}
            {meetingLabel.progressText && (
              <>
                {" · "}
                <span
                  className={cn(
                    meetingLabel.unchanged &&
                      "font-medium text-amber-600 dark:text-amber-400",
                  )}
                >
                  {meetingLabel.progressText}
                </span>
              </>
            )}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "rounded border px-1.5 py-0.5 text-[11px] font-medium",
              status.badge,
            )}
          >
            {status.label}
          </span>
          {showDept && t.department && deptColor && (
            <span
              className={cn(
                "max-w-[45%] truncate rounded px-1.5 py-0.5 text-[11px] font-medium",
                TAG_COLOR_CLASS[deptColor],
              )}
            >
              {t.department}
            </span>
          )}
          <span className={cn("text-[11px]", DUE_TONE[due.tone])}>
            {due.text}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <AssigneeStack
            people={assignees}
            avatarClassName="h-4 w-4"
            fallbackClassName="text-[8px]"
            empty={<span className="italic">Chưa giao</span>}
          />
        </div>

        {t.latest_update && (
          <p className="line-clamp-2 whitespace-pre-line rounded bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
            {stripFormatting(t.latest_update)}
          </p>
        )}
      </button>

      <div className="flex shrink-0 flex-col items-center gap-1">
        <ProgressDial
          value={t.manual_progress}
          readOnly
          size={38}
          strokeWidth={4}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onOpen}>
              <Pencil className="h-4 w-4" /> Mở chi tiết
            </DropdownMenuItem>
            {canHideWeek && onToggleWeekHidden && (
              <DropdownMenuItem onClick={onToggleWeekHidden}>
                <EyeOff className="h-4 w-4" /> Ẩn khỏi tuần này
              </DropdownMenuItem>
            )}
            {onUnlinkMeeting && (
              <DropdownMenuItem onClick={onUnlinkMeeting}>
                <Unlink className="h-4 w-4" /> Gỡ khỏi họp
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={onDelete}
              className="text-red-600 focus:text-red-600"
            >
              <Trash2 className="h-4 w-4" /> Xoá
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/**
 * Latest report: people often type multi-line lists ("1. ... 2. ..."), so the
 * cell always shows a 2-line preview and keeps the row height fixed. Long
 * reports open in a popover wide enough to read, instead of expanding inside
 * the narrow column and stretching the whole row.
 */
function LatestUpdateCell({
  value,
  title,
  onOpen,
}: {
  value: string | null;
  title: string;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);

  if (!value) {
    return <span className="text-xs text-muted-foreground/50">—</span>;
  }

  const plain = stripFormatting(value);
  const lineCount = plain.split("\n").filter((l) => l.trim()).length;
  // Rough guess: several lines, or one line longer than two rows of the cell.
  const isLong = lineCount > 2 || plain.length > 110;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      toast.success("Đã sao chép báo cáo");
    } catch {
      toast.error("Không sao chép được, hãy thử lại");
    }
  };

  const preview = (
    <span className="line-clamp-2 whitespace-pre-line break-words text-left text-xs text-muted-foreground">
      {plain}
    </span>
  );

  if (!isLong) {
    return (
      <button
        onClick={() => onOpen()}
        className="block min-w-0 w-full text-left hover:[&>span]:text-foreground"
      >
        {preview}
      </button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            "group block min-w-0 w-full text-left hover:[&>span:first-child]:text-foreground",
            open && "[&>span:first-child]:text-foreground",
          )}
        >
          {preview}
          <span className="mt-0.5 block text-[11px] font-medium text-primary group-hover:underline">
            Xem thêm ({lineCount} dòng)
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        collisionPadding={16}
        className="flex max-h-[min(70vh,560px)] w-[min(480px,calc(100vw-32px))] flex-col p-0"
      >
        <div className="border-b px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Báo cáo mới nhất
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm font-semibold">{title}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <FormattedComment content={value} className="leading-relaxed" />
        </div>
        <div className="flex items-center justify-end gap-2 border-t px-3 py-2">
          <Button variant="ghost" size="sm" onClick={copy}>
            <Copy className="h-3.5 w-3.5" /> Sao chép
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setOpen(false);
              onOpen();
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" /> Mở chi tiết
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
