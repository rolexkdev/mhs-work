"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { vi } from "date-fns/locale";
import {
  AtSign,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Eye,
  FolderX,
  MessageSquare,
  Plus,
  Reply,
  RotateCcw,
  Trash2,
  TrendingUp,
  Undo2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, initials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProfiles } from "@/modules/auth/use-profiles";
import { statusLabelPlain } from "@/modules/tasks/constants";
import { stripFormatting } from "@/modules/tasks/comment-format";
import {
  useMarkNotificationsRead,
  useNotifications,
} from "@/modules/notifications/hooks";
import {
  turnOffPush,
  usePushNotifications,
} from "@/modules/notifications/push-hooks";
import type {
  AppNotification,
  NotificationField,
  NotificationKind,
} from "@/types/database";

const KIND_ICON: Record<NotificationKind, typeof Bell> = {
  assigned: UserPlus,
  comment: MessageSquare,
  due_date: CalendarClock,
  update: TrendingUp,
  created: Plus,
  unassigned: UserMinus,
  deleted: Trash2,
  restored: Undo2,
  category_deleted: FolderX,
  mention: AtSign,
  reply: Reply,
  review_request: Eye,
  review_approved: CheckCircle2,
  review_returned: RotateCcw,
};

/** Labels of `data.fields`, in the order they are listed. */
const FIELD_LABEL: Record<NotificationField, string> = {
  title: "tiêu đề",
  description: "mô tả",
  note: "ghi chú",
  category: "hạng mục",
  start_date: "ngày bắt đầu",
  department: "phòng ban",
  priority: "độ ưu tiên",
  recurrence: "lặp lại",
  meeting: "cuộc họp",
};
const FIELD_ORDER = Object.keys(FIELD_LABEL) as NotificationField[];

function Quote({ text }: { text: string }) {
  return <span className="mt-0.5 line-clamp-2 block italic">“{text}”</span>;
}

/**
 * 'update' notification: status, progress, latest report and the other
 * edited fields, whichever changed. Rows folded by the trigger can end where
 * they started, so a pair with equal values is skipped.
 */
function describeUpdate(n: AppNotification, title: React.ReactNode) {
  const d = n.data;
  const statusChanged = !!d.status && d.status !== d.old_status;
  const progressChanged =
    typeof d.progress === "number" && d.progress !== d.old_progress;
  const report = d.latest_update && (
    <Quote text={stripFormatting(d.latest_update)} />
  );
  const fields = FIELD_ORDER.filter((f) => d.fields?.includes(f));

  if (statusChanged && d.status === "done") {
    return (
      <>
        đã hoàn thành {title}
        {report}
      </>
    );
  }

  const changes: string[] = [];
  if (progressChanged) {
    changes.push(
      typeof d.old_progress === "number"
        ? `Tiến độ ${d.old_progress}% → ${d.progress}%`
        : `Tiến độ ${d.progress}%`,
    );
  }
  if (statusChanged && d.status) {
    changes.push(`Trạng thái: ${statusLabelPlain(d.status)}`);
  }
  // Only other fields were edited: name them in the sentence itself.
  const onlyFields = changes.length === 0 && !report && fields.length > 0;
  if (fields.length > 0 && !onlyFields) {
    changes.push(`Sửa ${fields.map((f) => FIELD_LABEL[f]).join(", ")}`);
  }

  return (
    <>
      {onlyFields
        ? `đã sửa ${fields.map((f) => FIELD_LABEL[f]).join(", ")} của`
        : changes.length === 0 && report
          ? "đã cập nhật báo cáo"
          : "đã cập nhật"}{" "}
      {title}
      {changes.length > 0 && (
        <span className="mt-0.5 block text-foreground">
          {changes.join(" · ")}
        </span>
      )}
      {report}
    </>
  );
}

