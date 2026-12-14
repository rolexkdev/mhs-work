"use client";

import { useMemo, useState } from "react";
import {
  Download,
  Eye,
  FileCheck,
  History,
  KeyRound,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Unlock,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime, initials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABEL, type AccountRow } from "@/modules/admin/constants";
import {
  DEPARTMENTS,
  TAG_COLOR_CLASS,
  colorOf,
} from "@/modules/tasks/constants";
import {
  useAccounts,
  useDeleteAccount,
  useSetAccountLocked,
} from "@/modules/admin/hooks";
import { AccountFormDialog } from "@/modules/admin/account-form-dialog";
import { BulkCreateDialog } from "@/modules/admin/bulk-create-dialog";
import { ResetPasswordDialog } from "@/modules/admin/reset-password-dialog";
import { AccountActivitySheet } from "@/modules/admin/account-activity-sheet";
import { ExportAccessStatsDialog } from "@/modules/admin/export-access-stats-dialog";

const ROLE_BADGE: Record<AccountRow["role"], string> = {
  admin: "border-amber-200 bg-amber-50 text-amber-700",
  leader: "border-blue-200 bg-blue-50 text-blue-700",
  member: "border-slate-200 bg-slate-50 text-slate-600",
};

/** Document manager flag (0032), shown next to the role. */
function DocManagerBadge() {
  return (
    <Badge
      variant="outline"
      className="gap-1 border-violet-200 bg-violet-50 text-violet-700"
    >
      <FileCheck className="h-3 w-3" />
      Quản lý hồ sơ
    </Badge>
  );
}

/** Supervisor flag (0033): notified about every department's tasks. */
function WatchAllBadge() {
  return (
    <Badge
      variant="outline"
      className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700"
    >
      <Eye className="h-3 w-3" />
      Theo dõi tất cả
    </Badge>
  );
}

function DepartmentPill({ department }: { department: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
        TAG_COLOR_CLASS[colorOf(DEPARTMENTS, department)],
      )}
    >
      {department}
    </span>
  );
}

function isLocked(account: AccountRow): boolean {
  if (!account.bannedUntil) return false;
  return new Date(account.bannedUntil) > new Date();
}

