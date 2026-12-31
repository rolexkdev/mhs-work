/**
 * Kiểu dữ liệu DB viết tay khớp với supabase/migrations/0001_init.sql.
 *
 * Khi schema ổn định, có thể sinh tự động bằng:
 *   npx supabase gen types typescript --project-id <id> > src/types/database.ts
 */

export type UserRole = "admin" | "leader" | "member";

export type MeetingStatus = "planned" | "ongoing" | "closed";

export type MeetingItemStatus = "open" | "in_progress" | "done";

export type TaskPriority = "low" | "medium" | "high" | "urgent";

export type TaskStatus =
  | "pending"
  | "todo"
  | "in_progress"
  | "review"
  | "done"
  | "blocked";

type Timestamps = {
  created_at: string;
};

// LƯU Ý: các Row type phải là `type` (object literal), KHÔNG dùng `interface`.
// Interface không có index signature ngầm nên không thỏa `Record<string, unknown>`
// mà supabase-js yêu cầu → query sẽ resolve thành `never`.
export type Profile = Timestamps & {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  /** Admin can toggle this in /accounts; admin rights on every document (0032). */
  is_doc_manager: boolean;
  /** Same values as tasks.department; admins set it in /accounts (0033). */
  department: string | null;
  /** Supervisor: notified about every department's tasks (0033). */
  watch_all_tasks: boolean;
};

export type Meeting = Timestamps & {
  id: string;
  title: string;
  description: string | null;
  meeting_date: string;
  status: MeetingStatus;
  created_by: string;
};

/** Link between a task and a meeting, with status/progress recorded when added (0040). */
export type TaskMeeting = {
  task_id: string;
  meeting_id: string;
  added_at: string | null;
  added_by: string | null;
  recorded_status: TaskStatus | null;
  recorded_progress: number | null;
};

/** Đầu mục chỉ đạo trong 1 cuộc họp giao ban (0014). */
export type MeetingItem = Timestamps & {
  id: string;
  meeting_id: string;
  /** Mảng trong biên bản, VD "I. Mảng xử lý nước thải" */
  section: string | null;
  /** Hạng mục công việc, VD "Ống hóa chất Javel" */
  title: string | null;
  /** Nội dung chỉ đạo / hành động */
  content: string;
  /** Đơn vị phụ trách ghi trong biên bản */
  department: string | null;
  /** Thời hạn ghi trong biên bản (chữ tự do) */
  deadline: string | null;
  due_date: string | null;
  sort_order: number;
  status: MeetingItemStatus;
  /** Kết quả xử lý */
  result: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_by: string;
  updated_at: string;
};

export type Task = Timestamps & {
  id: string;
  meeting_id: string | null;
  /** Đầu mục cuộc họp sinh ra task này (0014). */
  meeting_item_id: string | null;
  title: string;
  description: string | null;
  /** Người phụ trách, ngang hàng nhau (0015). */
  assignee_ids: string[];
  /** Người đầu assignee_ids, DB tự đồng bộ. Code mới dùng assignee_ids. */
  assignee_id: string | null;
  created_by: string;
  priority: TaskPriority;
  status: TaskStatus;
  /** Tiến độ tự tính từ checklist (việc con). */
  progress: number;
  /** Tiến độ thủ công do chủ task báo cáo (dial tròn). */
  manual_progress: number;
  /** Lưu tiến độ trước khi hoàn thành, để khôi phục khi bỏ 'done'. */
  manual_progress_prev: number | null;
  start_date: string | null;
  due_date: string | null;
  // Trường theo "Công việc KCN" (Notion)
  department: string | null;
  /** Category (Hạng mục) of the task's department (0031); null = uncategorised. */
  category_id: string | null;
  latest_update: string | null;
  note: string | null;
  /** Việc lặp lại: luôn hiện ở mọi tuần. */
  recurrence: TaskRecurrence;
  /** Mốc hoàn thành (set khi status = done). */
  completed_at: string | null;
  /** Các tuần (yyyy-mm-dd của Thứ 2) admin ẩn task thủ công. */
  hidden_weeks: string[];
  /** Set when the task is moved to the trash (0024); null = active. */
  deleted_at: string | null;
  deleted_by: string | null;
  updated_at: string;
};

