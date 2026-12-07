export const DOCUMENT_PAGE_SIZES = [10, 20, 50] as const;
export type DocumentPageSize = (typeof DOCUMENT_PAGE_SIZES)[number];
export const DEFAULT_DOCUMENT_PAGE_SIZE: DocumentPageSize = 20;

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  /** 1-based inclusive start index, or 0 when totalItems is 0. */
  startIndex: number;
  /** 1-based inclusive end index, or 0 when totalItems is 0. */
  endIndex: number;
}

/** Slice a list for the requested page, clamping invalid page/size values. */
export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): PaginatedResult<T> {
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1
      ? Math.floor(pageSize)
      : DEFAULT_DOCUMENT_PAGE_SIZE;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Number.isFinite(page)
    ? Math.min(Math.max(1, Math.floor(page)), totalPages)
    : 1;

  if (totalItems === 0) {
    return {
      items: [],
      page: 1,
      pageSize: safeSize,
      totalItems: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
    };
  }

  const offset = (safePage - 1) * safeSize;
  const pageItems = items.slice(offset, offset + safeSize);

  return {
    items: pageItems,
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + pageItems.length,
  };
}

export type PageToken = number | "ellipsis";

/** Compact page button sequence with ellipsis for long lists. */
export function visiblePageNumbers(
  currentPage: number,
  totalPages: number,
): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (currentPage <= 3) {
    return [1, 2, 3, 4, "ellipsis", totalPages];
  }
  if (currentPage >= totalPages - 2) {
    return [1, "ellipsis", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }
  return [
    1,
    "ellipsis",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis",
    totalPages,
  ];
}