export function AccountsManager({ currentUserId }: { currentUserId: string }) {
  const { data: accounts = [], isLoading, error, warning } = useAccounts();
  const setLocked = useSetAccountLocked();
  const deleteAccount = useDeleteAccount();

  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [resetting, setResetting] = useState<AccountRow | null>(null);
  const [deleting, setDeleting] = useState<AccountRow | null>(null);
  const [viewing, setViewing] = useState<AccountRow | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.email.toLowerCase().includes(q) ||
        (a.fullName ?? "").toLowerCase().includes(q) ||
        (a.department ?? "").toLowerCase().includes(q),
    );
  }, [accounts, search]);

  const adminCount = accounts.filter((a) => a.role === "admin").length;

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive">
        {(error as Error).message}
      </div>
    );
  }

  /** Menu thao tác — dùng chung cho bảng (máy tính) và thẻ (điện thoại). */
  const accountActions = (
    account: AccountRow,
    isSelf: boolean,
    locked: boolean,
  ) => (
    // Rows open the activity history on click; keep menu clicks (including
    // the portaled menu items, which bubble through React) out of that.
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setViewing(account)}>
            <History className="h-4 w-4" /> Xem lịch sử hoạt động
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setEditing(account);
              setFormOpen(true);
            }}
          >
            <Pencil className="h-4 w-4" /> Sửa thông tin
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setResetting(account)}>
            <KeyRound className="h-4 w-4" /> Đặt lại mật khẩu
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={isSelf || setLocked.isPending}
            onClick={() =>
              setLocked.mutate({ userId: account.id, locked: !locked })
            }
          >
            {locked ? (
              <>
                <Unlock className="h-4 w-4" /> Mở khoá đăng nhập
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" /> Khoá đăng nhập
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isSelf}
            className="text-destructive focus:text-destructive"
            onClick={() => setDeleting(account)}
          >
            <Trash2 className="h-4 w-4" /> Xoá tài khoản
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div className="space-y-4">
      {warning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
          {warning}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên, email hoặc phòng ban..."
            className="pl-9"
          />
        </div>
        <Button
          variant="outline"
          className="flex-1 sm:flex-none"
          disabled={isLoading || accounts.length === 0}
          onClick={() => setExportOpen(true)}
        >
          <Download className="h-4 w-4" /> Xuất thống kê truy cập
        </Button>
        <Button
          variant="outline"
          className="flex-1 sm:flex-none"
          onClick={() => setBulkOpen(true)}
        >
          <Users className="h-4 w-4" /> Tạo hàng loạt
        </Button>
        <Button
          className="flex-1 sm:flex-none"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" /> Tạo tài khoản
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {accounts.length} tài khoản · {adminCount} quản trị
        {search && ` · đang lọc ${filtered.length}`}
      </p>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : (
        <>
          {/* ── Điện thoại: mỗi tài khoản là một thẻ ── */}
          <div className="divide-y rounded-lg border bg-background md:hidden">
            {filtered.map((account) => {
              const locked = isLocked(account);
              const isSelf = account.id === currentUserId;
              const displayName = account.fullName ?? account.email;
              return (
                <div
                  key={account.id}
                  onClick={() => setViewing(account)}
                  className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/30"
                >
                  <Avatar className="h-9 w-9 shrink-0">
                    {account.avatarUrl && (
                      <AvatarImage src={account.avatarUrl} alt={displayName} />
                    )}
                    <AvatarFallback className="text-xs">
                      {initials(displayName)}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium leading-tight">
                      <span className="truncate">{displayName}</span>
                      {isSelf && (
                        <span className="text-xs font-normal text-muted-foreground">
                          (bạn)
                        </span>
                      )}
                      {locked && (
                        <Badge
                          variant="outline"
                          className="border-destructive/40 text-destructive"
                        >
                          Đã khoá
                        </Badge>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {account.email}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span
                        className={cn(
                          "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
                          ROLE_BADGE[account.role],
                        )}
                      >
                        {ROLE_LABEL[account.role]}
                      </span>
                      {account.department && (
                        <DepartmentPill department={account.department} />
                      )}
                      {account.isDocManager && <DocManagerBadge />}
                      {account.watchAllTasks && <WatchAllBadge />}
                      <span className="text-xs text-muted-foreground">
                        {account.lastSignInAt
                          ? `Đăng nhập ${formatDateTime(account.lastSignInAt)}`
                          : "Chưa đăng nhập lần nào"}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {accountActions(account, isSelf, locked)}
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                Không tìm thấy tài khoản nào khớp &ldquo;{search}&rdquo;.
              </p>
            )}
          </div>

          {/* ── Máy tính: bảng đầy đủ ── */}
          <div className="hidden overflow-x-auto rounded-lg border bg-background md:block">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">
                    Nhân viên
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium">Vai trò</th>
                  <th className="px-4 py-2.5 text-left font-medium">
                    Phòng ban
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium">
                    Đăng nhập gần nhất
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium">
                    Ngày tạo
                  </th>
                  <th className="w-12 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((account) => {
                  const locked = isLocked(account);
                  const isSelf = account.id === currentUserId;
                  const displayName = account.fullName ?? account.email;

                  return (
                    <tr
                      key={account.id}
                      onClick={() => setViewing(account)}
                      title="Bấm để xem lịch sử hoạt động"
                      className="cursor-pointer border-b last:border-0 hover:bg-muted/30"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            {account.avatarUrl && (
                              <AvatarImage
                                src={account.avatarUrl}
                                alt={displayName}
                              />
                            )}
                            <AvatarFallback className="text-xs">
                              {initials(displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 truncate font-medium">
                              {displayName}
                              {isSelf && (
                                <span className="text-xs font-normal text-muted-foreground">
                                  (bạn)
                                </span>
                              )}
                              {locked && (
                                <Badge
                                  variant="outline"
                                  className="border-destructive/40 text-destructive"
                                >
                                  Đã khoá
                                </Badge>
                              )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {account.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
                              ROLE_BADGE[account.role],
                            )}
                          >
                            {ROLE_LABEL[account.role]}
                          </span>
                          {account.isDocManager && <DocManagerBadge />}
                          {account.watchAllTasks && <WatchAllBadge />}
                        </div>
                      </td>

                      <td className="px-4 py-2.5">
                        {account.department ? (
                          <DepartmentPill department={account.department} />
                        ) : (
                          <span className="text-xs italic text-muted-foreground">
                            Chưa có
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-2.5 text-muted-foreground">
                        {account.lastSignInAt ? (
                          formatDateTime(account.lastSignInAt)
                        ) : (
                          <span className="text-xs italic">
                            Chưa đăng nhập lần nào
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-2.5 text-muted-foreground">
                        {formatDate(account.createdAt)}
                      </td>

                      <td className="px-4 py-2.5">
                        {accountActions(account, isSelf, locked)}
                      </td>
                    </tr>
                  );
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-muted-foreground"
                    >
                      Không tìm thấy tài khoản nào khớp &ldquo;{search}&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AccountFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        account={editing}
      />
      <BulkCreateDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <ExportAccessStatsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        accounts={accounts}
      />
      <ResetPasswordDialog
        open={!!resetting}
        onOpenChange={(v) => !v && setResetting(null)}
        account={resetting}
      />
      <AccountActivitySheet
        account={viewing}
        onOpenChange={(v) => !v && setViewing(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        title="Xoá tài khoản?"
        description={`Xoá vĩnh viễn ${deleting?.fullName ?? deleting?.email}. Nếu nhân viên này đã tạo công việc hay bình luận thì hệ thống sẽ chặn để giữ nguyên dữ liệu — khi đó hãy dùng "Khoá đăng nhập".`}
        confirmLabel="Xoá"
        destructive
        onConfirm={() => deleting && deleteAccount.mutate(deleting.id)}
      />
    </div>
  );
}
