"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { FormatTextarea } from "./format-textarea";
import { FormattedComment } from "./formatted-comment";

const AUTO_SAVE_DELAY_MS = 600;

/**
 * Formatted read view that turns into a `FormatTextarea` on click or Enter.
 *
 * - Auto-saves while typing (debounced) and flushes immediately on blur,
 *   Escape, window switch, or unmount (closing the sheet / switching tasks).
 * - Compares drafts against the text captured when editing started (or last
 *   saved in this session), never against the live `value` prop, so an
 *   untouched editor never overwrites a newer value from someone else.
 * - If a save rejects, keeps or reopens the editor with the typed draft so
 *   nothing is lost (the caller's mutation handles the error toast).
 */
export function FormattedField({
  value,
  onSave,
  placeholder,
  ariaLabel,
  minRows = 2,
  recalcKey,
  className,
}: {
  value: string | null;
  onSave: (value: string | null) => Promise<unknown>;
  placeholder: string;
  ariaLabel: string;
  minRows?: number;
  recalcKey?: unknown;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  const mountedRef = useRef(true);
  const editingRef = useRef(false);
  const draftRef = useRef(draft);
  // Last value known to be saved (captured at edit start, updated on save).
  const baselineRef = useRef(value ?? "");
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // True when a mouse press started outside the editor so blur defers closing
  // until mouseup + click complete (prevents layout shift from swallowing clicks).
  const pointerDownOutsideRef = useRef(false);
  const removeCloseListenersRef = useRef<(() => void) | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  function cancelDebounce() {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  }

  function cancelPendingClose() {
    if (removeCloseListenersRef.current) {
      removeCloseListenersRef.current();
      removeCloseListenersRef.current = null;
    }
    if (closeTimerRef.current !== undefined) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = undefined;
    }
  }

  function scheduleDeferredClose() {
    cancelPendingClose();
    const finish = () => {
      cancelPendingClose();
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = undefined;
        if (editingRef.current) closeEditor();
      }, 0);
    };
    window.addEventListener("mouseup", finish, true);
    window.addEventListener("dragend", finish, true);
    window.addEventListener("pointercancel", finish, true);
    removeCloseListenersRef.current = () => {
      window.removeEventListener("mouseup", finish, true);
      window.removeEventListener("dragend", finish, true);
      window.removeEventListener("pointercancel", finish, true);
    };
  }

  function flushSave() {
    cancelDebounce();
    const next = draftRef.current;
    if (next === baselineRef.current) return;
    const prevBaseline = baselineRef.current;
    baselineRef.current = next;
    onSaveRef.current(next || null).catch(() => {
      // Restore baseline so the next leave/debounce retries saving.
      if (baselineRef.current === next) {
        baselineRef.current = prevBaseline;
      }
      cancelPendingClose();
      // If still mounted and the editor already closed, reopen with the draft.
      if (mountedRef.current && !editingRef.current) {
        draftRef.current = next;
        setDraft(next);
        editingRef.current = true;
        setEditing(true);
      }
    });
  }

  function scheduleSave() {
    cancelDebounce();
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      flushSave();
    }, AUTO_SAVE_DELAY_MS);
  }

  // Place the cursor at the end when entering edit mode so appending feels natural.
  useEffect(() => {
    if (!editing) return;
    const el = textareaRef.current;
    if (!el) return;
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [editing]);

  // Track whether an incoming blur is caused by a mouse press outside the editor.
  useEffect(() => {
    if (!editing) return;
    const onMouseDown = (e: MouseEvent) => {
      const inside =
        !!editorRef.current &&
        e.target instanceof Node &&
        editorRef.current.contains(e.target);
      pointerDownOutsideRef.current = !inside;
    };
    const clearPointerDown = () => {
      pointerDownOutsideRef.current = false;
    };
    document.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", clearPointerDown, true);
    window.addEventListener("pointercancel", clearPointerDown, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", clearPointerDown, true);
      window.removeEventListener("pointercancel", clearPointerDown, true);
      pointerDownOutsideRef.current = false;
    };
  }, [editing]);

  // Flush any pending draft once on unmount (closing sheet or switching tasks).
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelPendingClose();
      if (editingRef.current) {
        editingRef.current = false;
        flushSave();
      } else {
        cancelDebounce();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startEdit() {
    cancelPendingClose();
    pointerDownOutsideRef.current = false;
    const current = value ?? "";
    baselineRef.current = current;
    draftRef.current = current;
    setDraft(current);
    editingRef.current = true;
    setEditing(true);
  }

  function closeEditor(restoreFocus = false) {
    cancelPendingClose();
    pointerDownOutsideRef.current = false;
    editingRef.current = false;
    setEditing(false);
    if (restoreFocus) {
      requestAnimationFrame(() => viewRef.current?.focus());
    }
  }

  function handleWrapperBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (!editingRef.current) return;
    // Focus moved between the textarea and a toolbar button inside the editor.
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    // Browser window lost focus while focus stayed inside the editor: save now
    // but keep the editor open so the user returns to where they left off.
    if (e.currentTarget.contains(document.activeElement)) {
      flushSave();
      return;
    }
    flushSave();
    if (pointerDownOutsideRef.current) {
      pointerDownOutsideRef.current = false;
      scheduleDeferredClose();
      return;
    }
    closeEditor();
  }

  function handleEscape(e: React.KeyboardEvent) {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      flushSave();
      closeEditor(true);
    }
  }

  if (editing) {
    return (
      <div
        ref={editorRef}
        data-editing-formatted=""
        onFocus={cancelPendingClose}
        onKeyDown={handleEscape}
        className={className}
      >
        <FormatTextarea
          textareaRef={textareaRef}
          value={draft}
          onChange={(next) => {
            draftRef.current = next;
            setDraft(next);
            scheduleSave();
          }}
          onBlur={handleWrapperBlur}
          placeholder={placeholder}
          autoFocus
          minRows={minRows}
          recalcKey={recalcKey}
        />
      </div>
    );
  }

  return (
    <div
      ref={viewRef}
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      title="Bấm để sửa"
      onClick={(e) => {
        // Clicking a link opens the link instead of entering edit mode.
        if ((e.target as HTMLElement).closest("a")) return;
        // Dragging to select text for copy must not open the editor.
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        startEdit();
      }}
      onKeyDown={(e) => {
        // Only open when the wrapper itself has focus, so Enter on a link follows it.
        if (
          e.target === e.currentTarget &&
          e.key === "Enter" &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          startEdit();
        }
      }}
      className={cn(
        "w-full cursor-text rounded-md border bg-transparent p-3 text-sm outline-none transition-colors hover:border-ring/60 focus-visible:ring-1 focus-visible:ring-ring",
        minRows >= 3 ? "min-h-[84px]" : "min-h-[64px]",
        className,
      )}
    >
      {value ? (
        <FormattedComment content={value} />
      ) : (
        <span className="text-muted-foreground">{placeholder}</span>
      )}
    </div>
  );
}

/** True when the event comes from an open `FormattedField` editor. */
export function isEditingFormattedField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && !!target.closest("[data-editing-formatted]")
  );
}
