"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import type { DocumentEventWithActor, DocumentWithSteps } from "@/types/database";

/**
 * Document list with its route and sender.
 * Steps are sorted by step_order on the client so the embedded order from
 * PostgREST does not matter.
 */
export function useDocuments() {
  return useQuery({
    queryKey: queryKeys.documents,
    queryFn: async (): Promise<DocumentWithSteps[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("documents")
        .select(
          "*, sender:profiles!documents_sender_id_fkey(id, full_name, email, avatar_url), steps:document_steps(*)",
        )
        .returns<DocumentWithSteps[]>()
        .order("created_at", { ascending: false });
      if (error) throw error;

      return (data ?? []).map((doc) => ({
        ...doc,
        steps: [...doc.steps].sort((a, b) => a.step_order - b.step_order),
      }));
    },
  });
}

/**
 * Lịch sử xử lý của một hồ sơ, cũ nhất trước, kèm tên người thao tác.
 * Chỉ đọc: mọi thay đổi do RPC ghi.
 */
export function useDocumentEvents(documentId: string | null) {
  return useQuery({
    queryKey: queryKeys.documentEvents(documentId ?? ""),
    queryFn: async (): Promise<DocumentEventWithActor[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("document_events")
        .select(
          "*, actor:profiles!document_events_created_by_fkey(id, full_name, email, avatar_url)",
        )
        .eq("document_id", documentId!)
        .returns<DocumentEventWithActor[]>()
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!documentId,
  });
}

/** Permission flags of the signed-in user, shared by the hooks below. */
function useCurrentPermissions() {
  return useQuery({
    queryKey: queryKeys.currentProfile,
    queryFn: async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        return {
          isAdmin: false,
          canManageDocuments: false,
          watchAllTasks: false,
        };
      }

      const { data: profile, error } = await supabase
        .from("profiles")
        .select("role, is_doc_manager, watch_all_tasks")
        .eq("id", user.id)
        .single();
      if (error) throw error;

      const isAdmin = profile.role === "admin";
      return {
        isAdmin,
        canManageDocuments: isAdmin || profile.is_doc_manager,
        watchAllTasks: profile.watch_all_tasks,
      };
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * True when the signed-in user has role 'admin'.
 * Invalidated together with the profiles list when an admin edits accounts.
 */
export function useIsAdmin(): boolean {
  return useCurrentPermissions().data?.isAdmin ?? false;
}

/**
 * True when the signed-in user has watch_all_tasks enabled (can follow all
 * departments and approve/return other people's review requests, 0036).
 */
export function useWatchAllTasks(): boolean {
  return useCurrentPermissions().data?.watchAllTasks ?? false;
}

/**
 * True for admins and users flagged is_doc_manager (mirrors
 * can_manage_documents(), 0032). Creator and sender rights per document come
 * from canUpdateDocument() in status.ts.
 */
export function useCanManageDocuments(): boolean {
  return useCurrentPermissions().data?.canManageDocuments ?? false;
}

export interface CreateDocumentInput {
  name: string;
  /** Omit to let the database default the sender to the creator. */
  sender_id?: string | null;
  note: string | null;
  /** Ordered route, required: the creator sets it (doc_set_route, 0023). */
  departments: string[];
}

/**
 * Tạo hồ sơ mới. Bản ghi documents do DB gán created_by/sender_id mặc định,
 * nhưng sender_id được gửi tường minh để người tạo chọn được người gửi khác.
 * Lộ trình (nếu có) ghi qua RPC doc_set_route sau khi insert.
 */
export function useCreateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      sender_id,
      note,
      departments,
    }: CreateDocumentInput): Promise<string> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("documents")
        .insert({ name, sender_id, note })
        .select("id")
        .single();
      if (error) throw error;

      const { error: routeError } = await supabase.rpc("doc_set_route", {
        p_document_id: data.id,
        p_departments: departments,
      });
      if (routeError) {
        // Do not leave a route-less draft behind when the RPC was rejected:
        // the user would retry and create a duplicate. Best effort only (the
        // creator may delete their own draft); the original error is shown.
        await supabase.from("documents").delete().eq("id", data.id);
        throw routeError;
      }

      return data.id;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      toast.success("Đã thêm hồ sơ");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

export interface SetDocumentRouteInput {
  documentId: string;
  /** Full ordered route: locked steps first, unchanged, then upcoming steps. */
  departments: string[];
}

/**
 * Sửa lộ trình qua RPC doc_set_route: các bước đã tới bị khoá, chỉ phần chưa
 * tới được thay thế. Lỗi cũng invalidate vì lộ trình có thể đã đổi ở máy khác.
 */
export function useSetDocumentRoute() {
  const qc = useQueryClient();

  const invalidate = (documentId: string) => {
    qc.invalidateQueries({ queryKey: queryKeys.documents });
    qc.invalidateQueries({ queryKey: queryKeys.documentEvents(documentId) });
  };

  return useMutation({
    mutationFn: async ({ documentId, departments }: SetDocumentRouteInput) => {
      const supabase = createClient();
      const { error } = await supabase.rpc("doc_set_route", {
        p_document_id: documentId,
        p_departments: departments,
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      invalidate(input.documentId);
      toast.success("Đã cập nhật lộ trình");
    },
    onError: (e: Error, input) => {
      invalidate(input.documentId);
      toast.error(friendlyError(e));
    },
  });
}

export interface UpdateDocumentInput {
  id: string;
  name: string;
  sender_id: string | null;
  note: string | null;
}

/**
 * Sửa tên / người gửi / ghi chú. Route changes go through doc_set_route in a
 * later step, so this only touches the documents row.
 * `.select().single()` surfaces the RLS rejection: PostgREST returns success
 * when an update matches zero rows.
 */
export function useUpdateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: UpdateDocumentInput) => {
      const supabase = createClient();
      const { error } = await supabase
        .from("documents")
        .update(patch)
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      toast.success("Đã cập nhật hồ sơ");
    },
    onError: (e: Error) => toast.error(friendlyError(e)),
  });
}