export type TaskRecurrence = "none" | "daily" | "weekly" | "monthly";

/** Category (Hạng mục) of a department; leaders and admins manage them (0031). */
export type TaskCategory = Timestamps & {
  id: string;
  department: string;
  name: string;
  sort_order: number;
  /** TagColor key (src/modules/tasks/constants.ts); DB check keeps it valid. */
  color: string;
  created_by: string | null;
  updated_at: string;
};

/** Image of a comment (0043): a file in the task-attachments bucket. */
export type TaskCommentImage = {
  path: string;
  width: number;
  height: number;
};

export type TaskComment = Timestamps & {
  id: string;
  task_id: string;
  user_id: string;
  content: string;
  /** Set by a trigger when the content is edited. */
  edited_at: string | null;
  /** Top-level comment this reply belongs to (0035); null = top-level. */
  parent_id: string | null;
  /** User ids mentioned in this comment (0035). */
  mentioned_ids: string[];
  /** Soft-delete timestamp when a top-level comment still has replies (0035). */
  deleted_at: string | null;
  /** At most 5 (0043). */
  images: TaskCommentImage[];
};

/** Previous text and images of an edited comment (written by a trigger). */
export type TaskCommentEdit = Timestamps & {
  id: string;
  comment_id: string;
  content: string;
  edited_by: string | null;
  /** Images before the edit (0043); the files of removed ones are deleted. */
  images: TaskCommentImage[];
};

export type ReviewRequestStatus =
  | "pending"
  | "approved"
  | "returned"
  | "cancelled";

/** Explicit review request for a task, sent to one specific reviewer (0035). */
export type TaskReviewRequest = Timestamps & {
  id: string;
  task_id: string;
  requester_id: string;
  reviewer_id: string;
  note: string | null;
  status: ReviewRequestStatus;
  reason: string | null;
  decided_at: string | null;
  decided_by: string | null;
};

export type TaskChecklist = Timestamps & {
  id: string;
  task_id: string;
  content: string;
  is_done: boolean;
  /** Optional deadline (YYYY-MM-DD, 0039). */
  due_date: string | null;
};

export type TaskAttachment = Timestamps & {
  id: string;
  task_id: string;
  file_name: string;
  file_url: string;
  uploaded_by: string;
};

export type TaskLog = Timestamps & {
  id: string;
  task_id: string;
  action: string;
  old_value: unknown | null;
  new_value: unknown | null;
  created_by: string | null;
};

/** Sign-in / page view record (0021). Readable by admins only. */
export type UserActivityKind = "login" | "page_view";

export type UserActivity = Timestamps & {
  id: number;
  user_id: string;
  kind: UserActivityKind;
  path: string | null;
};

/** In-app notification for the bell (0025). Written by DB triggers only. */
export type NotificationKind =
  | "assigned"
  | "comment"
  | "due_date"
  | "update"
  | "created"
  | "unassigned"
  | "deleted"
  | "restored"
  /** Not about one task: task_id is null. */
  | "category_deleted"
  | "mention"
  | "reply"
  | "review_request"
  | "review_approved"
  | "review_returned";

/** Other fields an 'update' notification can list in `data.fields` (0033). */
export type NotificationField =
  | "title"
  | "description"
  | "note"
  | "category"
  | "start_date"
  | "department"
  | "priority"
  | "recurrence"
  | "meeting";

export type AppNotification = Timestamps & {
  id: string;
  user_id: string;
  actor_id: string | null;
  task_id: string | null;
  kind: NotificationKind;
  /** Snapshot taken when the notification was written. */
  data: {
    title?: string;
    due_date?: string | null;
    old_due_date?: string | null;
    comment?: string;
    /** Department of the task (0033). */
    department?: string | null;
    /**
     * 'assigned' and 'created': the people added to the task (0033; absent on
     * older rows). 'unassigned': the people removed.
     */
    assignee_ids?: string[];
    /** 'category_deleted': its name and how many tasks lost it. */
    category?: string;
    task_count?: number;
    /** 'update' only: each pair is present when that field changed. */
    old_status?: TaskStatus;
    status?: TaskStatus;
    old_progress?: number;
    progress?: number;
    latest_update?: string;
    /** 'update' only: the other fields that were edited. */
    fields?: NotificationField[];
    /** 'review_request' optional note (0035). */
    note?: string;
    /** 'review_returned' reason (0035). */
    reason?: string;
  };
  read_at: string | null;
};

