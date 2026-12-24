"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Minus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  editorHtml,
  readBlocks,
  runsHtml,
  type EmailBlock,
} from "./email-format";
import styles from "./email-editor.module.css";

export interface EmailEditorHandle {
  getBlocks: () => EmailBlock[];
  getHtml: () => string;
  setHtml: (html: string) => void;
  isEmpty: () => boolean;
  focus: () => void;
}

type ToolbarItem =
  | { kind: "sep"; id: string }
  | {
      kind: "cmd";
      cmd: string;
      label: string;
      icon: LucideIcon;
      stateless?: boolean;
    }
  | {
      kind: "mark";
      mark: "dash" | "indent";
      label: string;
      icon: LucideIcon;
    };

const TOOLBAR_ITEMS: readonly ToolbarItem[] = [
  { kind: "cmd", cmd: "undo", label: "Hoàn tác (Ctrl+Z)", icon: Undo2, stateless: true },
  { kind: "cmd", cmd: "redo", label: "Làm lại (Ctrl+Y)", icon: Redo2, stateless: true },
  { kind: "sep", id: "sep-1" },
  { kind: "cmd", cmd: "bold", label: "In đậm (Ctrl+B)", icon: Bold },
  { kind: "cmd", cmd: "italic", label: "In nghiêng (Ctrl+I)", icon: Italic },
  { kind: "cmd", cmd: "underline", label: "Gạch dưới (Ctrl+U)", icon: Underline },
  { kind: "cmd", cmd: "strikeThrough", label: "Gạch ngang chữ", icon: Strikethrough },
  { kind: "sep", id: "sep-2" },
  { kind: "cmd", cmd: "justifyLeft", label: "Căn trái", icon: AlignLeft },
  { kind: "cmd", cmd: "justifyCenter", label: "Căn giữa", icon: AlignCenter },
  { kind: "cmd", cmd: "justifyRight", label: "Căn phải", icon: AlignRight },
  { kind: "cmd", cmd: "justifyFull", label: "Căn đều", icon: AlignJustify },
  { kind: "sep", id: "sep-3" },
  { kind: "cmd", cmd: "insertUnorderedList", label: "Danh sách chấm đầu dòng", icon: List },
  { kind: "cmd", cmd: "insertOrderedList", label: "Danh sách đánh số", icon: ListOrdered },
  { kind: "mark", mark: "dash", label: "Gạch đầu dòng", icon: Minus },
  { kind: "mark", mark: "indent", label: "Thụt đầu dòng", icon: IndentIncrease },
  { kind: "sep", id: "sep-4" },
  { kind: "cmd", cmd: "removeFormat", label: "Xoá định dạng", icon: RemoveFormatting, stateless: true },
];

export const EmailEditor = forwardRef<
  EmailEditorHandle,
  {
    labelledBy: string;
    placeholder: string;
    onChange: () => void;
    className?: string;
  }
