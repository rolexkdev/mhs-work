"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";

const INVALID_DATE = "Ngày không hợp lệ, đã giữ ngày cũ";

/** Rejects half-typed years such as 0002 or 0202. */
function isPlausibleDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

/**
 * Native date input that saves once, when the user is done: on blur or Enter.
 * A native date input fires `change` for every typed digit, so saving on
 * change stores (and notifies people about) each value in between.
 * Escape drops the draft; a dialog around it should stay open while
 * `isEditingDate(event.target)` is true.
 */
export function DateInput({
  value,
  onCommit,
  onClose,
  className,
  autoFocus,
  "aria-label": ariaLabel,
}: {
  /** `YYYY-MM-DD`, or "" when empty. */
  value: string;
  onCommit: (value: string | null) => void;
  /** For inline editors: called when editing ends, saved or not. */
  onClose?: () => void;
  className?: string;
  autoFocus?: boolean;
  "aria-label"?: string;
}) {
  // null = untouched, so a newer value from someone else is never overwritten.
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const latest = useRef({ value, onCommit });
  latest.current = { value, onCommit };

  function updateDraft(next: string | null) {
    draftRef.current = next;
    setDraft(next);
  }

  // Closing a dialog can unmount the input without a blur: save a complete
  // date once. An empty draft may be a half-typed date, so it is dropped.
  useEffect(() => {
    return () => {
      const pending = draftRef.current;
      draftRef.current = null;
      const { value: saved, onCommit: commit } = latest.current;
      if (pending && pending !== saved && isPlausibleDate(pending)) {
        commit(pending);
      }
    };
  }, []);

  function finish(input: HTMLInputElement) {
    const touched = draftRef.current !== null;
    const next = input.value;
    const invalid =
      input.validity.badInput || (touched && !!next && !isPlausibleDate(next));
    updateDraft(null);
    if (invalid) {
      // Also clears half-typed parts that React does not know about.
      input.value = value;
      toast.error(INVALID_DATE);
    } else if (touched && next !== value) {
      onCommit(next || null);
    }
    onClose?.();
  }

  return (
    <Input
      type="date"
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      value={draft ?? value}
      data-editing-date={draft !== null || !!onClose || undefined}
      onChange={(e) => updateDraft(e.target.value)}
      onBlur={(e) => finish(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(e.currentTarget);
        } else if (e.key === "Escape") {
          updateDraft(null);
          e.currentTarget.value = value;
          onClose?.();
        }
      }}
      className={className}
    />
  );
}

/** True when the event comes from a date input with unsaved changes. */
export function isEditingDate(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && target.dataset.editingDate !== undefined
  );
}
