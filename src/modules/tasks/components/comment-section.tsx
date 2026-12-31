"use client";

import { useEffect, useMemo, useState } from "react";
import { Send } from "lucide-react";
import { formatDateTime, initials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useCurrentUserId } from "@/modules/auth/use-current-user";
import { useProfiles } from "@/modules/auth/use-profiles";
import { useIsAdmin } from "@/modules/documents/hooks";
import {
  useAddComment,
  useCommentEdits,
  useComments,
  useDeleteComment,
  useUpdateComment,
  type CommentImageDraft,
} from "@/modules/tasks/comment-hooks";
import type {
  TaskComment,
  TaskCommentEdit,
  TaskCommentImage,
} from "@/types/database";
import { CommentEditor, canSendComment } from "./comment-editor";
import { CommentImages } from "./comment-images";
import { FormattedComment } from "./formatted-comment";
import { mentionDisplayName, type MentionEntry } from "./mention-utils";

type ReplyTarget = {
  /** Top-level comment id the reply will attach to. */
  parentId: string;
  /** Pre-filled text (non-empty when replying to a reply). */
  initialText: string;
  /** Pre-seeded mentions matching initialText. */
  initialMentions: MentionEntry[];
};

export function CommentSection({
  taskId,
  nameOf,
  avatarOf,
}: {
  taskId: string;
  nameOf: (id: string | null) => string | null;
  avatarOf: (id: string | null) => string | null;
}) {
  const { data: comments = [] } = useComments(taskId);
  const { data: profiles = [] } = useProfiles();
  const add = useAddComment(taskId);
  const update = useUpdateComment(taskId);
  const remove = useDeleteComment(taskId);
  const userId = useCurrentUserId();
  const isAdmin = useIsAdmin();

  const [text, setText] = useState("");
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [images, setImages] = useState<CommentImageDraft[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftMentionedIds, setDraftMentionedIds] = useState<string[]>([]);
  const [draftImages, setDraftImages] = useState<CommentImageDraft[]>([]);
  const [editSavedImages, setEditSavedImages] = useState<TaskCommentImage[]>([]);
  const [editInitialMentions, setEditInitialMentions] = useState<
    MentionEntry[] | undefined
  >(undefined);

  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyMentionedIds, setReplyMentionedIds] = useState<string[]>([]);
  const [replyImages, setReplyImages] = useState<CommentImageDraft[]>([]);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  // A box is cleared once its comment is saved, so it is locked until then.
  const sendingReply = add.isPending && !!add.variables?.parentId;
  const sendingNew = add.isPending && !sendingReply;

  // A file dropped beside a comment box would make the browser leave the page.
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles],
  );

  // Group into top-level comments and one-level replies (ordered by created_at).
  const { topLevel, repliesByParent } = useMemo(() => {
    const top: TaskComment[] = [];
    const byParent = new Map<string, TaskComment[]>();
    for (const c of comments) {
      if (!c.parent_id) {
        top.push(c);
      } else {
        const list = byParent.get(c.parent_id) ?? [];
        list.push(c);
        byParent.set(c.parent_id, list);
      }
    }
    return { topLevel: top, repliesByParent: byParent };
  }, [comments]);

  function startEdit(c: TaskComment) {
    const initial: MentionEntry[] = (c.mentioned_ids ?? [])
      .map((id) => {
        const p = profileById.get(id);
        return p ? { id, name: mentionDisplayName(p) } : null;
      })
      .filter((x): x is MentionEntry => !!x);
    setEditingId(c.id);
    setDraft(c.content);
    setDraftMentionedIds(c.mentioned_ids ?? []);
    setEditInitialMentions(initial);
    setDraftImages((c.images ?? []).map((i) => ({ key: i.path, saved: i })));
    setEditSavedImages(c.images ?? []);
  }

  function startReply(c: TaskComment) {
    const parentId = c.parent_id ?? c.id;
    setReplyImages([]);
    if (c.parent_id) {
      // Replying to a reply attaches to the same thread and pre-fills @Name.
      const p = profileById.get(c.user_id);
      const displayName = p
        ? mentionDisplayName(p)
        : (nameOf(c.user_id) ?? "Người dùng");
      const initialText = `@${displayName} `;
      const initialMentions: MentionEntry[] = p
        ? [{ id: p.id, name: displayName }]
        : [];
      setReplyTarget({ parentId, initialText, initialMentions });
      setReplyText(initialText);
      setReplyMentionedIds(p ? [p.id] : []);
    } else {
      setReplyTarget({ parentId, initialText: "", initialMentions: [] });
      setReplyText("");
      setReplyMentionedIds([]);
    }
  }

  function submitNewComment() {
    if (!canSendComment(text, images) || add.isPending) return;
    add.mutate(
      { content: text.trim(), parentId: null, mentionedIds, images },
      {
        onSuccess: () => {
          setText("");
          setMentionedIds([]);
          setImages([]);
        },
      },
    );
  }

  function submitReply() {
    if (!replyTarget) return;
    if (!canSendComment(replyText, replyImages) || add.isPending) return;
    add.mutate(
      {
        content: replyText.trim(),
        parentId: replyTarget.parentId,
        mentionedIds: replyMentionedIds,
        images: replyImages,
      },
      {
        onSuccess: () => {
          setReplyTarget(null);
          setReplyText("");
          setReplyMentionedIds([]);
          setReplyImages([]);
        },
      },
    );
  }

  function renderCommentRow(c: TaskComment) {
    const name = nameOf(c.user_id) ?? "Người dùng";
    const avatar = avatarOf(c.user_id);
    const isAuthor = c.user_id === userId;
    const editing = editingId === c.id;

    return (
      <div className="flex gap-2">
        <Avatar className="h-7 w-7 shrink-0">
          {avatar && <AvatarImage src={avatar} alt={name} />}
          <AvatarFallback className="text-[10px]">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-xs">
            <span className="font-medium">{name}</span>{" "}
            <span className="text-muted-foreground">
              · {formatDateTime(c.created_at)}
              {c.edited_at && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="hover:text-foreground hover:underline"
                    onClick={() => setHistoryId(c.id)}
                  >
                    (đã sửa)
                  </button>
                </>
              )}
            </span>
            {!editing && (
              <span className="ml-2 text-muted-foreground">
                <button
                  type="button"
                  className="hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                  disabled={sendingReply}
                  onClick={() => startReply(c)}
                >
                  Trả lời
                </button>
                {(isAuthor || isAdmin) && (
                  <>
                    {" · "}
                    {isAuthor && (
                      <>
                        <button
                          type="button"
                          className="hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                          disabled={update.isPending}
                          onClick={() => startEdit(c)}
                        >
                          Sửa
                        </button>
                        {" · "}
                      </>
                    )}
                    <button
                      type="button"
                      className="hover:text-destructive hover:underline"
                      onClick={() => setDeletingId(c.id)}
                    >
                      Xoá
                    </button>
                  </>
                )}
              </span>
            )}
          </p>
          {editing ? (
            <div className="space-y-2 pt-1">
              <CommentEditor
                images={draftImages}
                onImagesChange={setDraftImages}
                disabled={update.isPending}
                value={draft}
                onChange={(t, ids) => {
                  setDraft(t);
                  setDraftMentionedIds(ids);
                }}
                initialMentions={editInitialMentions}
                autoFocus
                minRows={2}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={update.isPending}
                  onClick={() => setEditingId(null)}
                >
                  Huỷ
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    !canSendComment(draft, draftImages) || update.isPending
                  }
                  onClick={() =>
                    update.mutate(
                      {
                        id: c.id,
                        content: draft.trim(),
                        mentionedIds: draftMentionedIds,
                        images: draftImages,
                        savedImages: editSavedImages,
                      },
                      { onSuccess: () => setEditingId(null) },
                    )
                  }
                >
                  Lưu
                </Button>
              </div>
            </div>
          ) : (
            <>
              {c.content && (
                <FormattedComment
                  content={c.content}
                  mentionedIds={c.mentioned_ids ?? []}
                  profiles={profiles}
                />
              )}
              <CommentImages images={c.images ?? []} />
            </>
          )}
        </div>
      </div>
    );
  }

  const deletingComment = deletingId
    ? comments.find((c) => c.id === deletingId) ?? null
    : null;
  const deletingHasReplies =
    deletingComment &&
    !deletingComment.parent_id &&
    (repliesByParent.get(deletingComment.id)?.length ?? 0) > 0;

  return (
    <div className="space-y-3 pt-5">
      <h3 className="text-sm font-medium">Bình luận</h3>

      <div className="space-y-3">
        {topLevel.map((c) => {
          const replies = repliesByParent.get(c.id) ?? [];
          const isReplyingHere = replyTarget?.parentId === c.id;
          return (
            <div key={c.id} className="space-y-2">
              {c.deleted_at ? (
                <p className="text-xs italic text-muted-foreground">
                  Bình luận đã bị xoá
                </p>
              ) : (
                renderCommentRow(c)
              )}

              {(replies.length > 0 || isReplyingHere) && (
                <div className="ml-6 space-y-2 border-l-2 border-muted pl-3">
                  {replies.map((r) => (
                    <div key={r.id}>{renderCommentRow(r)}</div>
                  ))}
                  {isReplyingHere && (
                    <div className="space-y-2 pt-1">
                      <CommentEditor
                        images={replyImages}
                        onImagesChange={setReplyImages}
                        disabled={sendingReply}
                        key={`${replyTarget.parentId}:${replyTarget.initialText}`}
                        value={replyText}
                        onChange={(t, ids) => {
                          setReplyText(t);
                          setReplyMentionedIds(ids);
                        }}
                        initialMentions={replyTarget.initialMentions}
                        placeholder="Viết trả lời... (gõ @ để nhắc tên)"
                        autoFocus
                        minRows={1}
                        submitOnEnter
                        onSubmit={submitReply}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={sendingReply}
                          onClick={() => setReplyTarget(null)}
                        >
                          Huỷ
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            !canSendComment(replyText, replyImages) ||
                            add.isPending
                          }
                          onClick={submitReply}
                        >
                          Gửi
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {topLevel.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Chưa có bình luận. Hãy trao đổi tại đây.
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitNewComment();
        }}
        className="flex items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <CommentEditor
            images={images}
            onImagesChange={setImages}
            disabled={sendingNew}
            value={text}
            onChange={(t, ids) => {
              setText(t);
              setMentionedIds(ids);
            }}
            placeholder="Thêm bình luận... (gõ @ để nhắc tên)"
            minRows={1}
            submitOnEnter
            onSubmit={submitNewComment}
          />
        </div>
        <Button
          type="submit"
          size="icon"
          disabled={!canSendComment(text, images) || add.isPending}
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>

      <CommentHistoryDialog
        comment={comments.find((c) => c.id === historyId) ?? null}
        onClose={() => setHistoryId(null)}
        nameOf={nameOf}
      />
      <ConfirmDialog
        open={deletingId !== null}
        onOpenChange={(v) => !v && setDeletingId(null)}
        title="Xoá bình luận?"
        description={
          deletingHasReplies
            ? "Nội dung, hình ảnh và lịch sử chỉnh sửa của bình luận sẽ bị xoá, các phản hồi bên dưới vẫn được giữ lại."
            : "Bình luận sẽ bị xoá vĩnh viễn."
        }
        confirmLabel="Xoá"
        destructive
        onConfirm={() => deletingComment && remove.mutate(deletingComment)}
      />
    </div>
  );
}

/** "thêm 2, gỡ 1"; empty when the edit did not change images. */
function imageChange(edit: TaskCommentEdit | undefined): string {
  return [
    edit?.images_added ? `thêm ${edit.images_added}` : "",
    edit?.images_removed ? `gỡ ${edit.images_removed}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Every version of an edited comment, newest first; visible to everyone. */
export function CommentHistoryDialog({
  comment,
  onClose,
  nameOf,
}: {
  comment: TaskComment | null;
  onClose: () => void;
  nameOf: (id: string | null) => string | null;
}) {
  const { data: profiles = [] } = useProfiles();
  const { data: edits = [], isLoading } = useCommentEdits(
    comment?.id ?? "",
    !!comment,
  );

  // Each history row holds the text that was replaced; the version that
  // replaced it was written at that row's created_at. So version i was written
  // at edits[i-1].created_at (the first at the comment's creation), by an edit
  // that added and removed the images counted in that row.
  const versions = comment
    ? [
        ...edits.map((e, i) => ({
          id: e.id,
          content: e.content,
          at: i === 0 ? comment.created_at : edits[i - 1].created_at,
          images: imageChange(edits[i - 1]),
        })),
        {
          id: "current",
          content: comment.content,
          at: comment.edited_at ?? comment.created_at,
          images: imageChange(edits[edits.length - 1]),
        },
      ].reverse()
    : [];

  return (
    <Dialog open={!!comment} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Lịch sử chỉnh sửa</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Đang tải...</p>
        ) : (
          <ol className="space-y-3">
            {versions.map((v, i) => (
              <li key={v.id} className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">
                  {i === 0 ? "Hiện tại" : "Phiên bản cũ"} ·{" "}
                  {nameOf(comment?.user_id ?? null) ?? "Người dùng"} ·{" "}
                  {formatDateTime(v.at)}
                </p>
                {v.content ? (
                  <FormattedComment
                    content={v.content}
                    mentionedIds={
                      i === 0 ? (comment?.mentioned_ids ?? []) : []
                    }
                    profiles={profiles}
                    className="mt-1"
                  />
                ) : (
                  <p className="mt-1 text-sm italic text-muted-foreground">
                    (chỉ có ảnh)
                  </p>
                )}
                {v.images && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Ảnh: {v.images}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