/** A device that receives web pushes (0037). */
export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
};

export type PushEventKind =
  | "on"
  | "off"
  | "sign_out"
  | "restored"
  | "state"
  | "gone"
  | "failed";

export type PushEventDetail = Record<string, string | number | boolean | null>;

/** What happened to someone's push devices (0042). */
export type PushEvent = {
  id: number;
  user_id: string;
  kind: PushEventKind;
  device: string | null;
  detail: PushEventDetail;
  user_agent: string | null;
  created_at: string;
};

export type DocumentEventAction =
  | "created"
  | "edit"
  | "route"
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

/** A paper document tracked through departments (0017). */
export type DocumentRecord = Timestamps & {
  id: string;
  name: string;
  sender_id: string | null;
  note: string | null;
  created_by: string | null;
  /** Completion marker written only by the progress RPCs. Status derives from it. */
  finished_at: string | null;
  /** Hand-back phase (0019): back at KCN, handed to sender, sender confirmed. */
  received_back_at: string | null;
  handed_over_at: string | null;
  sender_confirmed_at: string | null;
  sender_confirmed_by: string | null;
};

/** One step of a document route (0017). */
export type DocumentStep = Timestamps & {
  id: string;
  document_id: string;
  step_order: number;
  department: string;
  received_at: string | null;
  done_at: string | null;
  /** Set when the step returns the document; cleared on resend. */
  returned_at: string | null;
  handler_name: string | null;
  note: string | null;
};

/** Append-only action log, written only by RPCs and triggers (0017). */
export type DocumentEvent = Timestamps & {
  id: string;
  document_id: string;
  action: DocumentEventAction;
  step_order: number | null;
  department: string | null;
  handler_name: string | null;
  note: string | null;
  payload: unknown | null;
  undo_data: unknown | null;
  /** Always null since 0022: undo deletes the reverted event instead. */
  undo_of: string | null;
  created_by: string | null;
};

/** Sender fields embedded with a document. */
export type DocumentSender = Pick<
  Profile,
  "id" | "full_name" | "email" | "avatar_url"
>;

/** Document row with its route and sender, as loaded by useDocuments(). */
export type DocumentWithSteps = DocumentRecord & {
  sender: DocumentSender | null;
  steps: DocumentStep[];
};

/** Event row with the profile of the user who performed it. */
export type DocumentEventWithActor = DocumentEvent & {
  actor: DocumentSender | null;
};

type Row<T> = T;
type Insert<T, Optional extends keyof T> = Omit<T, Optional> &
  Partial<Pick<T, Optional>>;
type Update<T> = Partial<T>;

