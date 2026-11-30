"use client";

import { format } from "date-fns";
import { createClient } from "@/lib/supabase/client";
import { periodLabel, periodRange, type Period } from "@/lib/period";
import type { AccountRow } from "@/modules/admin/constants";

const PAGE = 1000;

const NAVY = "FF1F3A5F";
const ZEBRA = "FFF2F5FA";
const MUTED = "FF6B7280";
const BORDER = { style: "thin" as const, color: { argb: "FFC9D3E0" } };
const ALL_BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

type Stamp = { user: string | null; at: string };
type PageResult = PromiseLike<{
  data: Stamp[] | null;
  error: { message: string } | null;
}>;

/** Reads every row of a query page by page (PostgREST caps a response at 1000 rows). */
async function fetchAll(page: (from: number, to: number) => PageResult) {
  const rows: Stamp[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** One day an account used the app. */
type DayStat = {
  /** Local day key, yyyy-MM-dd. */
  day: string;
  /** Earliest moment seen that day. */
  first: Date;
  /** True when the account changed data that day (task, comment, document…). */
  wrote: boolean;
};

/**
 * Exports the per-account access statistics (sign-ins / page views from
 * user_activity, data changes from task_logs, comments, documents, meetings,
 * attachments) to an .xlsx file shaped like the "Thống kê truy cập hệ thống"
 * report, for the chosen month / quarter / year (or everything). Admin only:
 * user_activity RLS returns nothing to other roles.
 */
export async function exportAccessStats(
  accounts: AccountRow[],
  period: Period,
): Promise<void> {
  const supabase = createClient();
  const { start, end } = periodRange(period);
  const from = start?.toISOString() ?? "1970-01-01T00:00:00Z";
  // "All" has no end: nothing is recorded in the future, so a day ahead is enough.
  const to = (end ?? new Date(Date.now() + 864e5)).toISOString();

  // When tracking started (0021): data changes before it are not counted, so
  // days before tracking do not show up as "accessed".
  const { data: firstVisit, error: firstError } = await supabase
    .from("user_activity")
    .select("created_at")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (firstError) throw firstError;
  const trackingStart = firstVisit ? new Date(firstVisit.created_at) : null;

  const [visits, ...writes] = await Promise.all([
    fetchAll((a, b) =>
      supabase
        .from("user_activity")
        .select("user:user_id, at:created_at")
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("task_logs")
        .select("user:created_by, at:created_at")
        .not("created_by", "is", null)
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("task_comments")
        .select("user:user_id, at:created_at")
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("document_events")
        .select("user:created_by, at:created_at")
        .not("created_by", "is", null)
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("meetings")
        .select("user:created_by, at:created_at")
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("task_attachments")
        .select("user:uploaded_by, at:created_at")
        .gte("created_at", from)
        .lte("created_at", to)
        .order("id")
        .range(a, b),
    ),
  ]);

  // user -> day -> stat
  const stats = new Map<string, Map<string, DayStat>>();
  let periodStart: Date | null = null;
  let periodEnd: Date | null = null;

  const add = (s: Stamp, wrote: boolean) => {
    if (!s.user) return;
    const at = new Date(s.at);
    const day = format(at, "yyyy-MM-dd");
    let days = stats.get(s.user);
    if (!days) stats.set(s.user, (days = new Map()));
    const cur = days.get(day);
    if (!cur) days.set(day, { day, first: at, wrote });
    else {
      if (at < cur.first) cur.first = at;
      if (wrote) cur.wrote = true;
    }
  };

  // The recorded span is the first to last sign-in / page view in the period.
  for (const v of visits) {
    add(v, false);
    const at = new Date(v.at);
    if (!periodStart || at < periodStart) periodStart = at;
    if (!periodEnd || at > periodEnd) periodEnd = at;
  }
  for (const list of writes) {
    for (const w of list) {
      if (trackingStart && new Date(w.at) >= trackingStart) add(w, true);
    }
  }

  const rows = accounts
    .map((acc) => {
      const days = [...(stats.get(acc.id)?.values() ?? [])].sort((a, b) =>
        a.day.localeCompare(b.day),
      );
      const times = days.map((d) => format(d.first, "HH:mm")).sort();
      return {
        name: acc.fullName?.trim() || acc.email,
        days,
        viewOnly: days.filter((d) => !d.wrote).length,
        earliest: times[0] ?? null,
        latest: times[times.length - 1] ?? null,
      };
    })
    .sort(
      (a, b) =>
        a.days.length - b.days.length || a.name.localeCompare(b.name, "vi"),
    );

  const multiYear =
    !!periodStart &&
    !!periodEnd &&
    periodStart.getFullYear() !== periodEnd.getFullYear();
  const accessed = rows.filter((r) => r.days.length > 0).length;

  // ---- Workbook ----
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thống kê truy cập", {
    views: [{ state: "frozen", ySplit: 3 }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "3:3",
      margins: {
        left: 0.4,
        right: 0.4,
        top: 0.5,
        bottom: 0.5,
        header: 0.3,
        footer: 0.3,
      },
    },
    headerFooter: { oddFooter: "&RTrang &P" },
  });
  ws.columns = [
    { width: 6 },
    { width: 26 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 90 },
  ];
  const NCOLS = 7;

  // Title
  ws.mergeCells(1, 1, 1, NCOLS);
  const title = ws.getCell(1, 1);
  title.value = "THỐNG KÊ TRUY CẬP HỆ THỐNG THEO NHÂN VIÊN";
  title.font = { bold: true, size: 16, color: { argb: NAVY } };
  title.alignment = { vertical: "middle" };
  ws.getRow(1).height = 28;

  // Summary line
  ws.mergeCells(2, 1, 2, NCOLS);
  const span =
    periodStart && periodEnd
      ? `${format(periodStart, "dd/MM")} – ${format(periodEnd, "dd/MM/yyyy")}`
      : "chưa có dữ liệu";
  const kind = period.mode === "all" ? "" : `${periodLabel(period)}  |  `;
  const muted = { color: { argb: MUTED }, size: 10 };
  ws.getCell(2, 1).value = {
    richText: [
      {
        text: `${kind}Giai đoạn ghi nhận: ${span}  |  Tổng số: ${rows.length} tài khoản  |  Có truy cập: `,
        font: muted,
      },
      { text: String(accessed), font: { ...muted, bold: true } },
      { text: "  |  Chưa truy cập: ", font: muted },
      { text: String(rows.length - accessed), font: { ...muted, bold: true } },
    ],
  };
  ws.getRow(2).height = 20;

  // Header
  const header = ws.getRow(3);
  header.values = [
    "STT",
    "Nhân viên",
    "Số ngày truy cập",
    "Trong đó chỉ xem",
    "Giờ vào sớm nhất",
    "Giờ vào muộn nhất",
    "Chi tiết theo tháng: ngày (giờ vào)",
  ];
  header.height = 46;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    cell.border = ALL_BORDERS;
  });

  // Data rows
  rows.forEach((r, i) => {
    // Group days by month: "Tháng 8: 12 (16:01) · 13 (16:15)"
    const months = new Map<string, DayStat[]>();
    for (const d of r.days) {
      const key = d.day.slice(0, 7);
      if (!months.has(key)) months.set(key, []);
      months.get(key)!.push(d);
    }
    const detail =
      r.days.length === 0
        ? [{ text: "Chưa truy cập", font: { color: { argb: MUTED } } }]
        : [...months.entries()].flatMap(([key, list], idx) => {
            const [y, m] = key.split("-");
            const label = `Tháng ${Number(m)}${multiYear ? `/${y}` : ""}: `;
            const days = list
              .map((d) => `${d.day.slice(8)} (${format(d.first, "HH:mm")})`)
              .join("  ·  ");
            return [
              { text: (idx > 0 ? "\n" : "") + label, font: { bold: true } },
              { text: days, font: {} },
            ];
          });

    const row = ws.addRow([
      i + 1,
      r.name,
      r.days.length,
      r.viewOnly,
      r.earliest ?? "–",
      r.latest ?? "–",
      { richText: detail },
    ]);

    // Rough height: one line per month plus wrapped overflow.
    const lines = r.days.length === 0 ? 1 : Math.max(
      1,
      [...months.values()].reduce(
        (n, list) => n + Math.ceil((list.length * 15 + 12) / 95),
        0,
      ),
    );
    row.height = Math.max(22, lines * 15 + 6);

    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = ALL_BORDERS;
      cell.alignment = {
        vertical: "middle",
        horizontal: col === 2 || col === 7 ? "left" : "center",
        wrapText: col === 7,
      };
      if (i % 2 === 1)
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: ZEBRA },
        };
    });
    row.getCell(3).font = { bold: true, size: 13, color: { argb: NAVY } };
  });

  // Footnote
  const noteIdx = ws.rowCount + 2;
  ws.mergeCells(noteIdx, 1, noteIdx, NCOLS);
  const note = ws.getCell(noteIdx, 1);
  note.value =
    "“Trong đó chỉ xem”: số ngày nhân viên vào hệ thống chỉ để xem, không thao tác cập nhật dữ liệu. " +
    "Cách đọc cột chi tiết: số đứng trước là ngày trong tháng, trong ngoặc là giờ vào hệ thống của ngày đó. " +
    "Ví dụ “Tháng 8: 12 (15:59)” nghĩa là ngày 12/08 vào lúc 15:59.";
  note.font = { italic: true, size: 9, color: { argb: MUTED } };
  note.alignment = { wrapText: true, vertical: "top" };
  ws.getRow(noteIdx).height = 30;

  // ---- Download ----
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const suffix = !start
    ? `den-${format(new Date(), "yyyy-MM-dd")}`
    : period.mode === "month"
      ? format(start, "MM-yyyy")
      : period.mode === "quarter"
        ? format(start, "'Q'Q-yyyy")
        : format(start, "yyyy");
  a.download = `Thong-ke-truy-cap_${suffix}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
