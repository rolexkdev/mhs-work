"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ListChecks,
  Plus,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { dueLabel } from "@/lib/format";
import { Progress } from "@/components/ui/progress";
import { InlineDateCell } from "@/components/inline-edit-cells";
import { isSubtaskDueAfterParent } from "@/modules/tasks/dates";
import {
  useChecklists,
  useAddChecklist,
  useUpdateChecklist,
  useDeleteChecklist,
  type ChecklistPatch,
} from "@/modules/tasks/checklist-hooks";
import type { TaskChecklist, TaskStatus } from "@/types/database";

const DUE_TONE: Record<string, string> = {
  overdue: "text-red-600 font-medium",
  today: "text-amber-600 font-medium",
  soon: "text-amber-600",
  normal: "text-muted-foreground",
  none: "text-muted-foreground/70",
};

function ChecklistRow({
  item,
  parentClosed,
  parentDueDate,
  onUpdate,
  onDelete,
  onEditingChange,
}: {
  item: TaskChecklist;
  parentClosed: boolean;
  parentDueDate: string | null;
  onUpdate: (patch: ChecklistPatch) => void;
  onDelete: (id: string) => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.content);
  const inputRef = useRef<HTMLInputElement>(null);
  // Guards against double-save or save-after-cancel when unmount triggers onBlur.
  const settledRef = useRef(false);
  const editingRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Content when editing started; an untouched edit must not overwrite a newer value.
  const initialContentRef = useRef(item.content);
  const latestRef = useRef({
    id: item.id,
    onUpdate,
    onEditingChange,
  });
  latestRef.current = {
    id: item.id,
    onUpdate,
    onEditingChange,
  };

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  // If the sheet closes while editing without blurring first, flush once and
  // clear the parent editing flag.
  useEffect(() => {
    return () => {
      if (editingRef.current && !settledRef.current) {
        settledRef.current = true;
        editingRef.current = false;
        const { id, onUpdate: save, onEditingChange: notify } =
          latestRef.current;
        const trimmed = draftRef.current.trim();
        if (trimmed && trimmed !== initialContentRef.current) {
          save({ id, content: trimmed });
        }
        notify(false);
      }
    };
  }, []);

  function startEdit() {
    settledRef.current = false;
    editingRef.current = true;
    initialContentRef.current = item.content;
    draftRef.current = item.content;
    setDraft(item.content);
    setEditing(true);
    onEditingChange(true);
  }

  function commitEdit() {
    if (settledRef.current) return;
    settledRef.current = true;
    editingRef.current = false;
    const trimmed = draftRef.current.trim();
    if (trimmed && trimmed !== initialContentRef.current) {
      onUpdate({ id: item.id, content: trimmed });
    } else {
      setDraft(item.content);
    }
    setEditing(false);
    onEditingChange(false);
  }

  function cancelEdit() {
    settledRef.current = true;
    editingRef.current = false;
    setDraft(item.content);
    setEditing(false);
    onEditingChange(false);
  }

  const hideUrgency = item.is_done || parentClosed;
  const due = dueLabel(item.due_date, { done: hideUrgency });
  const afterParent =
    !hideUrgency && isSubtaskDueAfterParent(item.due_date, parentDueDate);

  return (
    <div className="group flex items-start gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50">
      <button
        type="button"
        onClick={() => onUpdate({ id: item.id, is_done: !item.is_done })}
        aria-label={
          item.is_done
            ? "Bỏ hoàn thành việc con"
            : "Đánh dấu hoàn thành việc con"
        }
        title={item.is_done ? "Bỏ hoàn thành" : "Đánh dấu xong"}
        className="mt-0.5 shrink-0"
      >
        {item.is_done ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
        ) : (
          <Circle className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelEdit();
              }
            }}
            aria-label="Sửa nội dung việc con"
            className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        ) : (
          <button
            type="button"
            onClick={startEdit}
            title="Bấm để sửa"
            className={cn(
              "block w-full break-words text-left text-sm leading-snug hover:underline",
              item.is_done && "text-muted-foreground line-through",
            )}
          >
            {item.content}
          </button>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <div className="max-w-[9.5rem]">
            <InlineDateCell
              value={item.due_date}
              label={due.text}
              className={cn("px-1 py-0 text-xs", DUE_TONE[due.tone])}
              onChange={(iso) =>
                onUpdate({
                  id: item.id,
                  due_date: iso ? iso.slice(0, 10) : null,
                })
              }
            />
          </div>
          {afterParent && (
            <span
              className="inline-flex items-center gap-1 text-xs font-medium text-amber-600"
              title="Hạn việc con muộn hơn hạn công việc chính"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              Muộn hơn việc chính
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onDelete(item.id)}
        aria-label="Xoá việc con"
        title="Xoá việc con"
        className="mt-0.5 shrink-0 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-red-600" />
      </button>
    </div>
  );
}

export function ChecklistSection({
  taskId,
  progress,
  parentStatus,
  parentDueDate,
  onEditingChange,
}: {
  taskId: string;
  progress: number;
  parentStatus: TaskStatus;
  parentDueDate: string | null;
  onEditingChange?: (editing: boolean) => void;
}) {
  const { data: items = [] } = useChecklists(taskId);
  const add = useAddChecklist(taskId);
  const update = useUpdateChecklist(taskId);
  const del = useDeleteChecklist(taskId);
  const [text, setText] = useState("");
  const editingCountRef = useRef(0);

  const doneCount = items.filter((i) => i.is_done).length;
  const parentClosed = parentStatus === "done" || parentStatus === "pending";

  const latestOnEditingChange = useRef(onEditingChange);
  latestOnEditingChange.current = onEditingChange;
  const handleRowEditingChange = useCallback((editing: boolean) => {
    editingCountRef.current = Math.max(
      0,
      editingCountRef.current + (editing ? 1 : -1),
    );
    latestOnEditingChange.current?.(editingCountRef.current > 0);
  }, []);

  return (
    <div className="space-y-2 pt-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <ListChecks className="h-4 w-4" /> Việc con
          {items.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {doneCount}/{items.length}
            </span>
          )}
        </h3>
        {items.length > 0 && (
          <span className="text-xs text-muted-foreground">{progress}%</span>
        )}
      </div>
      {items.length > 0 && <Progress value={progress} className="h-1.5" />}

      <div className="space-y-1">
        {items.map((item) => (
          <ChecklistRow
            key={item.id}
            item={item}
            parentClosed={parentClosed}
            parentDueDate={parentDueDate}
            onUpdate={(patch) => update.mutate(patch)}
            onDelete={(id) => del.mutate(id)}
            onEditingChange={handleRowEditingChange}
          />
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) {
            add.mutate(text.trim());
            setText("");
          }
        }}
        className="flex items-center gap-2"
      >
        <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.nativeEvent.isComposing) {
              e.preventDefault();
            }
          }}
          placeholder="Thêm việc con..."
          className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </form>
    </div>
  );
}
