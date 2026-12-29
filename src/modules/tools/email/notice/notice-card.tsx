"use client";

import { useEffect, useRef } from "react";
import {
  cleanInlineHtml,
  fitLines,
  NOTICE_CSS,
  NOTICE_WIDTH,
  noticeCardHtml,
} from "./notice-html";
import type { NoticeContent, NoticeId, NoticeTheme, NoticeTranslationCode } from "./templates";

const EDITOR_CSS = `
:host{all:initial;display:block}
.root{width:${NOTICE_WIDTH}px;transform-origin:top left}
.leaf{min-width:40px;border-radius:4px;cursor:text;outline:1px dashed transparent;outline-offset:2px}
.leaf:hover{outline-color:rgba(255,227,170,.75)}
.leaf:focus{outline:2px solid #ffe3aa}
th .leaf:hover{outline-color:rgba(0,0,0,.45)}
th .leaf:focus{outline-color:rgba(0,0,0,.6)}
.leaf:empty::before{content:"…";opacity:.6}
`;

/** Types multi-line text at the cursor without the formatting of its source. */
function insertPlainText(text: string) {
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .forEach((line, i) => {
      if (i) document.execCommand("insertLineBreak");
      if (line) document.execCommand("insertText", false, line);
    });
}

export function NoticeCard({
  id,
  content,
  theme,
  translations,
  header,
  logo,
  revision,
  onEdit,
}: {
  id: NoticeId;
  content: NoticeContent;
  theme: NoticeTheme;
  translations: readonly NoticeTranslationCode[];
  header: string;
  logo: string;
  /** Changes when the content was replaced from outside; typing must not redraw the card. */
  revision: number;
  onEdit: (path: string, html: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;

  useEffect(() => {
    const host = hostRef.current;
    const wrap = wrapRef.current;
    if (!host || !wrap) return;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = NOTICE_CSS + EDITOR_CSS;
    const root = document.createElement("div");
    root.className = "root";
    shadow.replaceChildren(style, root);
    rootRef.current = root;

    const updateScale = () => {
      const width = wrap.clientWidth;
      if (!width) return;
      const scale = Math.min(1, width / NOTICE_WIDTH);
      root.style.transform = `scale(${scale})`;
      wrap.style.height = `${Math.ceil(root.offsetHeight * scale)}px`;
      fitLines(root);
    };

    const handleInput = (e: Event) => {
      const leaf = (e.target as Element | null)?.closest<HTMLElement>("[data-path]");
      if (!leaf) return;
      const html = cleanInlineHtml(leaf);
      // Browsers leave a <br> behind in an emptied field, which hides the "…" marker.
      if (!html && leaf.childNodes.length) leaf.replaceChildren();
      onEditRef.current(leaf.dataset.path!, html);
      fitLines(root);
    };
    const handleBeforeInput = (e: InputEvent) => {
      if (e.inputType === "insertParagraph") {
        e.preventDefault();
        document.execCommand("insertLineBreak");
      } else if (e.inputType.startsWith("format") && e.inputType !== "formatBold") {
        e.preventDefault();
      }
    };
    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      insertPlainText(e.clipboardData?.getData("text/plain") ?? "");
    };
    const handleDrop = (e: DragEvent) => e.preventDefault();

    root.addEventListener("input", handleInput);
    root.addEventListener("beforeinput", handleBeforeInput);
    root.addEventListener("paste", handlePaste);
    root.addEventListener("drop", handleDrop);

    const observer = new ResizeObserver(updateScale);
    observer.observe(wrap);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // Every text in the content comes from the templates or from cleanInlineHtml.
    root.innerHTML = noticeCardHtml({
      id,
      content: contentRef.current,
      theme,
      translations,
      header,
      logo,
      editable: true,
    });
    fitLines(root);
  }, [id, theme, translations, header, logo, revision]);

  return (
    <div ref={wrapRef} className="w-full overflow-hidden">
      <div ref={hostRef} />
    </div>
  );
}
