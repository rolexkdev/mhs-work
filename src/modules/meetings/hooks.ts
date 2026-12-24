"use client";

import { useMemo } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { friendlyError } from "@/lib/errors";
import { useTasks } from "@/modules/tasks/hooks";
import {
  countTasksByMeeting,
  type MeetingTaskCount,
} from "@/modules/meetings/meeting-links";
import type { Database, Meeting, TaskMeeting } from "@/types/database";

export type { MeetingTaskCount };

type MeetingInsert = Database["public"]["Tables"]["meetings"]["Insert"];
type MeetingUpdate = Database["public"]["Tables"]["meetings"]["Update"];

const LINK_PAGE_SIZE = 1000;

/**
 * Fetches every row of `task_meetings` in pages of 1000 using keyset
 * pagination on the primary key `(task_id, meeting_id)`, so a concurrent
 * insert or delete on an earlier page cannot shift and skip rows.
 */
async function fetchAllTaskMeetings(): Promise<TaskMeeting[]> {
  const supabase = createClient();
  const seen = new Set<string>();
  const all: TaskMeeting[] = [];
  let cursor: { task_id: string; meeting_id: string } | null = null;

  while (true) {
    let q = supabase
      .from("task_meetings")
      .select("*")
      .order("task_id", { ascending: true })
      .order("meeting_id", { ascending: true })
      .limit(LINK_PAGE_SIZE);

    if (cursor) {
      q = q.or(
        `task_id.gt.${cursor.task_id},and(task_id.eq.${cursor.task_id},meeting_id.gt.${cursor.meeting_id})`,
      );
    }

    const { data, error } = await q;
    if (error) throw error;
    const rows = data ?? [];
    for (const row of rows) {
      const key = `${row.task_id}:${row.meeting_id}`;
      if (!seen.has(key)) {
        seen.add(key);
        all.push(row);
      }
    }
    if (rows.length < LINK_PAGE_SIZE) break;
    const last = rows[rows.length - 1];
    cursor = { task_id: last.task_id, meeting_id: last.meeting_id };
  }

  return all;
}

export function useMeetings() {
  return useQuery({
    queryKey: queryKeys.meetings,
    queryFn: async (): Promise<Meeting[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("meetings")
        .select("*")
        .order("meeting_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useMeeting(id: string) {
  return useQuery({
    queryKey: queryKeys.meeting(id),
    queryFn: async (): Promise<Meeting | null> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("meetings")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });
}

/** All task-to-meeting links across the workspace (paginated). */
export function useTaskMeetings() {
  return useQuery({
    queryKey: queryKeys.taskMeetings,
    queryFn: fetchAllTaskMeetings,
  });
}

/** Completed / total active tasks per meeting, derived from task_meetings links. */
export function useMeetingTaskCounts() {
  const { data: tasks = [], isLoading: tasksLoading } = useTasks();
  const { data: links = [], isLoading: linksLoading } = useTaskMeetings();

  const data = useMemo(
    () => countTasksByMeeting(tasks, links),
    [tasks, links],
  );

  return { data, isLoading: tasksLoading || linksLoading };
}

export function useCreateMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string;
      description: string | null;
      meeting_date: string;
      created_by: string;
    }) => {
      const supabase = createClient();
      const payload: MeetingInsert = { ...input };
      const { data, error } = await supabase
        .from("meetings")
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings });
      toast.success("Đã tạo cuộc họp");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

export function useUpdateMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & MeetingUpdate) => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("meetings")
        .update(patch)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings });
      qc.invalidateQueries({ queryKey: queryKeys.meeting(m.id) });
      qc.invalidateQueries({ queryKey: queryKeys.taskMeetings });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Đã cập nhật cuộc họp");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

/**
 * Link existing tasks to a meeting in one atomic request.
 * Existing links are skipped so their recorded snapshots are untouched.
 */
export function useLinkTasksToMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      meetingId,
      taskIds,
    }: {
      meetingId: string;
      taskIds: string[];
    }) => {
      const uniqueIds = Array.from(new Set(taskIds));
      if (!uniqueIds.length) return 0;
      const supabase = createClient();
      const rows = uniqueIds.map((task_id) => ({
        task_id,
        meeting_id: meetingId,
      }));
      const { error } = await supabase
        .from("task_meetings")
        .upsert(rows, {
          onConflict: "task_id,meeting_id",
          ignoreDuplicates: true,
        });
      if (error) throw error;
      return uniqueIds.length;
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: queryKeys.taskMeetings });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-logs"] });
      if (n) toast.success(`Đã thêm ${n} công việc vào cuộc họp`);
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

/** Remove one task-to-meeting link (keeps the task in its other meetings). */
export function useUnlinkTaskFromMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      meetingId,
    }: {
      taskId: string;
      meetingId: string;
    }) => {
      const supabase = createClient();
      const { error } = await supabase
        .from("task_meetings")
        .delete()
        .eq("task_id", taskId)
        .eq("meeting_id", meetingId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.taskMeetings });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-logs"] });
      toast.success("Đã gỡ công việc khỏi cuộc họp");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

/**
 * Delete a meeting (admin only by RLS). Its links are deleted by cascade;
 * tasks remain in their other meetings and archived items are deleted with it.
 */
export function useDeleteMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = createClient();
      // RLS hides the row from non-admins and returns no error, so check the count.
      const { data, error } = await supabase
        .from("meetings")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Không có quyền xoá cuộc họp này");
    },
    onSuccess: (_, id) => {
      // Drop the deleted meeting instead of refetching it (the open detail
      // page would otherwise briefly show "not found").
      qc.removeQueries({ queryKey: queryKeys.meeting(id) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings, exact: true });
      qc.invalidateQueries({ queryKey: queryKeys.taskMeetings });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Đã xoá cuộc họp");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}
