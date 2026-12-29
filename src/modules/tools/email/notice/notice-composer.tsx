"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Copy,
  Download,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { copyHtmlAndPlain } from "../clipboard";
import { NoticeCard } from "./notice-card";
import { readNoticeDraft, writeNoticeDraft, type NoticeEdits } from "./notice-draft";
import { countBlanks, noticeLetterHtml, noticePlainText } from "./notice-html";
import {
  loadNoticeAssets,
  NOTICE_HEADER_URL,
  NOTICE_LOGO_URL,
  renderNoticeImage,
  type NoticeAssets,
  type NoticeImage,
} from "./notice-image";
import {
  getNoticeTemplate,
  getNoticeTranslations,
  NOTICE_LANGUAGES,
  NOTICE_TEMPLATES,
  NOTICE_THEMES,
  type NoticeCell,
  type NoticeContent,
  type NoticeId,
  type NoticeLanguagesId,
  type NoticeTable,
  type NoticeTheme,
} from "./templates";

/** Returns a copy of the content with the text at a card path (e.g. "blocks.1.rows.0.1.en") replaced. */
function withText(content: NoticeContent, path: string, html: string): NoticeContent {
  const next = structuredClone(content);
  const keys = path.split(".");
  const last = keys.pop()!;
  let target = next as unknown as Record<string, unknown>;
  for (const key of keys) target = target[key] as Record<string, unknown>;
  target[last] = html;
  return next;
}

/** The table that rows are added to: the list when there is one, otherwise the details. */
function mainTable(content: NoticeContent): NoticeTable | undefined {
  const tables = content.blocks.filter((block) => block.type === "table");
  return tables.find((table) => table.kind === "list") ?? tables[0];
}

function blankCell(cell: NoticeCell): NoticeCell {
  return typeof cell === "string" ? "[…]" : { vi: "[…]", en: "[…]", zh: "[…]" };
}

