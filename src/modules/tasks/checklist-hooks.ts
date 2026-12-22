"use client";

import {
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import type { TaskChecklist } from "@/types/database";

export type ChecklistPatch = {
  id: string;
  is_done?: boolean;
  content?: string;
  /** Calendar date `YYYY-MM-DD` (or `null` to clear). */
  due_date?: string | null;
};

function normalizePatch(
  patch: Omit<ChecklistPatch, "id">,
): Omit<ChecklistPatch, "id"> {
  if (!("due_date" in patch)) return patch;
  return {
    ...patch,
    due_date: patch.due_date ? patch.due_date.slice(0, 10) : null,
  };
}

export function useChecklists(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskChecklists(taskId ?? ""),
    queryFn: async (): Promise<TaskChecklist[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_checklists")
        .select("*")
        .eq("task_id", taskId!)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!taskId,
  });
}

export function useAddChecklist(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (content: string) => {
      const supabase = createClient();
      const { error } = await supabase
        .from("task_checklists")
        .insert({ task_id: taskId, content });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.taskChecklists(taskId) });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

export function useUpdateChecklist(taskId: string) {
  const qc = useQueryClient();
  const listKey = queryKeys.taskChecklists(taskId);
  return useMutation({
    mutationFn: async ({ id, ...patch }: ChecklistPatch) => {
      const supabase = createClient();
      const { error } = await supabase
        .from("task_checklists")
        .update(normalizePatch(patch))
        .eq("id", id);
      if (error) throw error;
    },
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: listKey });
      const prev = qc.getQueryData<TaskChecklist[]>(listKey);
      const next = normalizePatch(patch);
      qc.setQueryData<TaskChecklist[]>(listKey, (list) =>
        (list ?? []).map((c) => (c.id === id ? { ...c, ...next } : c)),
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(listKey, ctx.prev);
      toast.error(friendlyError(e));
    },
    onSettled: (_data, _err, vars) => {
      qc.invalidateQueries({ queryKey: listKey });
      if ("is_done" in vars) {
        qc.invalidateQueries({ queryKey: ["tasks"] });
      }
    },
  });
}

export function useDeleteChecklist(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = createClient();
      const { error } = await supabase
        .from("task_checklists")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.taskChecklists(taskId) });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}
