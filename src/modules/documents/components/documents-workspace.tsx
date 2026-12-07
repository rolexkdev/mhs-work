"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { friendlyError } from "@/lib/errors";
import { useCurrentUserId } from "@/modules/auth/use-current-user";
import {
  useCanManageDocuments,
  useDeleteDocument,
  useDocuments,
} from "@/modules/documents/hooks";
import { DocumentFormDialog } from "@/modules/documents/components/document-form-dialog";
import { DocumentListView } from "@/modules/documents/components/document-list-view";
import { DocumentBoardView } from "@/modules/documents/components/document-board-view";
import { DocumentDetailPanel } from "@/modules/documents/components/document-detail-panel";
import { DocumentPagination } from "@/modules/documents/components/document-pagination";
import { DocumentStats } from "@/modules/documents/components/document-stats";
import {
  DEFAULT_DOCUMENT_PAGE_SIZE,
  paginateItems,
  parsePageParam,
  parsePageSizeParam,
  parseStatusParam,
  type DocumentPageSize,
} from "@/modules/documents/pagination";
import { documentStatus } from "@/modules/documents/status";
import { useUiStore, type DocumentView } from "@/store/ui-store";
import type { DocumentWithSteps } from "@/types/database";

/** Update query params in the address bar while keeping other params intact. */
function replaceSearchParams(updates: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(updates)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  window.history.replaceState(
    null,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname,
  );
}

/** Set or clear ?document=<id> and keep any other query params on the page. */
function setDocumentParam(id: string | null) {
  replaceSearchParams({ document: id });
}

/** Sync ?page and ?pageSize in the address bar; omit default values. */
function setPaginationParams(page: number, pageSize: DocumentPageSize) {
  replaceSearchParams({
    page: page > 1 ? String(page) : null,
    pageSize:
      pageSize !== DEFAULT_DOCUMENT_PAGE_SIZE ? String(pageSize) : null,
  });
}

/** Bỏ dấu tiếng Việt để tìm kiếm không phân biệt hoa thường và dấu. */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d");
}

