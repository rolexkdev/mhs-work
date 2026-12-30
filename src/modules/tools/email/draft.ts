import {
  editorHtml,
  readBlocks,
  type EmailBlock,
  type EmailFields,
} from "./email-format";
import {
  isEmailLanguagePairId,
  isEmailTemplateId,
  type EmailLanguagePairId,
  type EmailTemplateId,
} from "./templates";

export const EMAIL_DRAFT_PREFIX = "mhs:email-draft:";

export interface EmailDraftPayload {
  templateId: EmailTemplateId;
  pairId: EmailLanguagePairId;
  manualPick: boolean;
  fields: EmailFields;
  indentAll: boolean;
  contentHtml: string;
  overrides: Record<number, boolean>;
}

export interface RestoredEmailDraft extends EmailDraftPayload {
  blocks: EmailBlock[];
}

export function emailDraftKey(userId: string): string {
  return `${EMAIL_DRAFT_PREFIX}${userId}`;
}

export function sanitizeDraftContent(rawHtml: string): {
  blocks: EmailBlock[];
  html: string;
} {
  if (!rawHtml) return { blocks: [], html: "" };
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const blocks = readBlocks(doc.body);
  return { blocks, html: editorHtml(blocks) };
}

function parseOverrides(raw: unknown): Record<number, boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<number, boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (/^\d+$/.test(key) && typeof value === "boolean") {
      result[Number(key)] = value;
    }
  }
  return result;
}

function parseFields(raw: unknown): EmailFields {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { title: "", reason: "", recipient: "" };
  }
  const obj = raw as Record<string, unknown>;
  return {
    title: typeof obj.title === "string" ? obj.title : "",
    reason: typeof obj.reason === "string" ? obj.reason : "",
    recipient: typeof obj.recipient === "string" ? obj.recipient : "",
  };
}

export function readEmailDraft(userId: string): RestoredEmailDraft | null {
  try {
    const raw = window.localStorage.getItem(emailDraftKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const data = parsed as Record<string, unknown>;
    const rawContent =
      typeof data.contentHtml === "string" ? data.contentHtml : "";
    const { blocks, html } = sanitizeDraftContent(rawContent);

    return {
      templateId: isEmailTemplateId(data.templateId)
        ? data.templateId
        : "mau-1",
      pairId: isEmailLanguagePairId(data.pairId) ? data.pairId : "vi",
      manualPick: data.manualPick === true,
      fields: parseFields(data.fields),
      indentAll: data.indentAll === true,
      contentHtml: html,
      overrides: parseOverrides(data.overrides),
      blocks,
    };
  } catch {
    return null;
  }
}

export function writeEmailDraft(
  userId: string,
  draft: EmailDraftPayload,
): boolean {
  try {
    window.localStorage.setItem(emailDraftKey(userId), JSON.stringify(draft));
    return true;
  } catch {
    // Storage may be unavailable or full; keep the composer working without a draft.
    return false;
  }
}

export function clearEmailDraft(userId: string): void {
  try {
    window.localStorage.removeItem(emailDraftKey(userId));
  } catch {
    // Ignore storage errors.
  }
}

export function clearAllEmailDrafts(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(EMAIL_DRAFT_PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
}
