/**
 * Reads meeting minutes (.docx, .md, .txt) into Markdown for the meeting
 * content. It never creates tasks: staff add those to the meeting themselves.
 */
import { norm } from "@/lib/text";

export type ParsedMinutes = {
  /** Title from the Markdown frontmatter, or built from the meeting date. */
  title: string | null;
  date: Date | null;
  text: string;
};

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function makeDate(y: string, mo: string, d: string, h = "8", mi = "0"): Date | null {
  const date = new Date(+y, +mo - 1, +d, +h, +mi);
  // Reject overflow such as 31/02
  return date.getMonth() === +mo - 1 && date.getDate() === +d ? date : null;
}

/** "2026-10-21 08:00" | "2026-10-21" | "21/10/2026 14:30" | "21/10/2026" */
function parseLooseDate(s: string): Date | null {
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
  if (m) return makeDate(m[1], m[2], m[3], m[4], m[5]);
  m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2})[:h](\d{2}))?/.exec(s);
  if (m) return makeDate(m[3], m[2], m[1], m[4], m[5]);
  return null;
}

/** Only an explicit "Ngày họp: 21/10/2026" line; other dates may be deadlines. */
function findMeetingDate(text: string): Date | null {
  const m = /ngày\s*họp[\s:*]*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/i.exec(text);
  return m ? parseLooseDate(m[1]) : null;
}

function titleFromDate(date: Date | null): string | null {
  return date && `Giao ban ngày ${date.toLocaleDateString("vi-VN")}`;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

export function parseMarkdown(raw: string): ParsedMinutes {
  // AI tools often wrap the answer in a ```markdown block
  const src = raw
    .replace(/\r\n?/g, "\n")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^```[\w-]*\n([\s\S]*?)\n```$/, "$1")
    .trim();

  const meta: Record<string, string> = {};
  let body = src;
  const fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(src);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = /^\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line);
      if (m) meta[norm(m[1]).replace(/\s+/g, "_")] = m[2].replace(/^["']|["']$/g, "");
    }
    // No "key: value" line means it was a horizontal rule, not frontmatter
    if (Object.keys(meta).length) body = src.slice(fm[0].length).trim();
  }

  const chair = meta.chair || meta.chu_tri || meta.nguoi_chu_tri;
  const date =
    parseLooseDate(meta.date || meta.ngay || meta.ngay_hop || "") ?? findMeetingDate(body);
  return {
    title: meta.title || meta.tieu_de || meta.ten || titleFromDate(date),
    date,
    text: [chair && `**Người chủ trì:** ${chair}`, body].filter(Boolean).join("\n\n"),
  };
}

/** Pasted text that is a whole Markdown document (frontmatter or code block). */
export function looksLikeMinutesDocument(raw: string): boolean {
  return /^\s*(?:```(?:markdown|md)?[ \t]*\r?\n|---\r?\n[^\n:]+:)/i.test(raw);
}

// ---------------------------------------------------------------------------
// Word (.docx)
// ---------------------------------------------------------------------------

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

const kids = (el: Element | undefined, name: string) =>
  Array.from(el?.children ?? []).filter((c) => c.namespaceURI === W && c.localName === name);
const kid = (el: Element | undefined, name: string): Element | undefined => kids(el, name)[0];
const val = (el: Element | undefined) => el?.getAttributeNS(W, "val") ?? null;
const all = (doc: Document | null, name: string) =>
  Array.from(doc?.getElementsByTagNameNS(W, name) ?? []);

/** Style id → heading level. Ids are localized by Word, names are not. */
function readHeadingStyles(styles: Document | null): Map<string, number> {
  const levels = new Map<string, number>();
  for (const style of all(styles, "style")) {
    const id = style.getAttributeNS(W, "styleId");
    const name = val(kid(style, "name"))?.toLowerCase() ?? "";
    const m = /^heading (\d)$/.exec(name);
    if (id && m) levels.set(id, Math.min(+m[1] + 1, 6));
    else if (id && name === "title") levels.set(id, 1);
  }
  return levels;
}

/** "numId:level" → number format ("bullet", "decimal", "upperRoman"...). */
function readListFormats(numbering: Document | null): Map<string, string> {
  const abstract = new Map(
    all(numbering, "abstractNum").map((a) => [a.getAttributeNS(W, "abstractNumId"), a]),
  );
  const formats = new Map<string, string>();
  for (const num of all(numbering, "num")) {
    const def = abstract.get(val(kid(num, "abstractNumId")));
    for (const lvl of kids(def, "lvl")) {
      formats.set(
        `${num.getAttributeNS(W, "numId")}:${lvl.getAttributeNS(W, "ilvl")}`,
        val(kid(lvl, "numFmt")) ?? "bullet",
      );
    }
  }
  return formats;
}

function toRoman(n: number): string {
  const table: [number, string][] = [
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "";
  for (const [v, s] of table) for (; n >= v; n -= v) out += s;
  return out;
}

function paragraphText(p: Element, withBold: boolean): string {
  const runs: { text: string; bold: boolean }[] = [];
  const walk = (el: Element, bold: boolean) => {
    for (const c of Array.from(el.children)) {
      if (c.namespaceURI !== W) continue;
      if (c.localName === "r") {
        const b = kid(kid(c, "rPr"), "b");
        walk(c, !!b && !["0", "false", "off"].includes(val(b) ?? ""));
        continue;
      }
      const text =
        c.localName === "t" ? (c.textContent ?? "")
        : c.localName === "tab" ? " "
        : c.localName === "br" ? "\n"
        : null;
      if (text === null) {
        if (!["pPr", "rPr"].includes(c.localName)) walk(c, bold);
        continue;
      }
      const last = runs[runs.length - 1];
      // Whitespace joins the current run so bold text is not split
      if (last && (last.bold === bold || !text.trim())) last.text += text;
      else runs.push({ text, bold });
    }
  };
  walk(p, false);
  return runs
    .map((r) =>
      withBold && r.bold ? r.text.replace(/[^\n]*\S[^\n]*/g, (line) =>
        line.replace(/^(\s*)(.*?)(\s*)$/, "$1**$2**$3"),
      ) : r.text,
    )
    .join("")
    .trim();
}

function tableToMarkdown(tbl: Element): string {
  const rows = kids(tbl, "tr")
    .map((tr) =>
      kids(tr, "tc").flatMap((tc) => {
        const text = Array.from(tc.getElementsByTagNameNS(W, "p"))
          .map((p) => paragraphText(p, false))
          .filter(Boolean)
          .join(" ")
          .replace(/\s+/g, " ")
          .replace(/\|/g, "\\|");
        const span = Number(val(kid(kid(tc, "tcPr"), "gridSpan"))) || 1;
        return [text, ...Array<string>(span - 1).fill("")];
      }),
    )
    .filter((r) => r.some(Boolean));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const lines = rows.map(
    (r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`,
  );
  lines.splice(1, 0, `|${"---|".repeat(width)}`);
  return lines.join("\n");
}