type Rel = {
  foreignKeyName: string;
  columns: string[];
  referencedRelation: string;
  referencedColumns: string[];
  isOneToOne?: boolean;
};

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Row<Profile>;
        Insert: Insert<
          Profile,
          | "created_at"
          | "full_name"
          | "avatar_url"
          | "role"
          | "is_doc_manager"
          | "department"
          | "watch_all_tasks"
        >;
        Update: Update<Profile>;
        Relationships: Rel[];
      };
      meetings: {
        Row: Row<Meeting>;
        Insert: Insert<
          Meeting,
          "id" | "created_at" | "description" | "status"
        >;
        Update: Update<Meeting>;
        Relationships: Rel[];
      };
      task_meetings: {
        Row: Row<TaskMeeting>;
        // Snapshot columns, added_at and added_by are filled by the database trigger (0040).
        Insert: Insert<
          TaskMeeting,
          "added_at" | "added_by" | "recorded_status" | "recorded_progress"
        >;
        Update: never;
        Relationships: Rel[];
      };
      meeting_items: {
        Row: Row<MeetingItem>;
        Insert: Insert<
          MeetingItem,
          | "id"
          | "created_at"
          | "updated_at"
          | "created_by"
          | "section"
          | "title"
          | "department"
          | "deadline"
          | "due_date"
          | "sort_order"
          | "status"
          | "result"
          | "handled_by"
          | "handled_at"
        >;
        Update: Update<MeetingItem>;
        Relationships: Rel[];
      };
      tasks: {
        Row: Row<Task>;
        Insert: Insert<
          Task,
          | "id"
          | "created_at"
          | "updated_at"
          | "description"
          | "meeting_id"
          | "meeting_item_id"
          | "assignee_id"
          | "assignee_ids"
          | "priority"
          | "status"
          | "progress"
          | "manual_progress"
          | "manual_progress_prev"
          | "start_date"
          | "due_date"
          | "department"
          | "category_id"
          | "latest_update"
          | "note"
          | "recurrence"
          | "completed_at"
          | "hidden_weeks"
          | "deleted_at"
          | "deleted_by"
        >;
        Update: Update<Task>;
        Relationships: Rel[];
      };
      task_categories: {
        Row: Row<TaskCategory>;
        Insert: Insert<
          TaskCategory,
          | "id"
          | "created_at"
          | "updated_at"
          | "created_by"
          | "sort_order"
          | "color"
        >;
        Update: Update<TaskCategory>;
        Relationships: Rel[];
      };
      task_comments: {
        Row: Row<TaskComment>;
        Insert: Insert<
          TaskComment,
          | "id"
          | "created_at"
          | "edited_at"
          | "parent_id"
          | "mentioned_ids"
          | "deleted_at"
          | "images"
        >;
        Update: Update<TaskComment>;
        Relationships: Rel[];
      };
      task_comment_edits: {
        Row: Row<TaskCommentEdit>;
        Insert: Insert<TaskCommentEdit, "id" | "created_at">;
        Update: Update<TaskCommentEdit>;
        Relationships: Rel[];
      };
      task_review_requests: {
        Row: Row<TaskReviewRequest>;
        Insert: Insert<
          TaskReviewRequest,
          | "id"
          | "created_at"
          | "note"
          | "status"
          | "reason"
          | "decided_at"
          | "decided_by"
        >;
        Update: Update<TaskReviewRequest>;
        Relationships: Rel[];
      };
      task_checklists: {
        Row: Row<TaskChecklist>;
        Insert: Insert<
          TaskChecklist,
          "id" | "created_at" | "is_done" | "due_date"
        >;
        Update: Update<TaskChecklist>;
        Relationships: Rel[];
      };
      task_attachments: {
        Row: Row<TaskAttachment>;
        Insert: Insert<TaskAttachment, "id" | "created_at">;
        Update: Update<TaskAttachment>;
        Relationships: Rel[];
      };
      task_logs: {
        Row: Row<TaskLog>;
        Insert: Insert<TaskLog, "id" | "created_at">;
        Update: Update<TaskLog>;
        Relationships: Rel[];
      };
      user_activity: {
        Row: Row<UserActivity>;
        // user_id defaults to auth.uid() in the database.
        Insert: Insert<UserActivity, "id" | "created_at" | "user_id" | "path">;
        Update: Update<UserActivity>;
        Relationships: Rel[];
      };
      notifications: {
        Row: Row<AppNotification>;
        // Rows are inserted by triggers only (0025).
        Insert: Insert<AppNotification, "id" | "created_at" | "actor_id" | "task_id" | "data" | "read_at">;
        Update: Update<AppNotification>;
        Relationships: Rel[];
      };
      push_subscriptions: {
        Row: Row<PushSubscriptionRow>;
        // Written through push_subscribe / push_unsubscribe only (0037).
        Insert: Insert<PushSubscriptionRow, "id" | "created_at" | "updated_at" | "user_agent">;
        Update: Update<PushSubscriptionRow>;
        Relationships: Rel[];
      };
      push_events: {
        Row: Row<PushEvent>;
        // user_id defaults to auth.uid() in the database.
        Insert: Insert<PushEvent, "id" | "created_at" | "user_id" | "device" | "detail" | "user_agent">;
        Update: Update<PushEvent>;
        Relationships: Rel[];
      };
      documents: {
        Row: Row<DocumentRecord>;
        // created_by and sender_id default to the caller in the database.
        Insert: Insert<
          DocumentRecord,
          | "id"
          | "created_at"
          | "created_by"
          | "sender_id"
          | "note"
          | "finished_at"
          | "received_back_at"
          | "handed_over_at"
          | "sender_confirmed_at"
          | "sender_confirmed_by"
        >;
        Update: Update<DocumentRecord>;
        Relationships: Rel[];
      };
      document_steps: {
        Row: Row<DocumentStep>;
        Insert: Insert<
          DocumentStep,
          | "id"
          | "created_at"
          | "received_at"
          | "done_at"
          | "returned_at"
          | "handler_name"
          | "note"
        >;
        Update: Update<DocumentStep>;
        Relationships: Rel[];
      };
      document_events: {
        Row: Row<DocumentEvent>;
        Insert: Insert<
          DocumentEvent,
          | "id"
          | "created_at"
          | "step_order"
          | "department"
          | "handler_name"
          | "note"
          | "payload"
          | "undo_data"
          | "undo_of"
          | "created_by"
        >;
        Update: Update<DocumentEvent>;
        Relationships: Rel[];
      };
    };
    Views: Record<string, never>;
    Functions: {
      // Moves tasks to the trash; returns how many were moved (0024).
      task_trash: {
        Args: { p_ids: string[] };
        Returns: number;
      };
      // Brings a trashed task back; admin only (0024).
      task_restore: {
        Args: { p_id: string };
        Returns: undefined;
      };
      // Saves / forgets this device for web pushes (0037).
      push_subscribe: {
        Args: {
          p_endpoint: string;
          p_p256dh: string;
          p_auth: string;
          p_user_agent?: string | null;
        };
        Returns: undefined;
      };
      push_unsubscribe: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      // Deletes a comment; keeps a placeholder if it has replies (0035).
      comment_delete: {
        Args: { p_comment_id: string };
        Returns: undefined;
      };
      // Sends a review request to a specific reviewer (0035).
      review_request_send: {
        Args: {
          p_task_id: string;
          p_reviewer_id: string;
          p_note?: string | null;
        };
        Returns: string;
      };
      // Approves a pending review request (0035).
      review_approve: {
        Args: { p_request_id: string };
        Returns: undefined;
      };
      // Returns a pending review request with a reason (0035).
      review_return: {
        Args: { p_request_id: string; p_reason: string };
        Returns: undefined;
      };
      can_manage_documents: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      doc_set_route: {
        Args: { p_document_id: string; p_departments: string[] };
        Returns: undefined;
      };
      doc_send: {
        Args: { p_document_id: string; p_note?: string | null };
        Returns: undefined;
      };
      // p_step_id / p_event_id: the current step or latest event the client
      // saw; the RPC rejects the call if it changed meanwhile.
      doc_forward: {
        Args: {
          p_document_id: string;
          p_step_id: string;
          p_handler_name?: string | null;
          p_note?: string | null;
        };
        Returns: undefined;
      };
      doc_return: {
        Args: { p_document_id: string; p_step_id: string; p_reason: string };
        Returns: undefined;
      };
      doc_resend: {
        Args: { p_document_id: string; p_step_id: string; p_note?: string | null };
        Returns: undefined;
      };
      doc_finish_early: {
        Args: {
          p_document_id: string;
          p_step_id: string;
          p_handler_name?: string | null;
          p_note?: string | null;
        };
        Returns: undefined;
      };
      doc_undo: {
        Args: { p_document_id: string; p_event_id: string };
        Returns: undefined;
      };
      // Hand-back phase (0019): the RPCs check the current state themselves.
      doc_receive_back: {
        Args: { p_document_id: string; p_note?: string | null };
        Returns: undefined;
      };
      doc_hand_over: {
        Args: { p_document_id: string; p_note?: string | null };
        Returns: undefined;
      };
      doc_sender_confirm: {
        Args: { p_document_id: string; p_note?: string | null };
        Returns: undefined;
      };
      // Reopens the last step as returned during hand-back (0020).
      doc_report_missing: {
        Args: { p_document_id: string; p_reason: string };
        Returns: undefined;
      };
      doc_complete: {
        Args: { p_document_id: string; p_note?: string | null };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: UserRole;
      meeting_status: MeetingStatus;
      meeting_item_status: MeetingItemStatus;
      task_priority: TaskPriority;
      task_status: TaskStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
