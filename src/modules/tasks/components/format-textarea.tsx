"use client";

import { useCallback, useRef } from "react";
import {
  Bold,
  Code,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import {
  continueList,
  toggleInline,
  toggleLines,
  type InlineFormat,
  type LineFormat,
  type TextEdit,
} from "@/modules/tasks/comment-format";

const FORMAT_BUTTONS: {
  format: InlineFormat | LineFormat;
  icon: React.ElementType;
  label: string;
}[] = [
  { format: "bold", icon: Bold, label: "In đậm (Ctrl+B)" },
  { format: "italic", icon: Italic, label: "In nghiêng (Ctrl+I)" },
  { format: "strike", icon: Strikethrough, label: "Gạch ngang" },
  { format: "code", icon: Code, label: "Mã" },
  { format: "bullet", icon: List, label: "Danh sách" },
  { format: "ordered", icon: ListOrdered, label: "Danh sách đánh số" },
];

export type FormatChangeMeta = {
  cursor: number;
  /** True when the change came from a toolbar button, shortcut or list continuation. */
  formatted: boolean;
};

/**
 * Shared plain-text editor with the comment formatting toolbar, Ctrl+B / Ctrl+I
 * shortcuts, list continuation and selection restore.
 *
 * Key handling order: Ctrl+B / Ctrl+I → caller `onKeyDown` → list continuation
 * (skipped if `onKeyDown` called `preventDefault()`).
 */
export function FormatTextarea({
  id,
  value,
  onChange,
  onKeyDown,
  onBlur,
  placeholder,
  autoFocus,
  minRows = 2,
  recalcKey,
  textareaRef,
  wrapTextarea,
  toolbarEnd,
  disabled,
  className,
}: {
  id?: string;
  value: string;
  onChange: (text: string, meta: FormatChangeMeta) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Fires on the outer wrapper so moving focus to toolbar buttons stays inside. */
  onBlur?: React.FocusEventHandler<HTMLDivElement>;
  placeholder?: string;
  autoFocus?: boolean;
  minRows?: number;
  recalcKey?: unknown;
  textareaRef?: React.Ref<HTMLTextAreaElement>;
  /** Lets callers wrap the underlying textarea (e.g. Radix PopoverAnchor). */
  wrapTextarea?: (node: React.ReactElement) => React.ReactNode;
  /** Extra buttons after the formatting ones. */
  toolbarEnd?: React.ReactNode;
  /** Blocks editing but keeps the focus, e.g. while the text is being sent. */
  disabled?: boolean;
  className?: string;
}) {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const setRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      innerRef.current = el;
      if (typeof textareaRef === "function") {
        textareaRef(el);
      } else if (textareaRef && "current" in textareaRef) {
        (textareaRef as React.MutableRefObject<HTMLTextAreaElement | null>).current =
          el;
      }
    },
    [textareaRef],
  );

  /** Replaces the text and restores the selection after React re-renders. */
  function applyEdit(edit: TextEdit) {
    onChange(edit.text, { cursor: edit.end, formatted: true });
    requestAnimationFrame(() => {
      const el = innerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  }

  function applyFormat(format: InlineFormat | LineFormat) {
    const el = innerRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    applyEdit(
      format === "bullet" || format === "ordered"
        ? toggleLines(value, start, end, format)
        : toggleInline(value, start, end, format),
    );
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (disabled) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (mod && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      applyFormat("bold");
      return;
    }
    if (mod && (e.key === "i" || e.key === "I")) {
      e.preventDefault();
      applyFormat("italic");
      return;
    }

    onKeyDown?.(e);
    if (e.defaultPrevented) return;

    // A newline inside a list item continues the list.
    if (
      e.key === "Enter" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.nativeEvent.isComposing
    ) {
      const el = e.currentTarget;
      if (el.selectionStart === el.selectionEnd) {
        const edit = continueList(value, el.selectionStart);
        if (edit) {
          e.preventDefault();
          applyEdit(edit);
        }
      }
    }
  }

  const textarea = (
    <AutoGrowTextarea
      ref={setRef}
      id={id}
      value={value}
      onChange={(e) =>
        onChange(e.target.value, {
          cursor: e.target.selectionStart ?? e.target.value.length,
          formatted: false,
        })
      }
      onKeyDown={handleKeyDown}
      readOnly={disabled}
      aria-disabled={disabled}
      placeholder={placeholder}
      autoFocus={autoFocus}
      minRows={minRows}
      recalcKey={recalcKey}
      className="flex w-full rounded-b-md border-0 bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
    />
  );

  return (
    <div
      onBlur={onBlur}
      className={cn(
        "rounded-md border border-input bg-background ring-offset-background focus-within:ring-1 focus-within:ring-ring",
        disabled && "opacity-60",
        className,
      )}
    >
      <div
        // Keep focus and the selection in the textarea even when clicking empty toolbar space.
        onMouseDown={(e) => e.preventDefault()}
        className="flex flex-wrap items-center gap-0.5 border-b px-1 py-0.5"
      >
        {FORMAT_BUTTONS.map(({ format, icon: Icon, label }) => (
          <button
            key={format}
            type="button"
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={() => applyFormat(format)}
            className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
        {toolbarEnd}
      </div>
      {wrapTextarea ? wrapTextarea(textarea) : textarea}
    </div>
  );
}
