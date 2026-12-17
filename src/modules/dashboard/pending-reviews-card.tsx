"use client";

import { useMemo } from "react";
import { ChevronRight, Eye } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { useMyPendingReviews } from "@/modules/tasks/review-hooks";
import { TaskLink } from "@/modules/dashboard/task-link";
import type { Task, TaskReviewRequest } from "@/types/database";

type PendingItem = {
  request: TaskReviewRequest;
  task: Task;
};

/**
 * Lists tasks with a pending review request assigned to the signed-in user.
 * Renders nothing when there are no pending reviews.
 */
export function PendingReviewsCard({
  tasks,
  nameOf,
  onOpenTask,
}: {
  tasks: Task[];
  nameOf: (id: string | null) => string;
  onOpenTask: (t: Task) => void;
}) {
  const { data: requests = [] } = useMyPendingReviews();

  const items = useMemo<PendingItem[]>(() => {
    const byId = new Map(
      tasks.filter((t) => !t.deleted_at).map((t) => [t.id, t]),
    );
    const out: PendingItem[] = [];
    for (const request of requests) {
      const task = byId.get(request.task_id);
      if (task) out.push({ request, task });
    }
    return out;
  }, [requests, tasks]);

  if (items.length === 0) return null;

  return (
    <Card className="border-amber-300/70 bg-amber-50/40 dark:border-amber-900/70 dark:bg-amber-950/20">
      <CardContent className="space-y-2.5 p-4">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <h2 className="text-sm font-semibold">Chờ tôi duyệt</h2>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            {items.length}
          </span>
        </div>
        <ul className="divide-y rounded-lg border bg-background">
          {items.map(({ request, task }) => (
            <li key={request.id}>
              <TaskLink
                task={task}
                onOpenTask={onOpenTask}
                className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-medium">{task.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {nameOf(request.requester_id) || "Ai đó"} gửi lúc{" "}
                    {formatDateTime(request.created_at)}
                    {task.department && <> · {task.department}</>}
                  </p>
                  {request.note && (
                    <p className="line-clamp-1 text-xs italic text-muted-foreground">
                      “{request.note}”
                    </p>
                  )}
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </TaskLink>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
