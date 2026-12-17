"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { useCurrentUserId } from "@/modules/auth/use-current-user";
import { useProfiles } from "@/modules/auth/use-profiles";
import { useSendReviewRequest } from "@/modules/tasks/review-hooks";

export function ReviewDialog({
  taskId,
  taskTitle,
  open,
  onOpenChange,
}: {
  taskId: string | null;
  taskTitle?: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { data: profiles = [] } = useProfiles();
  const userId = useCurrentUserId();
  const send = useSendReviewRequest();

  const [reviewerId, setReviewerId] = useState("");
  const [note, setNote] = useState("");

  const candidates = useMemo(
    () => profiles.filter((p) => p.id !== userId),
    [profiles, userId],
  );

  useEffect(() => {
    if (open) {
      setReviewerId("");
      setNote("");
    }
  }, [open, taskId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!taskId || !reviewerId || send.isPending) return;
    send.mutate(
      { taskId, reviewerId, note: note.trim() || null },
      { onSuccess: () => onOpenChange(false) },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Gửi duyệt công việc</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {taskTitle && (
            <p className="line-clamp-2 text-xs text-muted-foreground">
              {taskTitle}
            </p>
          )}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Người duyệt <span className="text-destructive">*</span>
            </label>
            <Select value={reviewerId} onValueChange={setReviewerId}>
              <SelectTrigger>
                <SelectValue placeholder="Chọn người duyệt..." />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name?.trim() || p.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Ghi chú (không bắt buộc)
            </label>
            <AutoGrowTextarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              minRows={2}
              placeholder="Nhắn gì đó cho người duyệt..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" disabled={!reviewerId || send.isPending}>
              {send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Gửi duyệt
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
