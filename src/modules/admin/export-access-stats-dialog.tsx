"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PeriodPicker } from "@/components/period-picker";
import { friendlyError } from "@/lib/errors";
import type { Period, PeriodMode } from "@/lib/period";
import type { AccountRow } from "@/modules/admin/constants";
import { exportAccessStats } from "@/modules/admin/export-access-stats";

const MODES: PeriodMode[] = ["month", "quarter", "year", "all"];

/** Picks a month / quarter / year (or everything) and exports access stats. */
export function ExportAccessStatsDialog({
  open,
  onOpenChange,
  accounts,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  accounts: AccountRow[];
}) {
  const [period, setPeriod] = useState<Period>(() => ({
    mode: "month",
    anchor: new Date().toISOString(),
  }));
  const [exporting, setExporting] = useState(false);

  async function handleExport() {
    setExporting(true);
    try {
      await exportAccessStats(accounts, period);
      toast.success("Đã xuất file thống kê truy cập");
      onOpenChange(false);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !exporting && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Xuất thống kê truy cập</DialogTitle>
          <DialogDescription>
            Chọn kỳ thống kê theo tháng, quý, năm hoặc toàn bộ dữ liệu đã ghi
            nhận. File Excel gồm số ngày truy cập, giờ vào và chi tiết từng ngày
            của mỗi tài khoản.
          </DialogDescription>
        </DialogHeader>

        <PeriodPicker value={period} onChange={setPeriod} modes={MODES} />

        <DialogFooter>
          <Button
            variant="outline"
            disabled={exporting}
            onClick={() => onOpenChange(false)}
          >
            Huỷ
          </Button>
          <Button disabled={exporting} onClick={handleExport}>
            <Download className="h-4 w-4" />
            {exporting ? "Đang xuất..." : "Xuất file"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
