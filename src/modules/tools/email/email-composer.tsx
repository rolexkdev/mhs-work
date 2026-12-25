"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmailEditor, type EmailEditorHandle } from "./email-editor";
import {
  clearEmailDraft,
  readEmailDraft,
  writeEmailDraft,
} from "./draft";
import {
  buildParagraphs,
  countMissingFields,
  detectLanguagePair,
  editorHtml,
  emailHtml,
  plainText,
  renderHtml,
  stripPreviewMarkers,
  type EmailBlock,
  type EmailFields,
} from "./email-format";
import { EmailPreview } from "./email-preview";
import { loadEmailImages, type EmailImageDataUris } from "./images";
import {
  EMAIL_IMAGE_FILES,
  EMAIL_LANGUAGE_PAIRS,
  EMAIL_TEMPLATE_LIST,
  getLanguagePair,
  type EmailLanguagePairId,
  type EmailTemplateId,
} from "./templates";

const EMPTY_FIELDS: EmailFields = {
  title: "",
  reason: "",
  recipient: "",
};

async function copyHtmlAndPlain(
  htmlText: string,
  plain: string,
): Promise<boolean> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([htmlText], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
    return true;
  } catch {
    // Fallback for browsers that restrict the async clipboard API.
    let handled = false;
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/html", htmlText);
      e.clipboardData.setData("text/plain", plain);
      handled = true;
    };
    document.addEventListener("copy", onCopy, { once: true });
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    } finally {
      document.removeEventListener("copy", onCopy);
    }
    return ok && handled;
  }
}