function describe(n: AppNotification, nameOf: (id: string) => string) {
  const title = (
    <b className="font-medium text-foreground">
      {n.data.title ?? "một công việc"}
    </b>
  );
  const due = n.data.due_date && <> · hạn {formatDate(n.data.due_date)}</>;
  /** Names of the listed people, without the person who did it. */
  const namesOf = (ids: string[]) => {
    const others = ids.filter((id) => id !== n.actor_id);
    return others.length === 0 ? null : (
      <span className="text-foreground">{others.map(nameOf).join(", ")}</span>
    );
  };
  switch (n.kind) {
    case "created": {
      const assignees = namesOf(n.data.assignee_ids ?? []);
      return (
        <>
          đã tạo công việc {title}
          {assignees && <> · giao cho {assignees}</>}
          {due}
        </>
      );
    }
    case "assigned": {
      const added = n.data.assignee_ids;
      // Rows written before 0033 have no list and only went to the assignee.
      if (!added || added.includes(n.user_id)) {
        return (
          <>
            đã giao cho bạn {title}
            {due}
          </>
        );
      }
      // Department colleagues and supervisors: say who got the task.
      const assignees = namesOf(added);
      return assignees ? (
        <>
          đã giao {title} cho {assignees}
          {due}
        </>
      ) : (
        <>
          đã nhận {title}
          {due}
        </>
      );
    }
    case "unassigned": {
      const removed = n.data.assignee_ids ?? [];
      if (removed.includes(n.user_id)) return <>đã bỏ bạn khỏi {title}</>;
      const people = namesOf(removed);
      return people ? (
        <>
          đã bỏ {people} khỏi {title}
        </>
      ) : (
        <>đã thôi phụ trách {title}</>
      );
    }
    case "deleted":
      return <>đã chuyển {title} vào thùng rác</>;
    case "restored":
      return <>đã khôi phục {title} từ thùng rác</>;
    case "category_deleted":
      return (
        <>
          đã xoá hạng mục{" "}
          <b className="font-medium text-foreground">{n.data.category ?? ""}</b>
          {!!n.data.task_count && (
            <span className="mt-0.5 block">
              {n.data.task_count} công việc chuyển về chưa phân loại
            </span>
          )}
        </>
      );
    case "comment":
      return (
        <>
          đã bình luận trong {title}
          {n.data.comment && <Quote text={stripFormatting(n.data.comment)} />}
        </>
      );
    case "mention":
      return (
        <>
          đã nhắc đến bạn trong {title}
          {n.data.comment && <Quote text={stripFormatting(n.data.comment)} />}
        </>
      );
    case "reply":
      return (
        <>
          đã trả lời bình luận của bạn trong {title}
          {n.data.comment && <Quote text={stripFormatting(n.data.comment)} />}
        </>
      );
    case "review_request":
      return (
        <>
          đã gửi duyệt {title} cho bạn
          {n.data.note && <Quote text={n.data.note} />}
        </>
      );
    case "review_approved":
      return <>đã duyệt {title}</>;
    case "review_returned":
      return (
        <>
          đã trả lại {title}
          {n.data.reason && <Quote text={n.data.reason} />}
        </>
      );
    case "due_date":
      return n.data.due_date ? (
        <>
          đã đặt hạn chót {title} là{" "}
          <b className="font-medium text-foreground">
            {formatDate(n.data.due_date)}
          </b>
        </>
      ) : (
        <>đã bỏ hạn chót của {title}</>
      );
    case "update":
      return describeUpdate(n, title);
  }
}

