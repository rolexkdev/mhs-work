const DETAIL_MESSAGES: Record<string, string> = {
  auth_required: "Vui lòng đăng nhập để thực hiện thao tác này.",
};

const MESSAGE_MAP: Record<string, string> = {
  "Cannot request a review from yourself":
    "Không thể tự gửi duyệt cho chính mình.",
  "Reviewer is required": "Vui lòng chọn người duyệt.",
  "Reviewer not found": "Không tìm thấy người duyệt.",
  "Review request is no longer pending":
    "Yêu cầu duyệt này đã được xử lý trước đó.",
  "Not allowed to review this request":
    "Chỉ người được gửi duyệt hoặc quản trị viên mới có thể duyệt.",
  "Review request not found": "Không tìm thấy yêu cầu duyệt.",
  "Return reason is required": "Vui lòng nhập lý do trả lại.",
  "Not allowed to delete this comment":
    "Bạn không có quyền xoá bình luận này.",
  "Comment content cannot be empty": "Nội dung bình luận không được để trống.",
  "Replies can only be one level deep": "Chỉ hỗ trợ trả lời một cấp.",
  "Task not found": "Không tìm thấy công việc.",
};

/** Dịch lỗi Supabase/PostgREST sang thông báo tiếng Việt thân thiện. */
export function friendlyError(
  e: unknown,
  fallback = "Có lỗi xảy ra. Vui lòng thử lại.",
): string {
  const err = e as {
    code?: string;
    message?: string;
    details?: string | null;
  } | null;
  const code = err?.code;
  const msg = err?.message ?? "";
  const details = err?.details?.trim() ?? "";

  if (details && DETAIL_MESSAGES[details]) {
    return DETAIL_MESSAGES[details];
  }

  for (const [needle, label] of Object.entries(MESSAGE_MAP)) {
    if (msg.includes(needle)) return label;
  }

  // Category unique constraint (department, lower(btrim(name))).
  if (
    code === "23505" &&
    (msg.includes("uq_task_categories_department_name") ||
      details.includes("uq_task_categories_department_name"))
  ) {
    return "Tên hạng mục này đã tồn tại, vui lòng chọn tên khác.";
  }

  if (code === "23503") {
    return "Không thể xoá vì dữ liệu này đang được sử dụng.";
  }

  // UPDATE/DELETE khớp 0 dòng → thường do RLS chặn (không đủ quyền).
  if (code === "PGRST116" || msg.includes("coerce the result")) {
    return "Bạn không có quyền chỉnh sửa mục này — chỉ quản lý mới được phép.";
  }
  // Vi phạm Row Level Security.
  if (code === "42501" || msg.toLowerCase().includes("row-level security")) {
    return "Bạn không có quyền thực hiện thao tác này.";
  }
  return msg || fallback;
}