/** Xoá hồ sơ (cascade steps and events). Permission is enforced by RLS. */
export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = createClient();
      // RLS turns a forbidden delete into "0 rows deleted" without an error,
      // so read back the deleted ids and fail when nothing was removed.
      const { data, error } = await supabase
        .from("documents")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(
          "Không xoá được hồ sơ: hồ sơ đã được gửi đi hoặc bạn không có quyền xoá.",
        );
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      toast.success("Đã xoá hồ sơ");
    },
    onError: (e: Error) => {
      // The list may be stale (e.g. the document was sent meanwhile).
      qc.invalidateQueries({ queryKey: queryKeys.documents });
      toast.error(friendlyError(e));
    },
  });
}

/** Progress actions exposed by the RPCs in 0018 and 0019. */
export type DocumentActionKey =
  | "send"
  | "forward"
  | "return"
  | "resend"
  | "finish_early"
  | "receive_back"
  | "hand_over"
  | "sender_confirm"
  | "report_missing"
  | "complete";

/** Hand-back actions (0019): no step id, the RPC checks the state itself. */
export type DocumentHandbackActionKey =
  | "receive_back"
  | "hand_over"
  | "sender_confirm"
  | "complete";

const HANDBACK_RPC = {
  receive_back: "doc_receive_back",
  hand_over: "doc_hand_over",
  sender_confirm: "doc_sender_confirm",
  complete: "doc_complete",
} as const satisfies Record<DocumentHandbackActionKey, string>;

export type DocumentActionInput =
  | { action: "send"; documentId: string; note: string | null }
  | {
      action: "forward";
      documentId: string;
      stepId: string;
      handlerName: string | null;
      note: string | null;
    }
  | {
      action: "return";
      documentId: string;
      stepId: string;
      reason: string;
    }
  | {
      action: "resend";
      documentId: string;
      stepId: string;
      note: string | null;
    }
  | {
      action: "finish_early";
      documentId: string;
      stepId: string;
      handlerName: string | null;
      note: string | null;
    }
  | {
      action: DocumentHandbackActionKey;
      documentId: string;
      note: string | null;
    }
  | { action: "report_missing"; documentId: string; reason: string };

