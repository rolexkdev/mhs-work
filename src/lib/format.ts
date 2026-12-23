import { differenceInCalendarDays, format } from "date-fns";
import { vi } from "date-fns/locale";

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  return format(new Date(value), "dd/MM/yyyy", { locale: vi });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return format(new Date(value), "HH:mm · dd/MM/yyyy", { locale: vi });
}

/** Tem mốc thời gian ngắn cho lộ trình hồ sơ: "dd/MM HH:mm". */
export function formatShortDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return format(new Date(value), "dd/MM HH:mm", { locale: vi });
}

/**
 * Nhãn deadline thân thiện: "Hôm nay", "Quá hạn 3 ngày", ...
 * Việc đã hoàn thành thì không còn quá hạn/sắp đến hạn: chỉ hiện ngày hạn chót
 * (hoặc "Không hạn" nếu không đặt hạn).
 */
export function dueLabel(
  value: string | null | undefined,
  opts: { done?: boolean } = {},
): {
  text: string;
  tone: "overdue" | "today" | "soon" | "normal" | "none";
} {
  if (!value) return { text: "Không hạn", tone: "none" };
  if (opts.done) return { text: formatDate(value), tone: "normal" };
  // Calendar days, not 24-hour periods: the label must not depend on the time
  // of day it is viewed at.
  const days = differenceInCalendarDays(new Date(value), new Date());
  if (days === 0) return { text: "Hôm nay", tone: "today" };
  if (days === 1) return { text: "Ngày mai", tone: "soon" };
  if (days < 0) return { text: `Quá hạn ${-days} ngày`, tone: "overdue" };
  if (days <= 3) return { text: `Còn ${days} ngày`, tone: "soon" };
  return { text: formatDate(value), tone: "normal" };
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
