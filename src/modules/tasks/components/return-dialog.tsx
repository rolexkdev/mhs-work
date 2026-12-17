"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { useReturnReview } from "@/modules/tasks/review-hooks";

export function ReturnDialog({
  requestId,
  taskId,
  open,
  onOpenChange,
}: {
  requestId: string | null;
  taskId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const ret = useReturnReview();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open, requestId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!requestId || !taskId || !trimmed || ret.isPending) return;
    ret.mutate(
      { requestId, taskId, reason: trimmed },
      { onSuccess: () => onOpenChange(false) },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Trả lại công việc</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Lý do trả lại <span className="text-destructive">*</span>
            </label>
            <AutoGrowTextarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minRows={3}
              autoFocus
              placeholder="Nêu rõ phần cần chỉnh sửa..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
            <p className="text-[11px] text-muted-foreground">
              Lý do sẽ được đăng thành bình luận và nhắc tên người gửi duyệt.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Huỷ
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={!reason.trim() || ret.isPending}
            >
              {ret.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Trả lại
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
