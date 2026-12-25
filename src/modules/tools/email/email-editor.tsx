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
  ImagePlus,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Minus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { prepareContentImage } from "./content-image";
import {
  editorHtml,
  editorImageHtml,
  imageBox,
  isEmailImageSize,
  readBlocks,
  runsHtml,
  type EmailBlock,
  type EmailContentImage,
  type EmailImageSize,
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

const IMAGE_SIZES: readonly { size: EmailImageSize; label: string }[] = [
  { size: "s", label: "Nhỏ" },
  { size: "m", label: "Vừa" },
  { size: "l", label: "Lớn" },
];

function imageFiles(data: DataTransfer): File[] {
  return Array.from(data.files).filter((f) => f.type.startsWith("image/"));
}

function selectNode(node: Node) {
  const range = document.createRange();
  range.selectNode(node);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Where the next image goes: the last cursor position in the editor, kept while a file is picked.
  const caretRef = useRef<Range | null>(null);
  const draggingInsideRef = useRef(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [imageSize, setImageSize] = useState<EmailImageSize | null>(null);

  const [pressed, setPressed] = useState<Record<string, boolean>>({});

  const syncBlank = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const isBlank =
      !(el.textContent || "").trim() && !el.querySelector("li,img,[data-dash]");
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

  // The selected image is whatever the selection wraps, so clicks, Shift+arrows and undo all agree.
  const syncSelectedImage = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    let image: HTMLImageElement | null = null;
    if (range && editor.contains(range.commonAncestorContainer)) {
      caretRef.current = range.cloneRange();
      if (!range.collapsed && !range.toString().trim()) {
        const images = Array.from(editor.querySelectorAll("img")).filter((el) =>
          range.intersectsNode(el),
        );
        if (images.length === 1) image = images[0];
      }
    }
    // Undo can bring back an image that was selected when it was deleted, so clear every marker.
    editor.querySelectorAll("img[data-selected]").forEach((el) => {
      if (el !== image) el.removeAttribute("data-selected");
    });
    image?.setAttribute("data-selected", "");
    imageRef.current = image;
    const size = image?.dataset.size;
    setImageSize(image ? (isEmailImageSize(size) ? size : "m") : null);
  }, []);

  const syncToolbarState = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    syncSelectedImage();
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
  }, [selectedBlocks, syncSelectedImage]);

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
      isEmpty: () => {
        const el = editorRef.current;
        return !(el?.textContent || "").trim() && !el?.querySelector("img");
      },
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

  function insertImages(images: EmailContentImage[]) {
    const editor = editorRef.current;
    if (!editor || !images.length) return;
    editor.focus();
    const caret = caretRef.current;
    const selection = window.getSelection();
    if (caret && editor.contains(caret.commonAncestorContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(caret);
    } else {
      selection?.selectAllChildren(editor);
      selection?.collapseToEnd();
    }
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const html = element?.closest("li")
      ? images.map(editorImageHtml).join("")
      : editorHtml(
          images.map((image) => ({ image, align: "center", runs: [], text: "" })),
        ) + "<p><br></p>";
    document.execCommand("insertHTML", false, html);
    notifyChange();
    syncToolbarState();
  }

  async function addImageFiles(files: File[]) {
    const results = await Promise.allSettled(files.map(prepareContentImage));
    insertImages(
      results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) {
      toast.error(
        `Không đọc được ${failed} ảnh. Hãy dùng ảnh JPG hoặc PNG.`,
      );
    }
  }

  function resizeImage(size: EmailImageSize) {
    const image = imageRef.current;
    if (!image) return;
    const { width } = imageBox({
      width: Number(image.dataset.w),
      height: Number(image.dataset.h),
      size,
    });
    image.dataset.size = size;
    image.setAttribute("width", String(width));
    notifyChange();
    syncToolbarState();
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    if (draggingInsideRef.current) {
      // The browser moves the content itself; no dragend follows when it removes the dragged node.
      draggingInsideRef.current = false;
      return;
    }
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    const files = imageFiles(e.dataTransfer);
    if (!files.length) {
      toast.error("Chỉ chèn được tệp ảnh vào nội dung email.");
      return;
    }
    const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (range && editorRef.current?.contains(range.startContainer)) {
      caretRef.current = range;
    }
    void addImageFiles(files);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const files = imageFiles(e.clipboardData);
    let blocks: EmailBlock[];
    if (html) {
      const { body } = new DOMParser().parseFromString(html, "text/html");
      blocks = readBlocks(body);
      // An image copied from a web page comes as a file plus HTML that only links to it.
      if (!blocks.length && files.length) {
        void addImageFiles(files);
        return;
      }
      const kept = blocks.filter((b) => b.image).length;
      if (body.querySelectorAll("img").length > kept) {
        toast.warning(
          "Ảnh nằm trong nội dung vừa dán không đi kèm được. Hãy sao chép từng ảnh rồi dán, hoặc dùng nút Chèn ảnh.",
        );
      }
    } else if (files.length) {
      void addImageFiles(files);
      return;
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
      blocks.length === 1 &&
      !first.image &&
      !first.list &&
      !first.dash &&
      !first.indent;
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
        <button
          type="button"
          title="Chèn ảnh"
          aria-label="Chèn ảnh"
          onClick={() => fileInputRef.current?.click()}
          className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <ImagePlus className="h-3.5 w-3.5" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void addImageFiles(files);
          }}
        />
      </div>
      {imageSize && (
        <div
          role="toolbar"
          aria-label="Ảnh đang chọn"
          onMouseDown={(e) => e.preventDefault()}
          className="flex flex-wrap items-center gap-1 border-b bg-muted/40 px-2 py-1 text-xs"
        >
          <span className="mr-1 text-muted-foreground">Cỡ ảnh</span>
          {IMAGE_SIZES.map(({ size, label }) => (
            <button
              key={size}
              type="button"
              aria-pressed={imageSize === size}
              onClick={() => resizeImage(size)}
              className={cn(
                "h-7 rounded px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                imageSize === size && "bg-primary/15 text-primary",
              )}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => runCommand("delete")}
            className="ml-auto flex h-7 items-center gap-1 rounded px-2 text-destructive transition-colors hover:bg-destructive/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xoá ảnh
          </button>
        </div>
      )}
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
        onClick={(e) => {
          if (e.target instanceof HTMLImageElement) selectNode(e.target);
        }}
        onDragStart={() => {
          draggingInsideRef.current = true;
        }}
        onDragEnd={() => {
          draggingInsideRef.current = false;
        }}
        onDragOver={(e) => {
          if (!draggingInsideRef.current && e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
          }
        }}
        onDrop={handleDrop}
        className={styles.editor}
      />
    </div>
  );
});