export function NoticeComposer({ userId }: { userId: string }) {
  const [hydrated, setHydrated] = useState(false);
  const [id, setId] = useState<NoticeId>(NOTICE_TEMPLATES[0].id);
  const [languagesId, setLanguagesId] = useState<NoticeLanguagesId>("vi-en-zh");
  const [theme, setTheme] = useState<NoticeTheme>("green");
  const [edits, setEdits] = useState<NoticeEdits>({});
  const [revision, setRevision] = useState(0);
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState<"copy" | "download" | null>(null);
  const draftWarnedRef = useRef(false);

  const [assets, setAssets] = useState<NoticeAssets | null>(null);
  const [assetsError, setAssetsError] = useState(false);

  const fetchAssets = useCallback(() => {
    setAssetsError(false);
    loadNoticeAssets()
      .then(setAssets)
      .catch(() => setAssetsError(true));
  }, []);

  useEffect(() => {
    fetchAssets();
  }, [fetchAssets]);

  useEffect(() => {
    const draft = readNoticeDraft(userId);
    if (draft) {
      setId(draft.id);
      setLanguagesId(draft.languagesId);
      setTheme(draft.theme);
      setEdits(draft.edits);
      setRevision((n) => n + 1);
    }
    setHydrated(true);
  }, [userId]);

  // Saved on every change, like the letter draft, so sign-out cannot be raced by a late save.
  useEffect(() => {
    if (!hydrated) return;
    const saved = writeNoticeDraft(userId, { id, languagesId, theme, edits });
    if (!saved && !draftWarnedRef.current) {
      toast.warning(
        "Trình duyệt không lưu được bản nháp này. Hãy sao chép thông báo trước khi đóng trang.",
      );
    }
    draftWarnedRef.current = !saved;
  }, [hydrated, userId, id, languagesId, theme, edits]);

  const translations = getNoticeTranslations(languagesId);
  const content = edits[id] ?? getNoticeTemplate(id).content;
  const rowCount = mainTable(content)?.rows.length ?? 0;

  const handleEdit = (path: string, html: string) => {
    setEdits((prev) => ({
      ...prev,
      [id]: withText(prev[id] ?? getNoticeTemplate(id).content, path, html),
    }));
  };

  const changeRows = (change: (rows: NoticeCell[][]) => void) => {
    const next = structuredClone(content);
    const table = mainTable(next);
    if (!table) return;
    change(table.rows);
    setEdits((prev) => ({ ...prev, [id]: next }));
    setRevision((n) => n + 1);
  };

  const handleReset = () => {
    setEdits((prev) => ({ ...prev, [id]: undefined }));
    setRevision((n) => n + 1);
    toast.success("Đã khôi phục nội dung mẫu.");
  };

  const run = async (
    task: "copy" | "download",
    finish: (image: NoticeImage) => Promise<string | null>,
  ) => {
    if (!assets || busy) return;
    setBusy(task);
    try {
      const image = await renderNoticeImage({ id, content, theme, translations }, assets);
      const done = await finish(image);
      if (!done) return;
      const blanks = countBlanks(content, translations);
      if (blanks) {
        toast.warning(`${done} Còn ${blanks} chỗ [trong ngoặc vuông] chưa điền.`);
      } else {
        toast.success(done);
      }
    } catch (err) {
      console.error(err);
      toast.error("Không tạo được ảnh thông báo. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = () =>
    run("copy", async (image) => {
      const copied = await copyHtmlAndPlain(
        noticeLetterHtml(image, content, translations),
        noticePlainText(content, translations),
      );
      if (copied) {
        return `Đã sao chép cả thư (ảnh ${image.kb} KB). Dán vào Zimbra bằng Ctrl+V.`;
      }
      toast.error("Không thể sao chép vào bộ nhớ tạm. Hãy dùng nút Tải ảnh.");
      return null;
    });

  const handleDownload = () =>
    run("download", async (image) => {
      const link = document.createElement("a");
      link.href = image.uri;
      link.download = `${id}.jpg`;
      link.click();
      return `Đã tải ảnh (${image.kb} KB).`;
    });

  const outputDisabled = !assets || busy !== null;

  return (
    <div className="space-y-4">
      {assetsError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Không thể tải đủ ảnh và phông chữ của thông báo. Chưa thể sao chép hoặc tải ảnh.
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={fetchAssets}>
            <RefreshCw className="h-3.5 w-3.5" />
            Thử tải lại
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(280px,360px)_minmax(0,950px)]">
        <Card className="min-w-0">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">1. Chọn mẫu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="notice-template">Loại thông báo</Label>
              <Select value={id} onValueChange={(v) => setId(v as NoticeId)}>
                <SelectTrigger id="notice-template">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NOTICE_TEMPLATES.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notice-languages">Ngôn ngữ</Label>
              <Select
                value={languagesId}
                onValueChange={(v) => setLanguagesId(v as NoticeLanguagesId)}
              >
                <SelectTrigger id="notice-languages">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NOTICE_LANGUAGES.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notice-theme">Màu nền</Label>
              <Select value={theme} onValueChange={(v) => setTheme(v as NoticeTheme)}>
                <SelectTrigger id="notice-theme">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NOTICE_THEMES.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  changeRows((rows) => rows.push(rows[rows.length - 1].map(blankCell)))
                }
              >
                <Plus className="h-4 w-4" />
                Thêm dòng bảng
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rowCount <= 1}
                onClick={() => changeRows((rows) => rows.pop())}
              >
                <Minus className="h-4 w-4" />
                Bớt dòng bảng
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!edits[id]}
                onClick={() => setResetOpen(true)}
              >
                <RotateCcw className="h-4 w-4" />
                Khôi phục nội dung mẫu
              </Button>
            </div>

            <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
              <li>
                Bấm thẳng vào chữ trên thông báo để sửa. Điền hết các chỗ{" "}
                <strong className="text-foreground">[trong ngoặc vuông]</strong>.
              </li>
              <li>
                Ngày, giờ và mức phí chỉ nhập một lần, dùng chung cho mọi ngôn ngữ. Phần chữ khác
                phải tự sửa bản dịch khi đổi bản tiếng Việt.
              </li>
              <li>
                Xoá hết chữ của một đoạn thì đoạn đó không có trong ảnh.
              </li>
              <li>
                Bấm <strong className="text-foreground">Sao chép cả thư</strong>, mở thư mới trong
                Zimbra (chế độ HTML) và nhấn <strong className="text-foreground">Ctrl+V</strong>.
                Tiêu đề thư (Subject) điền trong Zimbra.
              </li>
            </ol>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">2. Sửa và xem trước</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" disabled={outputDisabled} onClick={() => void handleCopy()}>
                {busy === "copy" || (!assets && !assetsError) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                Sao chép cả thư
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={outputDisabled}
                onClick={() => void handleDownload()}
              >
                {busy === "download" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Tải ảnh
              </Button>
            </div>

            <NoticeCard
              id={id}
              content={content}
              theme={theme}
              translations={translations}
              header={NOTICE_HEADER_URL}
              logo={NOTICE_LOGO_URL}
              revision={revision}
              onEdit={handleEdit}
            />
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Khôi phục nội dung mẫu?"
        description="Nội dung đã sửa của loại thông báo này sẽ bị xoá. Các loại khác không đổi."
        confirmLabel="Khôi phục"
        destructive
        onConfirm={handleReset}
      />
    </div>
  );
}