/** Tên hồ sơ, người gửi (tên/email) và phòng ban đang giữ. */
function searchText(doc: DocumentWithSteps): string {
  return normalize(
    [
      doc.name,
      doc.sender?.full_name,
      doc.sender?.email,
      documentStatus(doc).holder,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

/**
 * Trang Hồ sơ: thẻ thống kê, ô tìm kiếm, bộ lọc trạng thái và danh sách.
 * Bộ lọc nằm trong Zustand vì chỉ là UI state; dữ liệu hồ sơ do TanStack Query.
 */
export function DocumentsWorkspace() {
  const { data: documents = [], isLoading, error } = useDocuments();
  const currentUserId = useCurrentUserId();
  const canManage = useCanManageDocuments();
  const deleteDocument = useDeleteDocument();

  const documentStatusFilter = useUiStore((s) => s.documentStatus);
  const setDocumentStatus = useUiStore((s) => s.setDocumentStatus);
  const documentQuery = useUiStore((s) => s.documentQuery);
  const setDocumentQuery = useUiStore((s) => s.setDocumentQuery);
  const documentView = useUiStore((s) => s.documentView);
  const setDocumentView = useUiStore((s) => s.setDocumentView);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentWithSteps | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<DocumentWithSteps | null>(
    null,
  );
  const searchParams = useSearchParams();
  const [page, setPage] = useState(() =>
    parsePageParam(searchParams.get("page")),
  );
  const [pageSize, setPageSize] = useState<DocumentPageSize>(() =>
    parsePageSizeParam(searchParams.get("pageSize")),
  );

  // Sync detail panel, status filter, and pagination when the URL query changes.
  useEffect(() => {
    const id = searchParams.get("document");
    if (id) {
      setDetailId(id);
      setDetailOpen(true);
    }
    setDocumentStatus(parseStatusParam(searchParams.get("status")));
    setPage(parsePageParam(searchParams.get("page")));
    setPageSize(parsePageSizeParam(searchParams.get("pageSize")));
  }, [searchParams, setDocumentStatus]);

  // Lấy lại từ danh sách mỗi lần render để tấm chi tiết luôn hiện dữ liệu mới
  // sau khi query được invalidate.
  const detailDocument = useMemo(
    () => documents.find((doc) => doc.id === detailId) ?? null,
    [documents, detailId],
  );

  // Close the panel and clear ?document=<id> when the open document is gone
  // (deleted, or a link to an unknown id), so the URL never points at it.
  const detailMissing = !isLoading && detailOpen && !detailDocument;
  useEffect(() => {
    if (!detailMissing) return;
    setDetailOpen(false);
    setDetailId(null);
    setDocumentParam(null);
  }, [detailMissing]);

  function openDetail(doc: DocumentWithSteps) {
    setDetailId(doc.id);
    setDetailOpen(true);
    // Put ?document=<id> in the address bar so the link can be copied.
    setDocumentParam(doc.id);
  }
  function handleDetailOpenChange(v: boolean) {
    setDetailOpen(v);
    if (!v) {
      setDetailId(null);
      setDocumentParam(null);
    }
  }

  const filtered = useMemo(() => {
    const query = normalize(documentQuery.trim());
    return documents.filter((doc) => {
      if (
        documentStatusFilter &&
        documentStatus(doc).status !== documentStatusFilter
      ) {
        return false;
      }
      return !query || searchText(doc).includes(query);
    });
  }, [documents, documentStatusFilter, documentQuery]);

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    setPaginationParams(nextPage, pageSize);
  }

  function handlePageSizeChange(nextSize: DocumentPageSize) {
    setPageSize(nextSize);
    setPage(1);
    setPaginationParams(1, nextSize);
  }

  function handleStatusChange(nextStatus: typeof documentStatusFilter) {
    setDocumentStatus(nextStatus);
    setPage(1);
    replaceSearchParams({
      status: nextStatus,
      page: null,
      pageSize:
        pageSize !== DEFAULT_DOCUMENT_PAGE_SIZE ? String(pageSize) : null,
    });
  }

  function handleQueryChange(nextQuery: string) {
    setDocumentQuery(nextQuery);
    setPage(1);
    setPaginationParams(1, pageSize);
  }

  const paginated = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize],
  );

  // Clamp ?page in the URL once data has loaded (e.g. after deleting the last item on a page).
  useEffect(() => {
    if (isLoading || paginated.page === page) return;
    setPage(paginated.page);
    setPaginationParams(paginated.page, pageSize);
  }, [isLoading, page, paginated.page, pageSize]);

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive">
        {friendlyError(error)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[86px] w-full" />
          ))}
        </div>
      ) : (
        <DocumentStats
          documents={documents}
          status={documentStatusFilter}
          onStatusChange={handleStatusChange}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={documentView}
          onValueChange={(v) => setDocumentView(v as DocumentView)}
        >
          <TabsList className="h-9">
            <TabsTrigger value="list" className="px-2.5 sm:px-3">
              <List className="h-4 w-4" />
              Danh sách
            </TabsTrigger>
            <TabsTrigger value="board" className="px-2.5 sm:px-3">
              <LayoutGrid className="h-4 w-4" />
              {/* The full label is too wide for a 360px screen. */}
              <span className="sm:hidden">Theo phòng ban</span>
              <span className="hidden sm:inline">Theo phòng ban đang giữ</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={documentQuery}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder="Tìm theo tên hồ sơ, người gửi hoặc phòng ban đang giữ..."
            className="pl-9"
          />
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> Thêm hồ sơ
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : documents.length === 0 ? (
        <div className="rounded-lg border border-dashed py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Chưa có hồ sơ nào. Bấm Thêm hồ sơ để bắt đầu.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Không có hồ sơ phù hợp.
          </p>
        </div>
      ) : documentView === "list" ? (
        <div className="space-y-3">
          <DocumentListView
            documents={paginated.items}
            currentUserId={currentUserId}
            canManage={canManage}
            onOpen={openDetail}
            onEdit={setEditing}
            onDelete={setPendingDelete}
          />
          <DocumentPagination
            page={paginated.page}
            pageSize={pageSize}
            totalItems={paginated.totalItems}
            totalPages={paginated.totalPages}
            startIndex={paginated.startIndex}
            endIndex={paginated.endIndex}
            onPageChange={handlePageChange}
            onPageSizeChange={handlePageSizeChange}
          />
        </div>
      ) : (
        <DocumentBoardView documents={filtered} onOpen={openDetail} />
      )}

      <DocumentFormDialog open={createOpen} onOpenChange={setCreateOpen} />
      <DocumentFormDialog
        open={!!editing}
        onOpenChange={(v) => !v && setEditing(null)}
        document={editing}
      />
      <DocumentDetailPanel
        document={detailDocument}
        // A link to a deleted or unknown id must not leave an endless spinner.
        open={detailOpen && (isLoading || !!detailDocument)}
        onOpenChange={handleDetailOpenChange}
      />
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(v) => !v && setPendingDelete(null)}
        title="Xoá hồ sơ?"
        description={
          pendingDelete
            ? `"${pendingDelete.name}" sẽ bị xoá vĩnh viễn cùng lộ trình và lịch sử xử lý.`
            : undefined
        }
        confirmLabel="Xoá"
        destructive
        onConfirm={() => {
          if (pendingDelete) deleteDocument.mutate(pendingDelete.id);
        }}
      />
    </div>
  );
}
