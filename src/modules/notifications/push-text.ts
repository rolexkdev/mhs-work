import { statusLabelPlain } from "@/modules/tasks/constants";
import type { AppNotification, NotificationField } from "@/types/database";

const TZ = "Asia/Ho_Chi_Minh";

function vnDate(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));
}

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

/**
 * 'update' (0038): what was changed, not the new text. The push is sent on
 * the first auto-save of a round of edits, so a report or note may still be
 * half typed; the task shows the final values.
 */
function describeUpdate(d: AppNotification["data"]): string {
  const parts: string[] = [];
  if (d.status && d.status !== d.old_status) {
    parts.push(`trạng thái: ${statusLabelPlain(d.status)}`);
  }
  if (typeof d.progress === "number" && d.progress !== d.old_progress) {
    parts.push("tiến độ");
  }
  if (d.latest_update) parts.push("báo cáo");
  for (const f of d.fields ?? []) parts.push(FIELD_LABEL[f] ?? f);
  return parts.length ? `Cập nhật ${parts.join(", ")}` : "";
}

/**
 * Title and body of a pushed notification (0037, 0038). The wording follows
 * describe() in notification-bell.tsx; only the pushed kinds are listed.
 */
export function pushText(
  n: Pick<AppNotification, "kind" | "data">,
  actor: string,
): { title: string; body: string } {
  const { due_date, comment, note, reason } = n.data;
  const task = n.data.title ?? "một công việc";
  const quote = (text?: string) => (text ? `\n“${text}”` : "");

  switch (n.kind) {
    case "assigned":
      return {
        title: `${actor} đã giao việc cho bạn`,
        body: task + (due_date ? ` · hạn ${vnDate(due_date)}` : ""),
      };
    case "unassigned":
      return { title: `${actor} đã bỏ bạn khỏi công việc`, body: task };
    case "due_date":
      return due_date
        ? { title: `${actor} đã đặt hạn chót ${vnDate(due_date)}`, body: task }
        : { title: `${actor} đã bỏ hạn chót`, body: task };
    case "comment":
      return { title: `${actor} đã bình luận`, body: task + quote(comment) };
    case "mention":
      return { title: `${actor} đã nhắc đến bạn`, body: task + quote(comment) };
    case "reply":
      return {
        title: `${actor} đã trả lời bình luận của bạn`,
        body: task + quote(comment),
      };
    case "review_request":
      return { title: `${actor} đã gửi duyệt cho bạn`, body: task + quote(note) };
    case "review_approved":
      return { title: `${actor} đã duyệt công việc`, body: task };
    case "review_returned":
      return { title: `${actor} đã trả lại công việc`, body: task + quote(reason) };
    case "update": {
      if (n.data.status === "done" && n.data.old_status !== "done") {
        return { title: `${actor} đã hoàn thành công việc`, body: task };
      }
      const what = describeUpdate(n.data);
      return {
        title: `${actor} đã cập nhật công việc`,
        body: what ? `${task}\n${what}` : task,
      };
    }
    default:
      return { title: `${actor} đã cập nhật`, body: task };
  }
}
