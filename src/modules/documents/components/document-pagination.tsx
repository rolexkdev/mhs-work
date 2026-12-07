"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DOCUMENT_PAGE_SIZES,
  visiblePageNumbers,
  type DocumentPageSize,
} from "@/modules/documents/pagination";

interface DocumentPaginationProps {
  page: number;
  pageSize: DocumentPageSize;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: DocumentPageSize) => void;
}

/** Footer pagination bar for the documents list (desktop table + mobile cards). */
export function DocumentPagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
}: DocumentPaginationProps) {
  if (totalItems === 0) return null;

  const tokens = visiblePageNumbers(page, totalPages);

  return (
    <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground sm:justify-start sm:gap-3">
        <span>
          Hiển thị{" "}
          <span className="font-medium text-foreground">
            {startIndex}–{endIndex}
          </span>{" "}
          / <span className="font-medium text-foreground">{totalItems}</span> hồ
          sơ
        </span>

        <div className="flex items-center gap-1.5">
          <span>Mỗi trang</span>
          <Select
            value={String(pageSize)}
            onValueChange={(v) =>
              onPageSizeChange(Number(v) as DocumentPageSize)
            }
          >
            <SelectTrigger
              aria-label="Số hồ sơ mỗi trang"
              className="h-8 w-[70px] text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {DOCUMENT_PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <nav
        aria-label="Phân trang hồ sơ"
        className="flex items-center justify-center gap-1 sm:justify-end"
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8"
          aria-label="Trang trước"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>

        <span className="px-2 text-xs text-muted-foreground sm:hidden">
          Trang {page} / {totalPages}
        </span>

        <div className="hidden items-center gap-1 sm:flex">
          {tokens.map((token, idx) =>
            token === "ellipsis" ? (
              <span
                key={`ellipsis-${idx}`}
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center text-xs text-muted-foreground"
              >
                …
              </span>
            ) : (
              <Button
                key={token}
                type="button"
                variant={token === page ? "default" : "outline"}
                size="sm"
                className="h-8 min-w-8 px-2 text-xs"
                aria-current={token === page ? "page" : undefined}
                onClick={() => onPageChange(token)}
              >
                {token}
              </Button>
            ),
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8"
          aria-label="Trang sau"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </nav>
    </div>
  );
}
