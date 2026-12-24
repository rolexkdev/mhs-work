"use client";

import { useEffect, useRef } from "react";

const SHADOW_STYLES = `
:host {
  all: initial;
  display: block;
}
* {
  box-sizing: border-box;
}
.preview-root {
  width: 900px;
  font-family: "Times New Roman", Times, serif;
  font-size: 16px;
  line-height: normal;
  color: #37050E;
  transform-origin: top left;
}
.preview-root.bilingual [data-i] {
  cursor: pointer;
  border-radius: 3px;
}
.preview-root.bilingual [data-i]:hover {
  outline: 1px dashed #C9B37E;
}
`;

export function EmailPreview({
  html,
  bilingual,
  onToggleParagraph,
}: {
  html: string;
  bilingual: boolean;
  onToggleParagraph: (index: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rootElRef = useRef<HTMLDivElement | null>(null);
  const bilingualRef = useRef(bilingual);
  bilingualRef.current = bilingual;
  const toggleRef = useRef(onToggleParagraph);
  toggleRef.current = onToggleParagraph;

  const updateScale = () => {
    const wrap = wrapRef.current;
    const rootEl = rootElRef.current;
    if (!wrap || !rootEl) return;
    const width = wrap.clientWidth;
    if (!width) return;
    const scale = Math.min(1, width / 900);
    rootEl.style.transform = `scale(${scale})`;
    const height = rootEl.scrollHeight;
    wrap.style.height = height ? `${Math.ceil(height * scale)}px` : "auto";
  };

  useEffect(() => {
    const host = hostRef.current;
    const wrap = wrapRef.current;
    if (!host || !wrap) return;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    let rootEl = shadow.querySelector(".preview-root") as HTMLDivElement | null;
    if (!rootEl) {
      const styleEl = document.createElement("style");
      styleEl.textContent = SHADOW_STYLES;
      rootEl = document.createElement("div");
      rootEl.className = "preview-root";
      shadow.replaceChildren(styleEl, rootEl);
    }
    rootElRef.current = rootEl;

    const handleClick = (e: Event) => {
      if (!bilingualRef.current) return;
      const target = e.target as Element | null;
      const block = target?.closest("[data-i]");
      if (!block) return;
      const idx = Number(block.getAttribute("data-i"));
      if (Number.isInteger(idx)) toggleRef.current(idx);
    };
    rootEl.addEventListener("click", handleClick);

    const observer = new ResizeObserver(() => updateScale());
    observer.observe(wrap);
    observer.observe(rootEl);

    return () => {
      observer.disconnect();
      rootEl?.removeEventListener("click", handleClick);
    };
  }, []);

  useEffect(() => {
    const rootEl = rootElRef.current;
    if (!rootEl) return;
    // html is built solely by the ported escaping/template code (emailHtml).
    rootEl.innerHTML = html;
    rootEl.classList.toggle("bilingual", bilingual);
    if (bilingual) {
      rootEl.querySelectorAll("[data-i]").forEach((el) => {
        el.setAttribute("title", "Bấm để đổi giữa tiếng Việt và bản dịch");
      });
    }
    updateScale();
  }, [html, bilingual]);

  return (
    <div ref={wrapRef} className="w-full overflow-hidden">
      <div ref={hostRef} className="w-full" />
    </div>
  );
}