/** Body children, with content controls (w:sdt) unwrapped. */
function bodyElements(el: Element): Element[] {
  return Array.from(el.children).flatMap((c) => {
    if (c.namespaceURI !== W || c.localName !== "sdt") return [c];
    const content = kid(c, "sdtContent");
    return content ? bodyElements(content) : [];
  });
}

export function docxToMarkdown(
  document: Document,
  styles: Document | null,
  numbering: Document | null,
): string {
  const body = all(document, "body")[0];
  if (!body) return "";
  const headings = readHeadingStyles(styles);
  const formats = readListFormats(numbering);
  const counters = new Map<string, number[]>();

  let out = "";
  let prevList = false;
  const push = (text: string, isList = false) => {
    if (!text) return;
    out += (out ? (isList && prevList ? "\n" : "\n\n") : "") + text;
    prevList = isList;
  };

  for (const el of bodyElements(body)) {
    if (el.localName === "tbl") {
      push(tableToMarkdown(el));
      continue;
    }
    if (el.localName !== "p") continue;

    const pPr = kid(el, "pPr");
    const level = headings.get(val(kid(pPr, "pStyle")) ?? "");
    const text = paragraphText(el, !level);
    if (!text) continue;

    const numPr = kid(pPr, "numPr");
    const numId = val(kid(numPr, "numId"));
    let marker = "";
    let roman = false;
    if (numId && numId !== "0") {
      const depth = Number(val(kid(numPr, "ilvl"))) || 0;
      const count = counters.get(numId) ?? [];
      count.length = Math.min(count.length, depth + 1);
      count[depth] = (count[depth] ?? 0) + 1;
      counters.set(numId, count);
      const format = formats.get(`${numId}:${depth}`);
      roman = format === "upperRoman";
      marker = roman ? `${toRoman(count[depth])}. `
        : format === "decimal" ? `${count[depth]}. `
        : "- ";
    }

    if (level || roman) {
      const plain = paragraphText(el, false).replace(/\s*\n\s*/g, " ");
      push(`${"#".repeat(level ?? 3)} ${marker === "- " ? "" : marker}${plain}`);
    } else if (marker) {
      push(marker + text.replace(/\s*\n\s*/g, " "), true);
    } else {
      push(text);
    }
  }
  return out;
}

async function parseDocx(file: File): Promise<ParsedMinutes> {
  const JSZip = (await import("jszip")).default;
  const invalid = "File không phải Word (.docx) hợp lệ";
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => {
    throw new Error(invalid);
  });
  const read = async (path: string) => {
    const xml = await zip.file(path)?.async("string");
    return xml ? new DOMParser().parseFromString(xml, "application/xml") : null;
  };
  const document = await read("word/document.xml");
  if (!document) throw new Error(invalid);
  const text = docxToMarkdown(
    document,
    await read("word/styles.xml"),
    await read("word/numbering.xml"),
  );
  const date = findMeetingDate(text);
  return { title: titleFromDate(date), date, text };
}

export async function parseMinutesFile(file: File): Promise<ParsedMinutes> {
  let parsed: ParsedMinutes;
  if (/\.(md|markdown|txt)$/i.test(file.name)) parsed = parseMarkdown(await file.text());
  else if (/\.docx$/i.test(file.name)) parsed = await parseDocx(file);
  else throw new Error("Chỉ hỗ trợ file .docx, .md hoặc .txt (file .doc cũ hãy lưu lại thành .docx)");
  if (!parsed.text) throw new Error("File không có nội dung chữ nào");
  return parsed;
}
