import {
  EMAIL_LANGUAGES,
  EMAIL_LANGUAGE_PAIRS,
  EMAIL_STYLES,
  getLanguagePair,
  templateHtml,
  type EmailImageId,
  type EmailLanguageCode,
  type EmailLanguagePairId,
  type EmailParagraphKind,
  type EmailTemplateId,
} from "./templates";

// Script detectors for translation languages; Latin-script languages fall back to "no Vietnamese diacritics".
const SCRIPTS: Partial<Record<string, RegExp>> = {
  zh: /[㐀-鿿豈-﫿]/,
  ja: /[぀-ヿ㐀-鿿]/,
  ko: /[ᄀ-ᇿ㄰-㆏가-힯]/,
};
const VIETNAMESE =
  /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const LETTER = /\p{L}/u;

const BLOCK = /^(P|DIV|LI|UL|OL|TABLE|TR|H[1-6]|BLOCKQUOTE)$/;
const MARKS = ["b", "i", "u", "s"] as const;
type MarkKey = (typeof MARKS)[number];
const TAGS: Record<MarkKey, string> = { b: "strong", i: "em", u: "u", s: "s" };

export const EMAIL_FIELD_PLACEHOLDERS = {
  title: "[TIÊU ĐỀ]",
  reason: "[Lý do / trích yếu]",
  recipient: "[Người nhận]",
} as const;

const CONTENT_PLACEHOLDER = '<p style="margin:0 0 14px 0;">[Nội dung]</p>';
const CID_RE = /cid:([\w-]+)@sikico/g;

export type EmailAlign = "left" | "center" | "right" | "justify";

export interface EmailRun {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
}

export interface EmailBlock {
  list?: "ul" | "ol";
  indent?: boolean;
  dash?: boolean;
  align?: EmailAlign;
  runs: EmailRun[];
  text: string;
}

export interface EmailParagraph extends EmailBlock {
  kind: EmailParagraphKind;
  lang: EmailLanguageCode;
  hang?: boolean;
  under?: boolean;
}

export interface EmailFields {
  title: string;
  reason: string;
  recipient: string;
}

interface WalkContext {
  list?: "ul" | "ol";
  indent?: boolean;
  dash?: boolean;
  align?: EmailAlign;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
}

function parseAlign(raw: string | null | undefined): EmailAlign | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (
    value === "left" ||
    value === "center" ||
    value === "right" ||
    value === "justify"
  ) {
    return value;
  }
  return undefined;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function classify(
  text: string,
  target: string,
): EmailParagraphKind | null {
  const script = SCRIPTS[target.split("-")[0]];
  if (script) {
    return script.test(text) ? "translation" : LETTER.test(text) ? "primary" : null;
  }
  if (VIETNAMESE.test(text)) return "primary";
  return LETTER.test(text) ? "translation" : null;
}