/** Turns web pushes on or off for this device (0037). */
function PushFooter({ onTurnOff }: { onTurnOff: () => void }) {
  const { state, busy, enable } = usePushNotifications();
  if (state === "loading" || state === "unsupported") return null;

  const hint =
    state === "needs-install"
      ? "Để nhận thông báo trên iPhone/iPad: bấm nút Chia sẻ → “Thêm vào Màn hình chính”, rồi mở app từ màn hình chính."
      : state === "blocked"
        ? "Trình duyệt đang chặn thông báo của trang này. Mở cài đặt trang (biểu tượng ổ khoá cạnh địa chỉ) để cho phép."
        : null;

  return (
    <div className="border-t px-3 py-2">
      {hint ? (
        <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
          <BellOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {hint}
        </p>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {state === "on"
              ? "Thiết bị này đang nhận thông báo."
              : "Nhận thông báo ngay cả khi đã đóng trang."}
          </p>
          <Button
            variant={state === "on" ? "ghost" : "default"}
            size="sm"
            className="h-7 shrink-0 px-2 text-xs"
            disabled={busy}
            // Keep the menu open: the permission prompt steals focus.
            onClick={(e) => {
              e.preventDefault();
              if (state === "on") onTurnOff();
              else void enable();
            }}
          >
            {state === "on" ? (
              <>
                <BellOff className="h-3.5 w-3.5" /> Tắt
              </>
            ) : (
              <>
                <BellRing className="h-3.5 w-3.5" /> Bật thông báo
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Notifications about one task (or one standalone notification), newest first. */
type NotificationGroup = {
  key: string;
  items: AppNotification[];
  unread: number;
};

/**
 * One row per task: a busy task gets many notifications (several people,
 * comments, edits more than 10 minutes apart), which would otherwise fill the
 * whole list. Groups are ordered by their newest notification.
 */
function groupByTask(list: AppNotification[]): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  for (const n of list) {
    const key = n.task_id && n.kind !== "category_deleted" ? n.task_id : n.id;
    let g = groups.get(key);
    if (!g) {
      g = { key, items: [], unread: 0 };
      groups.set(key, g);
    }
    g.items.push(n);
    if (!n.read_at) g.unread++;
  }
  return [...groups.values()];
}

/** Chuông thông báo: số chưa đọc, danh sách mới nhất, bấm vào mở công việc. */
export function NotificationBell({
  align = "end",
  className,
}: {
  align?: "start" | "end";
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const { data: notifications = [] } = useNotifications();
  const { data: profiles = [] } = useProfiles();
  const markRead = useMarkNotificationsRead();

  const profileOf = useMemo(() => {
    const m = new Map(profiles.map((p) => [p.id, p]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [profiles]);
  const nameOf = (id: string | null) => {
    const p = profileOf(id);
    return p?.full_name ?? p?.email ?? "Ai đó";
  };

  const groups = useMemo(() => groupByTask(notifications), [notifications]);
  // Badge: tasks with something new, not every single notification.
  const unread = groups.filter((g) => g.unread > 0).length;

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** Opens what the notification is about and marks the given ones read. */
  function openNotification(n: AppNotification, related: AppNotification[]) {
    const ids = related.filter((r) => !r.read_at).map((r) => r.id);
    if (ids.length) markRead.mutate(ids);
    setOpen(false);
    if (n.kind === "category_deleted") {
      // Its tasks are now the uncategorised ones of that department.
      if (n.data.department) {
        router.push(
          `/tasks?category=${encodeURIComponent(`none:${n.data.department}`)}`,
        );
      }
    } else if (n.task_id && n.kind !== "deleted") {
      // A trashed task is no longer in the lists, so there is nothing to open.
      router.push(`/tasks?task=${n.task_id}`);
    }
  }

  const when = (n: AppNotification) =>
    formatDistanceToNow(new Date(n.created_at), {
      addSuffix: true,
      locale: vi,
    });

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={
              unread ? `Thông báo, ${unread} công việc có tin mới` : "Thông báo"
            }
            className={cn(
              "relative flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
              className,
            )}
          >
            <Bell className="h-5 w-5" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={align}
          className="w-[min(22rem,calc(100vw-2rem))] p-0"
        >
          <div className="flex items-center justify-between border-b px-3 py-2">
            <p className="text-sm font-semibold">Thông báo</p>
            {unread > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={() => markRead.mutate(undefined)}
              >
                <CheckCheck className="h-3.5 w-3.5" /> Đánh dấu đã đọc
              </Button>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              Chưa có thông báo nào.
            </p>
          ) : (
            <ul className="max-h-[min(28rem,70vh)] overflow-y-auto">
              {groups.map((g) => {
                const [n, ...older] = g.items;
                const name = nameOf(n.actor_id);
                const actor = profileOf(n.actor_id);
                const Icon = KIND_ICON[n.kind];
                const isOpen = expanded.has(g.key);
                const olderUnread = older.filter((o) => !o.read_at).length;
                const others = [
                  ...new Set(
                    older
                      .map((o) => o.actor_id)
                      .filter((id) => id && id !== n.actor_id),
                  ),
                ].map(nameOf);
                return (
                  <li
                    key={g.key}
                    className={cn(
                      "border-b last:border-b-0",
                      g.unread > 0 && "bg-primary/5",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => openNotification(n, g.items)}
                      className="flex w-full gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent"
                    >
                      <span className="relative shrink-0">
                        <Avatar className="h-8 w-8">
                          {actor?.avatar_url && (
                            <AvatarImage src={actor.avatar_url} alt={name} />
                          )}
                          <AvatarFallback className="text-[11px]">
                            {initials(name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-background ring-1 ring-border">
                          <Icon className="h-2.5 w-2.5 text-muted-foreground" />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {name}
                        </span>{" "}
                        {describe(n, (id) => nameOf(id))}
                        <span className="mt-0.5 block text-[11px]">
                          {when(n)}
                          {n.data.department && <> · {n.data.department}</>}
                        </span>
                      </span>
                      {g.unread > 0 && (
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                      )}
                    </button>
                    {older.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggle(g.key)}
                        aria-expanded={isOpen}
                        className="flex w-full items-center gap-1 py-1.5 pl-14 pr-3 text-left text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-transform",
                            isOpen && "rotate-180",
                          )}
                        />
                        <span className="truncate">
                          {isOpen ? "Ẩn " : "+"}
                          {older.length} thông báo khác
                          {olderUnread > 0 && ` (${olderUnread} chưa đọc)`}
                          {!isOpen &&
                            others.length > 0 &&
                            ` · từ ${others.join(", ")}`}
                        </span>
                      </button>
                    )}
                    {isOpen && (
                      <ul className="pb-1">
                        {older.map((o) => (
                          <li key={o.id}>
                            <button
                              type="button"
                              onClick={() => openNotification(o, g.items)}
                              className="flex w-full gap-2 py-1.5 pl-14 pr-3 text-left text-[11px] leading-relaxed text-muted-foreground transition-colors hover:bg-accent"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="font-medium text-foreground">
                                  {nameOf(o.actor_id)}
                                </span>{" "}
                                {describe(o, (id) => nameOf(id))}
                                <span className="block">{when(o)}</span>
                              </span>
                              {!o.read_at && (
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <PushFooter
            onTurnOff={() => {
              setOpen(false);
              setConfirmingOff(true);
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, which unmounts its content when it closes. */}
      <ConfirmDialog
        open={confirmingOff}
        onOpenChange={setConfirmingOff}
        title="Tắt thông báo?"
        description="Thiết bị này sẽ không nhận thông báo khi bạn đóng trang. Bạn có thể bật lại trong chuông thông báo."
        confirmLabel="Tắt thông báo"
        cancelLabel="Giữ lại"
        destructive
        onConfirm={() => void turnOffPush()}
      />
    </>
  );
}
