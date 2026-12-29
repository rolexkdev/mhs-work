import { EMAIL_DRAFT_PREFIX } from "../draft";
import { parseInlineHtml } from "./notice-html";
import {
  NOTICE_LANGUAGES,
  NOTICE_TEMPLATES,
  NOTICE_THEMES,
  type NoticeBlock,
  type NoticeCell,
  type NoticeContent,
  type NoticeId,
  type NoticeLanguagesId,
  type NoticeText,
  type NoticeTheme,
} from "./templates";

/** Only edited notices are stored; the others keep following their template. */
export type NoticeEdits = Partial<Record<NoticeId, NoticeContent>>;

export interface NoticeDraft {
  id: NoticeId;
  languagesId: NoticeLanguagesId;
  theme: NoticeTheme;
  edits: NoticeEdits;
}

const MAX_ROWS = 100;

// Shares the email draft prefix, so signing out removes it too.
function draftKey(userId: string): string {
  return `${EMAIL_DRAFT_PREFIX}notice:${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseText(raw: unknown): NoticeText | null {
  if (!isRecord(raw)) return null;
  const { vi, en, zh } = raw;
  if (typeof vi !== "string" || typeof en !== "string" || typeof zh !== "string") return null;
  return { vi: parseInlineHtml(vi), en: parseInlineHtml(en), zh: parseInlineHtml(zh) };
}

// Rows of one table mix shared and translated cells, so either kind is fine in any row.
function parseCell(raw: unknown): NoticeCell | null {
  return typeof raw === "string" ? parseInlineHtml(raw) : parseText(raw);
}

function parseAll<T>(items: (T | null)[]): T[] | null {
  return items.every((item) => item !== null) ? (items as T[]) : null;
}

function parseBlock(raw: unknown, model: NoticeBlock): NoticeBlock | null {
  if (!isRecord(raw)) return null;
  if (model.type === "paragraph") {
    const text = parseText(raw.text);
    return text && { type: "paragraph", text };
  }
  if (!Array.isArray(raw.rows) || !raw.rows.length || raw.rows.length > MAX_ROWS) return null;
  const columns = model.rows[0].length;
  const rows = parseAll(
    raw.rows.map((row: unknown) =>
      Array.isArray(row) && row.length === columns
        ? parseAll(row.map(parseCell))
        : null,
    ),
  );
  if (!rows) return null;
  if (!model.head) return { type: "table", kind: model.kind, rows };
  if (!Array.isArray(raw.head) || raw.head.length !== model.head.length) return null;
  const head = parseAll(raw.head.map(parseText));
  return head && { type: "table", kind: model.kind, head, rows };
}

/** Accepts a stored notice only if it still has the shape of its template. */
function parseContent(raw: unknown, model: NoticeContent): NoticeContent | null {
  if (!isRecord(raw) || !Array.isArray(raw.blocks)) return null;
  if (raw.blocks.length !== model.blocks.length) return null;
  const title = parseText(raw.title);
  const reason = parseText(raw.reason);
  const to = parseText(raw.to);
  const blocks = parseAll(
    raw.blocks.map((block: unknown, i) => parseBlock(block, model.blocks[i])),
  );
  return title && reason && to && blocks ? { title, reason, to, blocks } : null;
}

export function readNoticeDraft(userId: string): NoticeDraft | null {
  try {
    const stored = window.localStorage.getItem(draftKey(userId));
    if (!stored) return null;
    const raw: unknown = JSON.parse(stored);
    if (!isRecord(raw)) return null;
    const rawEdits = isRecord(raw.edits) ? raw.edits : {};
    const edits: NoticeEdits = {};
    for (const template of NOTICE_TEMPLATES) {
      const content = parseContent(rawEdits[template.id], template.content);
      if (content) edits[template.id] = content;
    }
    return {
      id: (NOTICE_TEMPLATES.find((tpl) => tpl.id === raw.id) ?? NOTICE_TEMPLATES[0]).id,
      languagesId: (NOTICE_LANGUAGES.find((l) => l.id === raw.languagesId) ?? NOTICE_LANGUAGES[0])
        .id,
      theme: (NOTICE_THEMES.find((theme) => theme.id === raw.theme) ?? NOTICE_THEMES[0]).id,
      edits,
    };
  } catch {
    // Unreadable draft or blocked storage: start from the templates.
    return null;
  }
}

export function writeNoticeDraft(userId: string, draft: NoticeDraft): boolean {
  try {
    window.localStorage.setItem(draftKey(userId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
