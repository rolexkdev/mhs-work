"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bold,
  Code,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { useProfiles } from "@/modules/auth/use-profiles";
import type { Profile } from "@/types/database";
import {
  continueList,
  toggleInline,
  toggleLines,
  type InlineFormat,
  type LineFormat,
  type TextEdit,
} from "@/modules/tasks/comment-format";
import {
  extractMentionedIds,
  filterMentionProfiles,
  findMentionTrigger,
  mentionDisplayName,
  type MentionEntry,
} from "./mention-utils";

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

export function MentionTextarea({
  value,
  onChange,
  initialMentions,
  placeholder,
  autoFocus,
  minRows = 1,
  submitOnEnter = false,
  onSubmit,
  className,
}: {
  value: string;
  onChange: (text: string, mentionedIds: string[]) => void;
  /** Pre-populated mentions (e.g. when editing or replying to a reply). */
  initialMentions?: MentionEntry[];
  placeholder?: string;
  autoFocus?: boolean;
  minRows?: number;
  submitOnEnter?: boolean;
  onSubmit?: () => void;
  className?: string;
}) {
  const { data: profiles = [] } = useProfiles();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const scrollActiveRef = useRef(false);
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null);
  const trackedRef = useRef<Map<string, MentionEntry>>(new Map());
  const [trigger, setTrigger] = useState<{ start: number; query: string } | null>(
    null,
  );
  const [activeIndex, setActiveIndex] = useState(0);

  // Seed tracked mentions when initialMentions changes (e.g. opening edit/reply).
  useEffect(() => {
    if (!initialMentions) return;
    const next = new Map<string, MentionEntry>();
    for (const m of initialMentions) next.set(m.id, m);
    trackedRef.current = next;
  }, [initialMentions]);

  // Clear tracked mentions when input is emptied after submit.
  useEffect(() => {
    if (value === "") {
      trackedRef.current.clear();
      setTrigger(null);
    }
  }, [value]);

  const candidates = useMemo(
    () => (trigger ? filterMentionProfiles(profiles, trigger.query) : []),
    [profiles, trigger],
  );

  const open = trigger !== null && candidates.length > 0;
  const clampedIndex = candidates.length
    ? Math.min(activeIndex, candidates.length - 1)
    : 0;

  // Keep the keyboard-highlighted option visible in long lists.
  useEffect(() => {
    if (!open || !scrollActiveRef.current) return;
    scrollActiveRef.current = false;
    const item = listRef.current?.children[clampedIndex] as
      | HTMLElement
      | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [open, clampedIndex]);

  // The popover is portaled outside the task detail sheet, so the sheet's
  // dialog scroll lock (a document-level listener) would cancel wheel and
  // touch scrolling on it. Stop those native events on the popover element
  // itself before they reach document (React's delegated onWheel runs on
  // document and cannot stop sibling document listeners).
  useEffect(() => {
    if (!contentEl) return;
    const stop = (e: Event) => e.stopPropagation();
    contentEl.addEventListener("wheel", stop, { passive: true });
    contentEl.addEventListener("touchmove", stop, { passive: true });
    return () => {
      contentEl.removeEventListener("wheel", stop);
      contentEl.removeEventListener("touchmove", stop);
    };
  }, [contentEl]);

  function emit(nextText: string) {
    const ids = extractMentionedIds(nextText, trackedRef.current.values());
    onChange(nextText, ids);
  }

  function handleTextChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const nextText = e.target.value;
    const cursor = e.target.selectionStart ?? nextText.length;
    const nextTrigger = findMentionTrigger(nextText, cursor);
    setTrigger(nextTrigger);
    setActiveIndex(0);
    emit(nextText);
  }

  function pickProfile(profile: Profile) {
    if (!trigger) return;
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? value.length;
    const name = mentionDisplayName(profile);
    const insertion = `@${name} `;
    const nextText =
      value.slice(0, trigger.start) + insertion + value.slice(cursor);
    const nextCursor = trigger.start + insertion.length;

    trackedRef.current.set(profile.id, { id: profile.id, name });
    setTrigger(null);
    setActiveIndex(0);
    emit(nextText);

    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  }

  /** Replaces the text and restores the selection after React re-renders. */
  function applyEdit(edit: TextEdit) {
    setTrigger(null);
    emit(edit.text);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  }

  function applyFormat(format: InlineFormat | LineFormat) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    applyEdit(
      format === "bullet" || format === "ordered"
        ? toggleLines(value, start, end, format)
        : toggleInline(value, start, end, format),
    );
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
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

    if (open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        scrollActiveRef.current = true;
        setActiveIndex((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        scrollActiveRef.current = true;
        setActiveIndex((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (
        (e.key === "Enter" || e.key === "Tab") &&
        !e.nativeEvent.isComposing
      ) {
        e.preventDefault();
        const picked = candidates[clampedIndex];
        if (picked) pickProfile(picked);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setTrigger(null);
        return;
      }
    }

    if (
      submitOnEnter &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing
    ) {
      e.preventDefault();
      onSubmit?.();
      return;
    }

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

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (!v) setTrigger(null);
      }}
    >
      <div
        className={cn(
          "rounded-md border border-input bg-background ring-offset-background focus-within:ring-1 focus-within:ring-ring",
          className,
        )}
      >
        <div className="flex items-center gap-0.5 border-b px-1 py-0.5">
          {FORMAT_BUTTONS.map(({ format, icon: Icon, label }) => (
            <button
              key={format}
              type="button"
              title={label}
              aria-label={label}
              // Keep focus and the selection in the textarea.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat(format)}
              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
        <PopoverAnchor asChild>
          <AutoGrowTextarea
            ref={textareaRef}
            value={value}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoFocus={autoFocus}
            minRows={minRows}
            className="flex w-full rounded-b-md border-0 bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
        </PopoverAnchor>
      </div>
      <PopoverContent
        ref={setContentEl}
        align="start"
        side="top"
        sideOffset={4}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="pointer-events-auto w-64 p-1"
      >
        <ul ref={listRef} className="max-h-52 overflow-y-auto" role="listbox">
          {candidates.map((p, idx) => {
            const name = mentionDisplayName(p);
            const active = idx === clampedIndex;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    // Keep focus in textarea and prevent blur before pick.
                    e.preventDefault();
                    pickProfile(p);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                    active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                  )}
                >
                  <Avatar className="h-5 w-5 shrink-0">
                    {p.avatar_url && <AvatarImage src={p.avatar_url} alt={name} />}
                    <AvatarFallback className="text-[9px]">
                      {initials(name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
