import type { TaskFilters } from "@/store/ui-store";

export const queryKeys = {
  /** Id of the signed-in user (ownership checks). */
  currentUser: ["auth", "current-user"] as const,
  profiles: ["profiles"] as const,
  /** Permission flags of the signed-in user (admin, document manager). */
  currentProfile: ["profiles", "current"] as const,
  /** Role of the signed-in user (admin / leader / member). */
  currentRole: ["profiles", "current", "role"] as const,
  accounts: ["accounts"] as const,
  accountActivity: (userId: string, days: number) =>
    ["accounts", "activity", userId, days] as const,
  meetings: ["meetings"] as const,
  meeting: (id: string) => ["meetings", id] as const,
  meetingItems: (meetingId: string) => ["meeting-items", meetingId] as const,
  /** All task-to-meeting links (0040), loaded in pages. */
  taskMeetings: ["task-meetings"] as const,
  tasks: (
    filters?: Partial<TaskFilters> & {
      meetingId?: string | null;
      withDeleted?: boolean;
    },
  ) => ["tasks", filters ?? {}] as const,
  /** Trashed tasks (admin trash page). */
  taskTrash: ["tasks", "trash"] as const,
  task: (id: string) => ["tasks", "detail", id] as const,
  /** Categories (Hạng mục) of every department. */
  taskCategories: ["task-categories"] as const,
  taskComments: (taskId: string) => ["comments", taskId] as const,
  taskChecklists: (taskId: string) => ["checklists", taskId] as const,
  taskCommentEdits: (commentId: string) =>
    ["comments", "edits", commentId] as const,
  /** Signed URL of one comment image (0043). */
  commentImageUrl: (path: string) => ["comment-image-url", path] as const,
  /** Pending review request of one task (0035). */
  taskReview: (taskId: string) => ["task-review", taskId] as const,
  /** Pending review requests assigned to the signed-in user (0035). */
  myPendingReviews: ["task-reviews", "mine"] as const,
  /** Bell notifications of the signed-in user. */
  notifications: ["notifications"] as const,
  documents: ["documents"] as const,
  document: (id: string) => ["documents", "detail", id] as const,
  documentEvents: (id: string) => ["documents", "events", id] as const,
};
