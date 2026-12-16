"use client";

import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CircleCheckBig,
  Clock,
  ListPlus,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { dueLabel, formatDate } from "@/lib/format";
import type { PeriodMode } from "@/lib/period";
import { ThroughputChart } from "@/modules/dashboard/charts";
import {
  filterCompleted,
  groupByStatus,
  metricTasks,
  type MetricKey,
  type RateTypeFilter,
} from "@/modules/dashboard/drilldown";
import {
  SERIES,
  completedDate,
  isOnTime,
  isOverdue,
  type Scope,
} from "@/modules/dashboard/metrics";
import { OnTimeBadge, TaskRows } from "@/modules/dashboard/person";
import { TASK_STATUS_META } from "@/modules/tasks/constants";
import {
  DepartmentTaskGroups,
  TaskSheetHeading,
} from "@/modules/tasks/components/department-task-groups";
import type { Task } from "@/types/database";

export const METRIC_TITLE: Record<MetricKey, string> = {
  completed: "Hoàn thành trong kỳ",
  onTimeRate: "Tỷ lệ xong đúng hạn",
  created: "Việc mới giao",
  open: "Đang thực hiện",
  overdue: "Quá hạn",
};

// Same icons as the stat tiles (overview-view.tsx), as solid badges.
// Literal class names so Tailwind can see them.
const METRIC_ICON: Record<MetricKey, { icon: LucideIcon; badge: string }> = {
  completed: { icon: CircleCheckBig, badge: "bg-emerald-500 text-white" },
  onTimeRate: { icon: Clock, badge: "bg-sky-500 text-white" },
  created: { icon: ListPlus, badge: "bg-indigo-500 text-white" },
  open: { icon: Loader2, badge: "bg-blue-500 text-white" },
  overdue: { icon: AlertTriangle, badge: "bg-red-500 text-white" },
};

export function rowMeta(metric: MetricKey): (t: Task) => ReactNode {
  return function renderRowMeta(t) {
    if (metric === "onTimeRate") {
      const doneAt = completedDate(t);
      return (
        <div className="shrink-0 text-right">
          <p className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {doneAt ? formatDate(doneAt.toISOString()) : "—"}
          </p>
          <OnTimeBadge onTime={isOnTime(t)} />
        </div>
      );
    }
    if (metric === "completed") {
      const doneAt = completedDate(t);
      return (
        <span
          className={cn(
            "shrink-0 whitespace-nowrap text-right text-xs",
            doneAt && !isOnTime(t)
              ? "text-amber-600"
              : "text-muted-foreground",
          )}
        >
          {doneAt ? formatDate(doneAt.toISOString()) : "—"}
        </span>
      );
    }
    if (metric === "created") {
      return (
        <span className="shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground">
          {formatDate(t.created_at)}
        </span>
      );
    }
    const late = metric === "overdue" || isOverdue(t);
    return (
      <span
        className={cn(
          "shrink-0 whitespace-nowrap text-right text-xs",
          late ? "font-medium text-red-600" : "text-muted-foreground",
        )}
      >
        {dueLabel(t.due_date, {
          done: t.status === "done" || t.status === "pending",
        }).text}
      </span>
    );
  };
}

export function StatusGroupedTaskRows({
  tasks,
  nameOf,
  onSelect,
  meta,
}: {
  tasks: Task[];
  nameOf: (id: string | null) => string;
  onSelect?: (t: Task) => void;
  meta: (t: Task) => ReactNode;
}) {
  return (
    <div className="space-y-4">
      {groupByStatus(tasks).map((group) => (
        <section key={group.status} className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                TASK_STATUS_META[group.status].dot,
              )}
            />
            <span>{TASK_STATUS_META[group.status].label}</span>
            <span className="tabular-nums">({group.tasks.length})</span>
          </div>
          <TaskRows
            tasks={group.tasks}
            nameOf={nameOf}
            onSelect={onSelect}
            meta={meta}
          />
        </section>
      ))}
    </div>
  );
}

