"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { friendlyError } from "@/lib/errors";
import { useCurrentUserId } from "@/modules/auth/use-current-user";
import type { TaskReviewRequest } from "@/types/database";

/** The active pending review request of one task, if any. */
export function useTaskPendingReview(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskReview(taskId ?? ""),
    queryFn: async (): Promise<TaskReviewRequest | null> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_review_requests")
        .select("*")
        .eq("task_id", taskId!)
        .eq("status", "pending")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!taskId,
  });
}

/** Pending review requests waiting on the signed-in user (newest first). */
export function useMyPendingReviews() {
  const userId = useCurrentUserId();
  return useQuery({
    queryKey: queryKeys.myPendingReviews,
    queryFn: async (): Promise<TaskReviewRequest[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_review_requests")
        .select("*")
        .eq("reviewer_id", userId!)
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!userId,
  });
}

export function useSendReviewRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      reviewerId,
      note,
    }: {
      taskId: string;
      reviewerId: string;
      note?: string | null;
    }) => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("review_request_send", {
        p_task_id: taskId,
        p_reviewer_id: reviewerId,
        p_note: note?.trim() || null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.taskReview(vars.taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.myPendingReviews });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-logs"] });
      toast.success("Đã gửi yêu cầu duyệt");
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

export function useApproveReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      requestId,
    }: {
      requestId: string;
      taskId: string;
    }) => {
      const supabase = createClient();
      const { error } = await supabase.rpc("review_approve", {
        p_request_id: requestId,
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.taskReview(vars.taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.myPendingReviews });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-logs"] });
      toast.success("Đã duyệt công việc");
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

export function useReturnReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      requestId,
      reason,
    }: {
      requestId: string;
      taskId: string;
      reason: string;
    }) => {
      const supabase = createClient();
      const { error } = await supabase.rpc("review_return", {
        p_request_id: requestId,
        p_reason: reason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.taskReview(vars.taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.myPendingReviews });
      qc.invalidateQueries({ queryKey: queryKeys.taskComments(vars.taskId) });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-logs"] });
      toast.success("Đã trả lại công việc");
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}
