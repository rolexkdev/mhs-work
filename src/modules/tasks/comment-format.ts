/**
 * Lightweight Markdown subset for task comments, stored as plain text so old
 * comments, edit history and notifications keep working:
 *   **bold**  *italic*  ~~strike~~  `code`  http(s) links
 *   "- item" bullet lists, "1. item" numbered lists (one item per line).
 */

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "bold" | "italic" | "strike"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string };

export type Block =
  | { type: "line"; children: InlineNode[] }
  | { type: "ul"; items: InlineNode[][] }
  | { type: "ol"; start: number; items: InlineNode[][] };

// Markers must hug non-space text, so "2 * 3 * 4" or "a ** b" stay plain.
const INLINE_RE =
  /\*\*(?=\S)([^\n]*?\S)\*\*|~~(?=\S)([^\n]*?\S)~~|\*(?=[^\s*])([^\n*]*?[^\s*])\*|`([^`\n]+)`|(https?:\/\/[^\s<>]*[^\s<>.,:;!?"')\]])/g;

const BULLET_RE = /^\s*[-*]\s+/;
const ORDERED_RE = /^\s*(\d+)[.)]\s+/;

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const index = m.index ?? 0;
    if (index > last) nodes.push({ type: "text", text: text.slice(last, index) });
    if (m[1] !== undefined) {
      nodes.push({ type: "bold", children: parseInline(m[1]) });
    } else if (m[2] !== undefined) {
      nodes.push({ type: "strike", children: parseInline(m[2]) });
    } else if (m[3] !== undefined) {
      nodes.push({ type: "italic", children: parseInline(m[3]) });
    } else if (m[4] !== undefined) {
      nodes.push({ type: "code", text: m[4] });
    } else {
      nodes.push({ type: "link", href: m[5] });
    }
    last = index + m[0].length;
  }
  if (last < text.length) nodes.push({ type: "text", text: text.slice(last) });
  return nodes;
}

/** Splits comment text into lines and list blocks. */
export function parseComment(content: string): Block[] {
  const blocks: Block[] = [];
  for (const line of content.split("\n")) {
    const bullet = line.match(BULLET_RE);
    const ordered = line.match(ORDERED_RE);
    const prev = blocks[blocks.length - 1];
    if (bullet) {
      const item = parseInline(line.slice(bullet[0].length));
      if (prev?.type === "ul") prev.items.push(item);
      else blocks.push({ type: "ul", items: [item] });
    } else if (ordered) {
      const item = parseInline(line.slice(ordered[0].length));
      if (prev?.type === "ol") prev.items.push(item);
      else blocks.push({ type: "ol", start: Number(ordered[1]), items: [item] });
    } else {
      blocks.push({ type: "line", children: parseInline(line) });
    }
  }
  return blocks;
}

/** Plain-text preview without inline markers (notifications, quotes). */
export function stripFormatting(content: string): string {
  return content.replace(
    INLINE_RE,
    (whole, bold, strike, italic, code, link) =>
      bold !== undefined
        ? stripFormatting(bold)
        : strike !== undefined
          ? stripFormatting(strike)
          : italic !== undefined
            ? stripFormatting(italic)
            : (code ?? link ?? whole),
  );
}

export type InlineFormat = "bold" | "italic" | "strike" | "code";
export type LineFormat = "bullet" | "ordered";
export type TextEdit = { text: string; start: number; end: number };

const MARKER: Record<InlineFormat, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

/**
 * Wraps the selection in the format's markers, or unwraps it when it is
 * already wrapped. Spaces at the selection's edges stay outside the markers.
 */
export function toggleInline(
  text: string,
  start: number,
  end: number,
  format: InlineFormat,
): TextEdit {
  const mk = MARKER[format];
  const before = text.slice(0, start);
  const after = text.slice(end);

  // Already wrapped: markers right outside the selection.
  // (A bold "**" must not count as an italic "*".)
  const wrapped =
    before.endsWith(mk) &&
    after.startsWith(mk) &&
    (format !== "italic" ||
      !(before.endsWith("**") && after.startsWith("**")) ||
      (before.endsWith("***") && after.startsWith("***")));
  if (wrapped && end > start) {
    return {
      text: before.slice(0, -mk.length) + text.slice(start, end) + after.slice(mk.length),
      start: start - mk.length,
      end: end - mk.length,
    };
  }

  const selected = text.slice(start, end);
  const lead = selected.length - selected.trimStart().length;
  const core = selected.trim();
  if (!core) {
    // Nothing selected: insert empty markers with the cursor between them.
    const next = before + mk + mk + after;
    return { text: next, start: start + mk.length, end: start + mk.length };
  }
  const trail = selected.length - lead - core.length;
  const next =
    before +
    selected.slice(0, lead) +
    mk +
    core +
    mk +
    selected.slice(selected.length - trail) +
    after;
  const innerStart = start + lead + mk.length;
  return { text: next, start: innerStart, end: innerStart + core.length };
}

/** Adds or removes a list prefix on every line the selection touches. */
export function toggleLines(
  text: string,
  start: number,
  end: number,
  format: LineFormat,
): TextEdit {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", end > start && text[end - 1] === "\n" ? end - 1 : end);
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const re = format === "bullet" ? BULLET_RE : ORDERED_RE;
  const allSet = lines.every((l) => re.test(l));

  const nextLines = lines.map((l, i) => {
    // Drop any list prefix first, so bullet <-> numbered switches cleanly.
    const bare = l.replace(BULLET_RE, "").replace(ORDERED_RE, "");
    if (allSet) return bare;
    return (format === "bullet" ? "- " : `${i + 1}. `) + bare;
  });
  const block = nextLines.join("\n");
  return {
    text: text.slice(0, lineStart) + block + text.slice(lineEnd),
    start: lineStart,
    end: lineStart + block.length,
  };
}

/**
 * On a newline inside a list item, continues the list ("- " or the next
 * number). On an empty item, removes its prefix instead. Returns null when
 * the cursor is not on a list line.
 */
export function continueList(text: string, cursor: number): TextEdit | null {
  const lineStart = text.lastIndexOf("\n", cursor - 1) + 1;
  const line = text.slice(lineStart, cursor);
  const bullet = line.match(BULLET_RE);
  const ordered = line.match(ORDERED_RE);
  const prefix = bullet?.[0] ?? ordered?.[0];
  if (!prefix) return null;

  if (line.length === prefix.length && text.slice(cursor).match(/^[^\n]*/)?.[0] === "") {
    // Empty item: end the list.
    return {
      text: text.slice(0, lineStart) + text.slice(cursor),
      start: lineStart,
      end: lineStart,
    };
  }
  const indent = prefix.match(/^\s*/)?.[0] ?? "";
  const nextPrefix = bullet
    ? `${indent}- `
    : `${indent}${Number(ordered![1]) + 1}. `;
  const insert = `\n${nextPrefix}`;
  return {
    text: text.slice(0, cursor) + insert + text.slice(cursor),
    start: cursor + insert.length,
    end: cursor + insert.length,
  };
}