export function MetricSheetBody({
  metric,
  scope,
  periodLabel,
  periodMode,
  department,
  nameOf,
  onSelect,
}: {
  metric: MetricKey;
  scope: Scope;
  periodLabel: string;
  periodMode?: PeriodMode;
  department: string | null;
  nameOf: (id: string | null) => string;
  onSelect?: (t: Task) => void;
}) {
  const [rateType, setRateType] = useState<RateTypeFilter>(null);
  const [selectedBucket, setSelectedBucket] = useState<number | null>(null);

  const tasks = metricTasks(scope, metric);
  const title = METRIC_TITLE[metric];
  const meta = rowMeta(metric);

  const activeBucket =
    selectedBucket !== null && selectedBucket < scope.buckets.length
      ? selectedBucket
      : null;

  const isRate = metric === "onTimeRate";
  const onTimeCount = isRate ? tasks.filter(isOnTime).length : 0;
  const lateCount = isRate ? tasks.length - onTimeCount : 0;
  const rateTasks = isRate
    ? filterCompleted(tasks, scope.buckets, {
        type: rateType,
        bucket: activeBucket,
      })
    : tasks;

  const rateFilterParts = [
    rateType === "onTime" ? "Đúng hạn" : rateType === "late" ? "Trễ hạn" : null,
    activeBucket !== null ? scope.buckets[activeBucket]?.label : null,
  ].filter(Boolean);
  const rateHeading = rateFilterParts.length
    ? `${rateFilterParts.join(" · ")} (${rateTasks.length})`
    : `Tất cả việc hoàn thành (${rateTasks.length})`;

  return (
    <div className="space-y-5 p-5 sm:p-6">
      <TaskSheetHeading
        icon={METRIC_ICON[metric].icon}
        badge={METRIC_ICON[metric].badge}
        title={`${title} (${tasks.length})`}
        description={`${periodLabel}${department ? ` · ${department}` : ""}`}
      />

      {isRate && tasks.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={rateType === "onTime"}
              onClick={() =>
                setRateType((v) => (v === "onTime" ? null : "onTime"))
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted",
                rateType === "onTime"
                  ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                  : "text-muted-foreground",
              )}
            >
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: SERIES.onTime }}
              />
              Đúng hạn ({onTimeCount})
            </button>
            <button
              type="button"
              aria-pressed={rateType === "late"}
              onClick={() => setRateType((v) => (v === "late" ? null : "late"))}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted",
                rateType === "late"
                  ? "border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400"
                  : "text-muted-foreground",
              )}
            >
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: SERIES.late }}
              />
              Trễ hạn ({lateCount})
            </button>
          </div>
          <ThroughputChart
            series={scope.series}
            showCreated={false}
            height={170}
            selected={activeBucket}
            onSelect={setSelectedBucket}
          />
          {periodMode === "all" && (
            <p className="text-[11px] text-muted-foreground">
              Biểu đồ chỉ hiển thị 12 tháng gần nhất; số liệu chú thích và danh
              sách bao gồm toàn bộ việc đã hoàn thành.
            </p>
          )}
        </div>
      )}

      {isRate && tasks.length > 0 ? (
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            {rateHeading}
          </p>
          <DepartmentTaskGroups
            tasks={rateTasks}
            nameOf={nameOf}
            onSelect={onSelect}
            meta={meta}
          />
        </div>
      ) : metric === "open" && tasks.length > 0 ? (
        <StatusGroupedTaskRows
          tasks={tasks}
          nameOf={nameOf}
          onSelect={onSelect}
          meta={meta}
        />
      ) : (
        <DepartmentTaskGroups
          tasks={tasks}
          nameOf={nameOf}
          onSelect={onSelect}
          meta={meta}
        />
      )}
    </div>
  );
}

export function MetricSheet({
  metric,
  scope,
  periodLabel,
  periodMode,
  department,
  nameOf,
  onSelect,
  onClose,
  children,
}: {
  metric: MetricKey | null;
  scope: Scope;
  periodLabel: string;
  periodMode?: PeriodMode;
  department: string | null;
  nameOf: (id: string | null) => string;
  onSelect?: (t: Task) => void;
  onClose: () => void;
  /** Nested overlays (e.g. TaskDetailPanel) rendered inside this dialog's React tree so their close interactions do not dismiss the metric sheet. */
  children?: ReactNode;
}) {
  return (
    <Sheet open={!!metric} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="overflow-y-auto sm:max-w-2xl"
        // Prevent auto-focus from triggering chart tooltips when opened.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {metric && (
          <MetricSheetBody
            metric={metric}
            scope={scope}
            periodLabel={periodLabel}
            periodMode={periodMode}
            department={department}
            nameOf={nameOf}
            onSelect={onSelect}
          />
        )}
        {children}
      </SheetContent>
    </Sheet>
  );
}
