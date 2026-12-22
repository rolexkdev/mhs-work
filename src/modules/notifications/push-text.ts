import type { AppNotification } from "@/types/database";

const TZ = "Asia/Ho_Chi_Minh";

function vnDate(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));
}

/**
 * Title and body of a pushed notification (0037). The wording follows
 * describe() in notification-bell.tsx; only the kinds 0037 pushes are listed.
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
    default:
      return { title: `${actor} đã cập nhật`, body: task };
  }
}