export function EmailComposer({ userId }: { userId: string }) {
  const editorRef = useRef<EmailEditorHandle | null>(null);
  const manualPickRef = useRef(false);
  const pairIdRef = useRef<EmailLanguagePairId>("vi");
  const skipNextSaveRef = useRef(false);
  const draftWarnedRef = useRef(false);

  const [hydrated, setHydrated] = useState(false);
  const [templateId, setTemplateId] = useState<EmailTemplateId>("mau-1");
  const [pairId, setPairId] = useState<EmailLanguagePairId>("vi");
  const [fields, setFields] = useState<EmailFields>(EMPTY_FIELDS);
  const [indentAll, setIndentAll] = useState(false);
  const [blocks, setBlocks] = useState<EmailBlock[]>([]);
  const [overrides, setOverrides] = useState<Record<number, boolean>>({});
  const [clearOpen, setClearOpen] = useState(false);

  const [images, setImages] = useState<EmailImageDataUris | null>(null);
  const [imagesLoading, setImagesLoading] = useState(true);
  const [imagesError, setImagesError] = useState(false);

  const fetchImages = useCallback(() => {
    setImagesLoading(true);
    setImagesError(false);
    loadEmailImages()
      .then((loaded) => {
        setImages(loaded);
        setImagesLoading(false);
      })
      .catch(() => {
        setImages(null);
        setImagesLoading(false);
        setImagesError(true);
      });
  }, []);

  useEffect(() => {
    fetchImages();
  }, [fetchImages]);

  // Restore saved draft without triggering the edit handler (preserves overrides and manual language pick).
  useEffect(() => {
    const draft = readEmailDraft(userId);
    if (draft) {
      manualPickRef.current = draft.manualPick;
      pairIdRef.current = draft.pairId;
      setTemplateId(draft.templateId);
      setPairId(draft.pairId);
      setFields(draft.fields);
      setIndentAll(draft.indentAll);
      setBlocks(draft.blocks);
      setOverrides(draft.overrides);
      editorRef.current?.setHtml(draft.contentHtml);
    } else {
      skipNextSaveRef.current = true;
    }
    setHydrated(true);
  }, [userId]);

  // Save synchronously on every change (no debounce, so sign-out cannot be raced by a late save).
  useEffect(() => {
    if (!hydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const saved = writeEmailDraft(userId, {
      templateId,
      pairId,
      manualPick: manualPickRef.current,
      fields,
      indentAll,
      contentHtml: editorHtml(blocks),
      overrides,
    });
    if (!saved && !draftWarnedRef.current) {
      toast.warning(
        "Trình duyệt không lưu được bản nháp này (có thể do nhiều ảnh). Hãy sao chép thư trước khi đóng trang.",
      );
    }
    draftWarnedRef.current = !saved;
  }, [hydrated, userId, templateId, pairId, fields, indentAll, blocks, overrides]);

  const pair = getLanguagePair(pairId);
  const bilingual = pair.languages.length > 1;

  const items = useMemo(
    () => buildParagraphs(blocks, pairId, overrides),
    [blocks, pairId, overrides],
  );

  const previewHtml = useMemo(
    () =>
      emailHtml(
        templateId,
        pairId,
        fields,
        items,
        indentAll,
        images ?? EMAIL_IMAGE_FILES,
      ),
    [templateId, pairId, fields, items, indentAll, images],
  );

  const handleEditorChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const nextBlocks = editor.getBlocks();
    setBlocks(nextBlocks);
    setOverrides({});

    if (editor.isEmpty()) {
      manualPickRef.current = false;
      return;
    }
    if (manualPickRef.current) return;

    const detected = detectLanguagePair(nextBlocks);
    if (detected && detected !== pairIdRef.current) {
      pairIdRef.current = detected;
      setPairId(detected);
      const label = getLanguagePair(detected).label;
      toast.info(
        `Đã tự chọn: ${label} (đổi lại ở ô Ngôn ngữ email nếu chưa đúng).`,
      );
    }
  }, []);

  const handlePairChange = (value: string) => {
    const nextPair = value as EmailLanguagePairId;
    manualPickRef.current = !(editorRef.current?.isEmpty() ?? true);
    pairIdRef.current = nextPair;
    setPairId(nextPair);
    setOverrides({});
  };

  const handleToggleParagraph = useCallback(
    (index: number) => {
      setOverrides((prev) => {
        const current = items[index];
        if (!current) return prev;
        return { ...prev, [index]: current.kind !== "translation" };
      });
    },
    [items],
  );

  const handleCopy = async (whole: boolean) => {
    if (!images) return;
    if (!items.length) {
      toast.error("Chưa có nội dung.");
      return;
    }
    const htmlText = stripPreviewMarkers(
      whole
        ? emailHtml(templateId, pairId, fields, items, indentAll, images)
        : renderHtml(items, indentAll),
    );
    const plain = plainText(items, indentAll);
    const copied = await copyHtmlAndPlain(htmlText, plain);
    if (!copied) {
      toast.error("Không thể sao chép vào bộ nhớ tạm. Vui lòng thử lại.");
      return;
    }

    const missing = whole ? countMissingFields(fields) : 0;
    const msg =
      "Đã sao chép" +
      (whole ? " cả thư" : " nội dung") +
      ". Dán vào Zimbra bằng Ctrl+V." +
      (missing ? ` Còn ${missing} ô chưa điền ở mẫu.` : "");
    toast.success(msg);
  };

  const handleConfirmClear = () => {
    skipNextSaveRef.current = true;
    clearEmailDraft(userId);
    setFields(EMPTY_FIELDS);
    setOverrides({});
    setBlocks([]);
    manualPickRef.current = false;
    editorRef.current?.setHtml("");
    editorRef.current?.focus();
    toast.success("Đã xoá nội dung.");
  };

  const inputLabel = bilingual
    ? "Mỗi đoạn tiếng Việt, xuống dòng là bản dịch của đoạn đó (dán từ Word cũng được)"
    : "Soạn hoặc dán nội dung (dán từ Word cũng được)";

  const placeholder = bilingual
    ? "Căn cứ tình hình thực tế tại lô đất A7-4 thuộc Khu công nghiệp Minh Hưng – Sikico;\n(bản dịch của đoạn trên)"
    : "Căn cứ tình hình thực tế tại lô đất A7-4 thuộc Khu công nghiệp Minh Hưng – Sikico;";

  const copyDisabled = imagesLoading || !images;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Link
            href="/tools"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Công cụ
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
            Soạn email theo mẫu
          </h1>
          <p className="text-sm text-muted-foreground">
            Điền thông tin và nội dung, sao chép cả thư theo mẫu Minh Hưng –
            Sikico rồi dán vào Zimbra.
          </p>
        </div>
      </div>

      {imagesError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Không thể tải đủ ảnh chữ ký của mẫu email. Không thể sao chép khi
              thiếu ảnh.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchImages}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử tải lại ảnh
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(420px,1fr)_minmax(0,934px)]">
        <Card className="min-w-0">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">1. Soạn thư</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="email-template">Mẫu email</Label>
                <Select
                  value={templateId}
                  onValueChange={(v) => setTemplateId(v as EmailTemplateId)}
                >
                  <SelectTrigger id="email-template">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMAIL_TEMPLATE_LIST.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email-pair">Ngôn ngữ email</Label>
                <Select value={pairId} onValueChange={handlePairChange}>
                  <SelectTrigger id="email-pair">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMAIL_LANGUAGE_PAIRS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-title">Tiêu đề</Label>
              <Input
                id="email-title"
                value={fields.title}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="THÔNG BÁO"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-reason">V/v (lý do / trích yếu)</Label>
              <Input
                id="email-reason"
                value={fields.reason}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, reason: e.target.value }))
                }
                placeholder="Tạm ngưng cung cấp nước"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-recipient">Kính gửi</Label>
              <Input
                id="email-recipient"
                value={fields.recipient}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, recipient: e.target.value }))
                }
                placeholder="Quý Khách hàng"
              />
            </div>

            <div className="space-y-1.5">
              <Label id="email-input-label">{inputLabel}</Label>
              <EmailEditor
                ref={editorRef}
                labelledBy="email-input-label"
                placeholder={placeholder}
                onChange={handleEditorChange}
              />
              <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm">
                <Checkbox
                  checked={indentAll}
                  onCheckedChange={(checked) => setIndentAll(checked === true)}
                />
                <span>Thụt đầu dòng mọi đoạn</span>
              </label>
            </div>

            <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
              <li>
                Ô soạn chỉ chứa <strong className="text-foreground">nội dung chính</strong>;
                liên hệ, lời kết và chữ ký đã có trong mẫu, tự thành song ngữ
                theo ngôn ngữ email.
              </li>
              <li>
                Định dạng bằng thanh công cụ phía trên ô soạn, giống khi viết
                mail trong Zimbra. Dán từ Word giữ được in đậm, nghiêng và danh
                sách.
              </li>
              <li>
                Chèn ảnh bằng nút Chèn ảnh, dán (Ctrl+V) hoặc kéo thả vào ô soạn.
                Bấm vào ảnh để đổi cỡ hoặc xoá.
              </li>
              <li>
                Kiểm tra bản xem trước bên phải: chữ{" "}
                <strong style={{ color: "#37050E" }}>đỏ đô</strong> là tiếng
                Việt, chữ <strong style={{ color: "#004AAD" }}>xanh</strong> là
                bản dịch (email song ngữ). Bấm vào một đoạn nếu cần đổi loại.
              </li>
              <li>
                Bấm <strong className="text-foreground">Sao chép cả thư</strong>,
                mở thư mới trong Zimbra (chế độ HTML) và nhấn{" "}
                <strong className="text-foreground">Ctrl+V</strong>. Tiêu đề thư
                (Subject) điền trong Zimbra.
              </li>
            </ol>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">2. Xem trước</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <EmailPreview
              html={previewHtml}
              bilingual={bilingual}
              onToggleParagraph={handleToggleParagraph}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={copyDisabled}
                onClick={() => void handleCopy(true)}
              >
                {imagesLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                Sao chép cả thư
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={copyDisabled}
                onClick={() => void handleCopy(false)}
              >
                <FileText className="h-4 w-4" />
                Chỉ sao chép nội dung
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setClearOpen(true)}
              >
                <Trash2 className="h-4 w-4" />
                Xoá
              </Button>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              Email song ngữ: đoạn tự nhận theo chữ viết: có chữ Hán/Hàn/Nhật là
              bản dịch; tiếng Anh nhận theo việc không có dấu tiếng Việt. Đoạn
              không xác định được (ví dụ chỉ có số) sẽ xen kẽ theo đoạn trước.
            </p>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Xoá toàn bộ nội dung?"
        description="Các ô thông tin, nội dung đang soạn và bản nháp đã lưu sẽ bị xoá."
        confirmLabel="Xoá"
        destructive
        onConfirm={handleConfirmClear}
      />
    </div>
  );
}