// Reads the editor, or HTML pasted from Word, into blocks: one per visual line.
export function readBlocks(root: Node): EmailBlock[] {
  const blocks: EmailBlock[] = [];
  let runs: EmailRun[] = [];
  let current: Pick<EmailBlock, "list" | "indent" | "dash" | "align"> = {};

  function flush() {
    const plain = runs.map((r) => r.text).join("");
    if (plain.trim()) {
      const block: EmailBlock = { ...current, runs, text: "" };
      let strip = plain.match(/^\s+/)?.[0].length || 0;
      const marker = plain.slice(strip).match(/^([-–+•·])\s+/);
      if (marker && !block.list) {
        if ("•·".includes(marker[1])) block.list = "ul";
        else block.dash = true;
        strip += marker[0].length;
      }
      for (const run of runs) {
        const cut = Math.min(strip, run.text.length);
        run.text = run.text.slice(cut);
        strip -= cut;
      }
      block.runs = runs.filter((r) => r.text);
      if (block.runs.length) {
        const last = block.runs[block.runs.length - 1];
        last.text = last.text.replace(/\s+$/, "");
        block.text = block.runs.map((r) => r.text).join("");
        blocks.push(block);
      }
    }
    runs = [];
  }

  function walk(node: Node, ctx: WalkContext) {
    if (node.nodeType === 3) {
      const value = (node.nodeValue ?? "").replace(/[ \t\r\n]+/g, " ");
      if (value) {
        if (!runs.length) {
          current = {
            list: ctx.list,
            indent: ctx.indent,
            dash: ctx.dash,
            align: ctx.align,
          };
        }
        runs.push({ text: value, b: ctx.b, i: ctx.i, u: ctx.u, s: ctx.s });
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (/^(SCRIPT|STYLE|META|TITLE|HEAD)$/.test(el.tagName)) return;
    const tag = el.tagName;
    if (tag === "BR") {
      flush();
      return;
    }
    const css = el.getAttribute("style") || "";
    // Word writes its own bullet or number as an ignored span; only its kind matters.
    if (/mso-list:\s*ignore/i.test(css)) return;
    const next: WalkContext = { ...ctx };
    if (tag === "B" || tag === "STRONG" || /font-weight:\s*(bold|[6-9]00)/i.test(css)) {
      next.b = true;
    }
    if (/font-weight:\s*(normal|400)/i.test(css)) next.b = false;
    if (tag === "I" || tag === "EM" || /font-style:\s*italic/i.test(css)) {
      next.i = true;
    }
    if (tag === "U" || /text-decoration[^;]*underline/i.test(css)) next.u = true;
    if (/^(S|STRIKE|DEL)$/.test(tag) || /text-decoration[^;]*line-through/i.test(css)) {
      next.s = true;
    }
    if (tag === "A") next.u = ctx.u;
    if (BLOCK.test(tag)) {
      flush();
      if (tag === "UL" || tag === "OL") {
        next.list = tag.toLowerCase() as "ul" | "ol";
      }
      if (/mso-list:/i.test(css)) {
        const sign = Array.from(el.querySelectorAll("[style]")).find((child) =>
          /mso-list:\s*ignore/i.test(child.getAttribute("style") || ""),
        );
        next.list =
          sign && /^\s*(\d+|[a-z])[.)]/i.test(sign.textContent || "")
            ? "ol"
            : "ul";
      }
      if (el.hasAttribute("data-indent") || /text-indent:\s*[1-9]/i.test(css)) {
        next.indent = true;
      }
      if (el.hasAttribute("data-dash")) next.dash = true;
      const rawAlign =
        (css.match(/text-align:\s*(center|right|justify|left)/i) || [])[1] ||
        el.getAttribute("align");
      const align = parseAlign(rawAlign);
      if (align) next.align = align;
    }
    el.childNodes.forEach((child) => walk(child, next));
    if (BLOCK.test(tag)) flush();
  }

  root.childNodes.forEach((child) => walk(child, {}));
  flush();
  return blocks;
}

export function runsHtml(runs: EmailRun[]): string {
  return runs
    .map((run) =>
      MARKS.reduce(
        (html, key) => (run[key] ? `<${TAGS[key]}>${html}</${TAGS[key]}>` : html),
        escapeHtml(run.text),
      ),
    )
    .join("");
}

// Clean HTML to put back into the editor after a paste or draft restore.
export function editorHtml(blocks: EmailBlock[]): string {
  let html = "";
  let open: "ul" | "ol" | null = null;
  for (const b of blocks) {
    if (open !== (b.list || null)) {
      if (open) html += `</${open}>`;
      open = b.list || null;
      if (open) html += `<${open}>`;
    }
    const attrs =
      (b.indent ? " data-indent" : "") +
      (b.dash ? " data-dash" : "") +
      (b.align ? ` style="text-align:${b.align}"` : "");
    const tag = open ? "li" : "p";
    html += `<${tag}${attrs}>${runsHtml(b.runs)}</${tag}>`;
  }
  return html + (open ? `</${open}>` : "");
}

export function buildParagraphs(
  blocks: EmailBlock[],
  pairId: EmailLanguagePairId,
  overrides: Record<number, boolean>,
): EmailParagraph[] {
  const pair = getLanguagePair(pairId);
  const target = pair.languages[1];
  if (!target) {
    return blocks.map((b) => ({
      ...b,
      kind: "primary",
      lang: pair.languages[0],
    }));
  }
  let previous: EmailParagraphKind = "translation";
  let above: EmailParagraph | null = null;
  return blocks.map((block, i) => {
    let kind: EmailParagraphKind =
      classify(block.text, target) ||
      (previous === "primary" ? "translation" : "primary");
    if (i in overrides) kind = overrides[i] ? "translation" : "primary";
    previous = kind;
    const item: EmailParagraph = {
      ...block,
      kind,
      lang: kind === "primary" ? pair.languages[0] : target,
    };
    // A translation follows the layout of the paragraph above it.
    if (kind === "primary") {
      above = item;
    } else if (above && !item.list && !item.dash && !item.indent) {
      item.indent = above.indent;
      item.hang = above.dash;
      item.under = !!above.list;
    }
    return item;
  });
}

// Indents and dashes are real characters, because webmail editors may drop style attributes.
// Em and en spaces keep their width in justified text; non-breaking spaces get stretched.
export function prefix(p: EmailParagraph, indentAll: boolean): string {
  if (p.list || p.under) return "";
  const indented =
    p.indent ||
    (indentAll && !p.dash && !p.hang && p.align !== "center" && p.align !== "right");
  const lead = indented ? "\u2003\u2003" : "";
  if (p.dash) return lead + "\u2003–\u2002";
  if (p.hang) return lead + "\u2003\u2003\u2002";
  return lead;
}

export function renderHtml(
  items: EmailParagraph[],
  indentAll: boolean,
): string {
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const close = () => {
    if (list) {
      out.push(`</li></${list}>`);
      list = null;
    }
  };
  items.forEach((p, i) => {
    const lang = EMAIL_LANGUAGES[p.lang];
    const style =
      EMAIL_STYLES[p.kind] +
      (lang.style || "") +
      (p.align ? `text-align:${p.align};` : "");
    const nextItem = items[i + 1];
    const nextIsTranslation = nextItem && nextItem.kind === "translation";
    const margin =
      p.kind === "primary" && nextIsTranslation
        ? "0 0 2px 0"
        : p.dash && nextItem && nextItem.dash
          ? "0 0 4px 0"
          : "0 0 14px 0";
    // Webmail editors (Zimbra's TinyMCE) may strip style attributes on paste, so the color and face are
    // also carried by a <font> tag, which survives that filter.
    const color = (style.match(/color:\s*(#[0-9a-f]{3,6})/i) || [])[1] || "";
    const face = lang.font.replace(/['"]/g, "");
    const inner = `<font face="${face}" color="${color}"><span style="font-family:${lang.font};${style}">${prefix(p, indentAll)}${runsHtml(p.runs)}</span></font>`;
    const attrs = `data-i="${i}" lang="${lang.lang}"`;
    const align = p.align ? ` align="${p.align}"` : "";
    if (p.under && list) {
      out.push(`<br><span ${attrs}>${inner}</span>`);
    } else if (p.list) {
      if (list === p.list) {
        out.push("</li>");
      } else {
        close();
        list = p.list;
        out.push(`<${list} style="margin:0 0 14px 0;padding-left:28px;">`);
      }
      out.push(
        `<li ${attrs}${align} style="font-family:${lang.font};${style}margin:0 0 4px 0;">${inner}`,
      );
    } else {
      close();
      out.push(
        `<p ${attrs}${align} style="font-family:${lang.font};${style}margin:${margin};">${inner}</p>`,
      );
    }
  });
  close();
  return out.join("");
}

// The chosen template with images and fields filled in; unfilled fields keep their placeholder.
export function emailHtml(
  templateId: EmailTemplateId,
  pairId: EmailLanguagePairId,
  fields: EmailFields,
  items: EmailParagraph[],
  indentAll: boolean,
  images: Record<EmailImageId, string>,
): string {
  let html = templateHtml(templateId, pairId).replace(
    CID_RE,
    (match, id: string) =>
      id in images ? images[id as EmailImageId] : match,
  );
  for (const [id, placeholder] of Object.entries(EMAIL_FIELD_PLACEHOLDERS) as [
    keyof EmailFields,
    string,
  ][]) {
    const value = fields[id].trim();
    if (value) html = html.split(placeholder).join(escapeHtml(value));
  }
  return items.length
    ? html.split(CONTENT_PLACEHOLDER).join(renderHtml(items, indentAll))
    : html;
}

export function stripPreviewMarkers(html: string): string {
  return html.replace(/ data-i="\d+"/g, "");
}

export function plainText(items: EmailParagraph[], indentAll: boolean): string {
  return items
    .map((p) => (p.list ? "• " : prefix(p, indentAll)) + p.text)
    .join("\n");
}

// Pick the language pair whose second language best matches the text, so bilingual content pasted while
// "Tiếng Việt" is selected still gets its translation lines colored.
export function detectLanguagePair(
  blocks: EmailBlock[],
): EmailLanguagePairId | null {
  const lines = blocks.map((b) => b.text).filter((l) => LETTER.test(l));
  if (!lines.length) return null;
  let best: EmailLanguagePairId | null = null;
  let bestScore = 0;
  for (const pair of EMAIL_LANGUAGE_PAIRS) {
    const target = pair.languages[1];
    if (!target) continue;
    const hits = lines.filter((l) => classify(l, target) === "translation").length;
    const scripted = SCRIPTS[target.split("-")[0]];
    // Latin targets need a real share of lines, so a stray English word in Vietnamese text doesn't flip it.
    const score = scripted
      ? hits * 2
      : hits >= Math.max(1, lines.length / 3)
        ? hits
        : 0;
    if (score > bestScore) {
      best = pair.id;
      bestScore = score;
    }
  }
  if (best !== null) return best;
  const single = EMAIL_LANGUAGE_PAIRS.find((p) => p.languages.length === 1);
  return single ? single.id : null;
}

export function countMissingFields(fields: EmailFields): number {
  return (Object.keys(EMAIL_FIELD_PLACEHOLDERS) as (keyof EmailFields)[]).filter(
    (id) => !fields[id].trim(),
  ).length;
}