>(function EmailEditor({ labelledBy, placeholder, onChange, className }, ref) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [pressed, setPressed] = useState<Record<string, boolean>>({});

  const syncBlank = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const isBlank =
      !(el.textContent || "").trim() && !el.querySelector("li,[data-dash]");
    el.dataset.blank = isBlank ? "true" : "false";
  }, []);

  const selectedBlocks = useCallback((): Element[] => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (
      !editor ||
      !selection ||
      !selection.rangeCount ||
      !editor.contains(selection.anchorNode)
    ) {
      return [];
    }
    const range = selection.getRangeAt(0);
    return Array.from(editor.querySelectorAll("p,div,li")).filter((el) =>
      range.intersectsNode(el),
    );
  }, []);

  const syncToolbarState = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const blocks = selectedBlocks();
    const sel = window.getSelection();
    const inEditor = Boolean(sel?.anchorNode && editor.contains(sel.anchorNode));
    const next: Record<string, boolean> = {};
    for (const item of TOOLBAR_ITEMS) {
      if (item.kind === "sep") continue;
      if (item.kind === "cmd") {
        if (item.stateless) continue;
        let active = false;
        if (inEditor) {
          try {
            active = document.queryCommandState(item.cmd);
          } catch {
            active = false;
          }
        }
        next[item.cmd] = active;
      } else {
        next[`mark:${item.mark}`] =
          blocks.length > 0 &&
          blocks.every((b) => b.hasAttribute(`data-${item.mark}`));
      }
    }
    setPressed((prev) => {
      const keys = Object.keys(next);
      if (
        keys.length === Object.keys(prev).length &&
        keys.every((k) => prev[k] === next[k])
      ) {
        return prev;
      }
      return next;
    });
  }, [selectedBlocks]);

  const notifyChange = useCallback(() => {
    syncBlank();
    onChangeRef.current();
  }, [syncBlank]);

  useImperativeHandle(
    ref,
    () => ({
      getBlocks: () => {
        const el = editorRef.current;
        return el ? readBlocks(el) : [];
      },
      getHtml: () => editorRef.current?.innerHTML ?? "",
      setHtml: (html: string) => {
        const el = editorRef.current;
        if (!el) return;
        el.innerHTML = html;
        syncBlank();
        syncToolbarState();
      },
      isEmpty: () => !(editorRef.current?.textContent || "").trim(),
      focus: () => editorRef.current?.focus(),
    }),
    [syncBlank, syncToolbarState],
  );

  // Update placeholder attribute imperatively so React never re-renders the contenteditable node.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.dataset.placeholder = placeholder;
  }, [placeholder]);

  useEffect(() => {
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // Ignored in environments where execCommand is unavailable.
    }
    syncBlank();
    document.addEventListener("selectionchange", syncToolbarState);
    return () => {
      document.removeEventListener("selectionchange", syncToolbarState);
    };
  }, [syncBlank, syncToolbarState]);

  function toggleMark(mark: "dash" | "indent") {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    if (!selectedBlocks().length) {
      document.execCommand("formatBlock", false, "p");
    }
    const blocks = selectedBlocks().filter((el) => el.tagName !== "LI");
    const on = !blocks.every((el) => el.hasAttribute(`data-${mark}`));
    blocks.forEach((el) => el.toggleAttribute(`data-${mark}`, on));
    notifyChange();
    syncToolbarState();
  }

  function runCommand(cmd: string) {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(cmd);
    notifyChange();
    syncToolbarState();
  }

  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    let blocks: EmailBlock[];
    if (html) {
      blocks = readBlocks(
        new DOMParser().parseFromString(html, "text/html").body,
      );
    } else {
      const holder = document.createElement("div");
      holder.style.whiteSpace = "pre";
      e.clipboardData
        .getData("text/plain")
        .split(/\r?\n/)
        .forEach((line) => {
          const p = document.createElement("p");
          p.textContent = line;
          holder.appendChild(p);
        });
      blocks = readBlocks(holder);
    }
    if (!blocks.length) return;
    const [first] = blocks;
    const inline =
      blocks.length === 1 && !first.list && !first.dash && !first.indent;
    document.execCommand(
      "insertHTML",
      false,
      inline ? runsHtml(first.runs) : editorHtml(blocks),
    );
    notifyChange();
    syncToolbarState();
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-md border border-input bg-background ring-offset-background focus-within:ring-1 focus-within:ring-ring",
        className,
      )}
    >
      <div
        role="toolbar"
        aria-label="Định dạng"
        onMouseDown={(e) => e.preventDefault()}
        className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 px-1 py-0.5"
      >
        {TOOLBAR_ITEMS.map((item) => {
          if (item.kind === "sep") {
            return (
              <span
                key={item.id}
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-border"
              />
            );
          }
          const Icon = item.icon;
          const key = item.kind === "cmd" ? item.cmd : `mark:${item.mark}`;
          const isStateless = item.kind === "cmd" && item.stateless;
          const active = isStateless ? undefined : Boolean(pressed[key]);
          return (
            <button
              key={key}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-pressed={active}
              onClick={() =>
                item.kind === "cmd"
                  ? runCommand(item.cmd)
                  : toggleMark(item.mark)
              }
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                active && "bg-primary/15 text-primary",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </div>
      {/* Uncontrolled contenteditable: React never reconciles its children so IME/Unikey cursors stay put. */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelledBy}
        spellCheck={false}
        onInput={notifyChange}
        onPaste={handlePaste}
        className={styles.editor}
      />
    </div>
  );
});
