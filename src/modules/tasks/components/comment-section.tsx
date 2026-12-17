"use client";

import { useMemo, useState } from "react";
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
} from "@/modules/tasks/comment-hooks";
import type { Profile, TaskComment } from "@/types/database";
import { MentionTextarea } from "./mention-textarea";
import {
  mentionDisplayName,
  splitMentionSegments,
  type MentionEntry,
} from "./mention-utils";

function CommentText({
  content,
  mentionedIds,
  profiles,
}: {
  content: string;
  mentionedIds: string[];
  profiles: Profile[];
}) {
  const segments = useMemo(
    () => splitMentionSegments(content, mentionedIds, profiles),
    [content, mentionedIds, profiles],
  );

  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {segments.map((seg, idx) =>
        seg.mentioned ? (
          <span
            key={idx}
            className="rounded bg-primary/10 px-1 font-medium text-primary"
          >
            {seg.text}
          </span>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </p>
  );
}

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

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftMentionedIds, setDraftMentionedIds] = useState<string[]>([]);
  const [editInitialMentions, setEditInitialMentions] = useState<
    MentionEntry[] | undefined
  >(undefined);

  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyMentionedIds, setReplyMentionedIds] = useState<string[]>([]);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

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
  }

  function startReply(c: TaskComment) {
    const parentId = c.parent_id ?? c.id;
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
    const trimmed = text.trim();
    if (!trimmed || add.isPending) return;
    add.mutate(
      { content: trimmed, parentId: null, mentionedIds },
      {
        onSuccess: () => {
          setText("");
          setMentionedIds([]);
        },
      },
    );
  }

  function submitReply() {
    if (!replyTarget) return;
    const trimmed = replyText.trim();
    if (!trimmed || add.isPending) return;
    add.mutate(
      {
        content: trimmed,
        parentId: replyTarget.parentId,
        mentionedIds: replyMentionedIds,
      },
      {
        onSuccess: () => {
          setReplyTarget(null);
          setReplyText("");
          setReplyMentionedIds([]);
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
                  className="hover:text-foreground hover:underline"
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
                          className="hover:text-foreground hover:underline"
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
              <MentionTextarea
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
                  onClick={() => setEditingId(null)}
                >
                  Huỷ
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!draft.trim() || update.isPending}
                  onClick={() =>
                    update.mutate(
                      {
                        id: c.id,
                        content: draft.trim(),
                        mentionedIds: draftMentionedIds,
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
            <CommentText
              content={c.content}
              mentionedIds={c.mentioned_ids ?? []}
              profiles={profiles}
            />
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
                      <MentionTextarea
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
                          onClick={() => setReplyTarget(null)}
                        >
                          Huỷ
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!replyText.trim() || add.isPending}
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
          <MentionTextarea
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
          disabled={!text.trim() || add.isPending}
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
            ? "Nội dung bình luận và lịch sử chỉnh sửa sẽ bị xoá, các phản hồi bên dưới vẫn được giữ lại."
            : "Bình luận sẽ bị xoá vĩnh viễn."
        }
        confirmLabel="Xoá"
        destructive
        onConfirm={() => deletingId && remove.mutate(deletingId)}
      />
    </div>
  );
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
  const { data: edits = [], isLoading } = useCommentEdits(
    comment?.id ?? "",
    !!comment,
  );

  // Each history row holds the text that was replaced; the version that
  // replaced it was written at that row's created_at. So version i was written
  // at edits[i-1].created_at (the first at the comment's creation), and the
  // live text at the last edit's time.
  const versions = comment
    ? [
        ...edits.map((e, i) => ({
          id: e.id,
          content: e.content,
          at: i === 0 ? comment.created_at : edits[i - 1].created_at,
        })),
        {
          id: "current",
          content: comment.content,
          at: edits.length
            ? edits[edits.length - 1].created_at
            : (comment.edited_at ?? comment.created_at),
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
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                  {v.content}
                </p>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
