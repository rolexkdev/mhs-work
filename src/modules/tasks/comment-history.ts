import type {
  TaskComment,
  TaskCommentEdit,
  TaskCommentImage,
} from "@/types/database";

export type CommentVersion = {
  id: string;
  /** When this version was written. */
  at: string;
  /** null when only images changed, so the text is not repeated. */
  content: string | null;
  /** e.g. "Đã thay ảnh 1 bằng ảnh 4". */
  imageChanges: string[];
};

/**
 * Versions of a comment, newest first. `edits` are oldest first; each row
 * holds the text and images that an edit replaced, so the version after it was
 * written at the row's created_at.
 *
 * Images are numbered in the order they were added and keep their number: the
 * replacement of image 1 out of 3 is image 4.
 */
export function commentHistory(
  comment: Pick<
    TaskComment,
    "content" | "images" | "created_at" | "edited_at"
  >,
  edits: Pick<TaskCommentEdit, "id" | "content" | "images" | "created_at">[],
): CommentVersion[] {
  const numbers = new Map<string, number>();
  const numberOf = ({ path }: TaskCommentImage) => {
    if (!numbers.has(path)) numbers.set(path, numbers.size + 1);
    return numbers.get(path)!;
  };

  const states = [...edits, { ...comment, id: "current" }];
  return states
    .map((state, i): CommentVersion => {
      const images = state.images ?? [];
      const now = images.map(numberOf);
      const version = {
        id: state.id,
        at:
          i === 0
            ? comment.created_at
            : i === edits.length
              ? (comment.edited_at ?? edits[i - 1].created_at)
              : edits[i - 1].created_at,
      };
      if (i === 0) {
        return { ...version, content: state.content, imageChanges: [] };
      }

      const previous = states[i - 1];
      const before = (previous.images ?? []).map(numberOf);
      const removed = before.filter((n) => !now.includes(n));
      const added = now.filter((n) => !before.includes(n));
      const replaced = Math.min(removed.length, added.length);
      return {
        ...version,
        content: state.content === previous.content ? null : state.content,
        imageChanges: [
          ...removed
            .slice(0, replaced)
            .map((n, j) => `Đã thay ảnh ${n} bằng ảnh ${added[j]}`),
          ...removed.slice(replaced).map((n) => `Đã xoá ảnh ${n}`),
          ...added.slice(replaced).map((n) => `Đã thêm ảnh ${n}`),
        ],
      };
    })
    .reverse();
}
