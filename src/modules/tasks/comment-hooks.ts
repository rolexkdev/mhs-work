"use client";

import { useEffect } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { friendlyError } from "@/lib/errors";
import type { ShrunkImage } from "@/lib/shrink-image";
import { ATTACHMENT_BUCKET, getAttachmentUrl } from "@/modules/tasks/attachment-hooks";
import type {
  TaskComment,
  TaskCommentEdit,
  TaskCommentImage,
} from "@/types/database";

const key = queryKeys.taskComments;

/** Also enforced by a check constraint (0043). */
export const MAX_COMMENT_IMAGES = 5;

/**
 * Image in a comment box: already saved with the comment, or a new file that
 * is uploaded on send. Neither is set while the file is being read.
 */
export type CommentImageDraft = {
  key: string;
  saved?: TaskCommentImage;
  file?: ShrunkImage;
};

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/gif": "gif",
};

/** Best effort: a file left behind is not visible anywhere. */
async function removeImageFiles(images: TaskCommentImage[]) {
  if (!images.length) return;
  await createClient()
    .storage.from(ATTACHMENT_BUCKET)
    .remove(images.map((i) => i.path));
}

/**
 * Uploads the new files of a comment box; on failure none of them is kept.
 * The path holds the author's id, which the database checks (0043).
 */
async function uploadNewImages(
  taskId: string,
  userId: string,
  drafts: CommentImageDraft[],
) {
  const bucket = createClient().storage.from(ATTACHMENT_BUCKET);
  const uploaded: TaskCommentImage[] = [];
  let failure: unknown = null;
  const images = await Promise.all(
    drafts.flatMap(({ file }) => file ?? []).map(async (file) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      const ext = IMAGE_EXT[file.blob.type] ?? "jpg";
      const image: TaskCommentImage = {
        path: `comments/${taskId}/${userId}/${id}.${ext}`,
        width: file.width,
        height: file.height,
      };
      const { error } = await bucket.upload(image.path, file.blob);
      if (error) failure = error;
      else uploaded.push(image);
      return image;
    }),
  );
  if (failure) {
    await removeImageFiles(uploaded);
    throw failure;
  }
  return images;
}

async function currentUserId() {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (!user) throw new Error("Chưa đăng nhập");
  return user.id;
}

/**
 * Cleans up after a comment that was not saved. Without an error code the
 * request may have reached the database, so the files are kept.
 */
async function discardUploads(
  error: { code?: string },
  uploaded: TaskCommentImage[],
) {
  if (error.code) await removeImageFiles(uploaded);
}

/** Signed URL of a comment image; renewed before it expires (1 hour). */
export function useCommentImageUrl(path: string) {
  return useQuery({
    queryKey: queryKeys.commentImageUrl(path),
    queryFn: async () => {
      const url = await getAttachmentUrl(path);
      if (!url) throw new Error("Không tải được ảnh.");
      return url;
    },
    staleTime: 50 * 60_000,
    refetchInterval: 50 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function useComments(taskId: string | null) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: key(taskId ?? ""),
    queryFn: async (): Promise<TaskComment[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_comments")
        .select("*")
        .eq("task_id", taskId!)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!taskId,
  });

  // Realtime: cập nhật bình luận mới ngay lập tức
  useEffect(() => {
    if (!taskId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`comments:${taskId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "task_comments",
          filter: `task_id=eq.${taskId}`,
        },
        () => qc.invalidateQueries({ queryKey: key(taskId) }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [taskId, qc]);

  return query;
}

export function useAddComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      content,
      parentId = null,
      mentionedIds = [],
      images: drafts = [],
    }: {
      content: string;
      parentId?: string | null;
      mentionedIds?: string[];
      images?: CommentImageDraft[];
    }) => {
      const supabase = createClient();
      const userId = await currentUserId();
      const images = await uploadNewImages(taskId, userId, drafts);
      const { error } = await supabase.from("task_comments").insert({
        task_id: taskId,
        user_id: userId,
        content,
        parent_id: parentId,
        mentioned_ids: mentionedIds,
        // Left out when empty, so text comments also work before 0043 is applied.
        ...(images.length ? { images } : {}),
      });
      if (error) {
        await discardUploads(error, images);
        throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(taskId) });
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

export function useUpdateComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      content,
      mentionedIds,
      images: drafts,
      savedImages,
    }: {
      id: string;
      content: string;
      mentionedIds: string[];
      images: CommentImageDraft[];
      /** Images of the comment when the edit was opened. */
      savedImages: TaskCommentImage[];
    }) => {
      const supabase = createClient();
      const kept = new Set(drafts.map((d) => d.saved?.path));
      const removed = new Set(
        savedImages.map((i) => i.path).filter((path) => !kept.has(path)),
      );
      const added = drafts.some((d) => d.file);

      // The images may have changed in another tab since the edit was opened,
      // so only this edit's changes are applied to the current list. It is
      // read after the upload, which can take long.
      let images: TaskCommentImage[] | null = null;
      let uploaded: TaskCommentImage[] = [];
      let dropped: TaskCommentImage[] = [];
      if (added || removed.size) {
        uploaded = await uploadNewImages(taskId, await currentUserId(), drafts);
        const { data, error } = await supabase
          .from("task_comments")
          .select("images")
          .eq("id", id)
          .single();
        if (error) {
          await removeImageFiles(uploaded);
          throw error;
        }
        const rest = data.images.filter((i) => !removed.has(i.path));
        dropped = data.images.filter((i) => removed.has(i.path));
        if (rest.length + uploaded.length > MAX_COMMENT_IMAGES) {
          await removeImageFiles(uploaded);
          throw new Error(
            `Mỗi bình luận tối đa ${MAX_COMMENT_IMAGES} ảnh. Bình luận này vừa được thêm ảnh ở nơi khác.`,
          );
        }
        images = [...rest, ...uploaded];
      }

      // single(): when no row was changed, the removed images must stay.
      const { error } = await supabase
        .from("task_comments")
        .update({
          content,
          mentioned_ids: mentionedIds,
          ...(images ? { images } : {}),
        })
        .eq("id", id)
        .select("id")
        .single();
      if (error) {
        await discardUploads(error, uploaded);
        throw error;
      }
      void removeImageFiles(dropped);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(taskId) });
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

export function useDeleteComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, images }: Pick<TaskComment, "id" | "images">) => {
      const supabase = createClient();
      const { error } = await supabase.rpc("comment_delete", {
        p_comment_id: id,
      });
      if (error) throw error;
      void removeImageFiles(images ?? []);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(taskId) });
    },
    onError: (e: unknown) => toast.error(friendlyError(e)),
  });
}

/** Previous versions of a comment, oldest first. Fetched only while `enabled`. */
export function useCommentEdits(commentId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.taskCommentEdits(commentId),
    queryFn: async (): Promise<TaskCommentEdit[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_comment_edits")
        .select("*")
        .eq("comment_id", commentId)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
    enabled,
    staleTime: 0,
  });
}