const DOCUMENT_ACTION_SUCCESS: Record<DocumentActionKey, string> = {
  send: "Đã gửi hồ sơ",
  forward: "Đã chuyển tiếp hồ sơ",
  return: "Đã trả lại hồ sơ",
  resend: "Đã gửi lại hồ sơ",
  finish_early: "Đã kết thúc hồ sơ",
  receive_back: "Đã nhận lại hồ sơ",
  hand_over: "Đã bàn giao cho người gửi",
  sender_confirm: "Đã xác nhận nhận hồ sơ",
  report_missing: "Đã báo thiếu, hồ sơ chuyển sang Cần bổ sung",
  complete: "Đã hoàn thành hồ sơ",
};

/**
 * Thao tác tiến trình qua RPC. p_step_id là bước hiện tại người dùng đang
 * thấy; RPC từ chối khi bước đã đổi (hai người thao tác cùng lúc).
 * Cả thành công lẫn lỗi đều invalidate để UI hiện trạng thái mới nhất.
 */
export function useDocumentAction() {
  const qc = useQueryClient();

  const invalidate = (documentId: string) => {
    qc.invalidateQueries({ queryKey: queryKeys.documents });
    qc.invalidateQueries({ queryKey: queryKeys.documentEvents(documentId) });
  };

  return useMutation({
    mutationFn: async (input: DocumentActionInput): Promise<void> => {
      const supabase = createClient();

      switch (input.action) {
        case "send": {
          const { error } = await supabase.rpc("doc_send", {
            p_document_id: input.documentId,
            p_note: input.note,
          });
          if (error) throw error;
          return;
        }
        case "forward": {
          const { error } = await supabase.rpc("doc_forward", {
            p_document_id: input.documentId,
            p_step_id: input.stepId,
            p_handler_name: input.handlerName,
            p_note: input.note,
          });
          if (error) throw error;
          return;
        }
        case "return": {
          const { error } = await supabase.rpc("doc_return", {
            p_document_id: input.documentId,
            p_step_id: input.stepId,
            p_reason: input.reason,
          });
          if (error) throw error;
          return;
        }
        case "resend": {
          const { error } = await supabase.rpc("doc_resend", {
            p_document_id: input.documentId,
            p_step_id: input.stepId,
            p_note: input.note,
          });
          if (error) throw error;
          return;
        }
        case "finish_early": {
          const { error } = await supabase.rpc("doc_finish_early", {
            p_document_id: input.documentId,
            p_step_id: input.stepId,
            p_handler_name: input.handlerName,
            p_note: input.note,
          });
          if (error) throw error;
          return;
        }
        case "receive_back":
        case "hand_over":
        case "sender_confirm":
        case "complete": {
          const { error } = await supabase.rpc(HANDBACK_RPC[input.action], {
            p_document_id: input.documentId,
            p_note: input.note,
          });
          if (error) throw error;
          return;
        }
        case "report_missing": {
          const { error } = await supabase.rpc("doc_report_missing", {
            p_document_id: input.documentId,
            p_reason: input.reason,
          });
          if (error) throw error;
          return;
        }
      }
    },
    onSuccess: (_data, input) => {
      invalidate(input.documentId);
      toast.success(DOCUMENT_ACTION_SUCCESS[input.action]);
    },
    onError: (e: Error, input) => {
      // Another user may have moved the document meanwhile.
      invalidate(input.documentId);
      toast.error(friendlyError(e));
    },
  });
}

export interface UndoDocumentActionInput {
  documentId: string;
  /**
   * Latest undoable event the user saw. Pinned when the confirm dialog opens
   * so a refetch cannot change which action is undone.
   */
  eventId: string;
}

/**
 * Hoàn tác thao tác tiến trình gần nhất. RPC tự chọn event mới nhất chưa bị
 * hoàn tác và từ chối khi p_event_id đã cũ (hai người bấm cùng lúc).
 */
export function useUndoDocumentAction() {
  const qc = useQueryClient();

  const invalidate = (documentId: string) => {
    qc.invalidateQueries({ queryKey: queryKeys.documents });
    qc.invalidateQueries({ queryKey: queryKeys.documentEvents(documentId) });
  };

  return useMutation({
    mutationFn: async ({ documentId, eventId }: UndoDocumentActionInput) => {
      const supabase = createClient();
      const { error } = await supabase.rpc("doc_undo", {
        p_document_id: documentId,
        p_event_id: eventId,
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      invalidate(input.documentId);
      toast.success("Đã hoàn tác");
    },
    onError: (e: Error, input) => {
      invalidate(input.documentId);
      toast.error(friendlyError(e));
    },
  });
}
