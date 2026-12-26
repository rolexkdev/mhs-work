"use client";

import { useRef, useState } from "react";
import { Copy, Eye, FileUp, Pencil } from "lucide-react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/errors";
import { MarkdownView } from "@/components/markdown-view";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MINUTES_PROMPT } from "@/modules/meetings/minutes-prompt";
import {
  looksLikeMinutesDocument,
  parseMarkdown,
  parseMinutesFile,
  type ParsedMinutes,
} from "@/modules/meetings/parse-minutes";

/** Meeting content: typed, pasted as Markdown, or read from a Word/Markdown file. */
export function MinutesField({
  value,
  onChange,
  onImported,
}: {
  value: string;
  onChange: (text: string) => void;
  onImported: (parsed: ParsedMinutes) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState(false);
  /** Imported minutes waiting for confirmation to replace the current text. */
  const [replacement, setReplacement] = useState<ParsedMinutes | null>(null);

  function apply(parsed: ParsedMinutes) {
    onChange(parsed.text);
    onImported(parsed);
    setPreview(true);
  }

  async function handleFile(file: File) {
    setReading(true);
    try {
      const parsed = await parseMinutesFile(file);
      if (value.trim() && value.trim() !== parsed.text) setReplacement(parsed);
      else apply(parsed);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setReading(false);
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = e.clipboardData.getData("text/plain");
    const { selectionStart, selectionEnd } = e.currentTarget;
    const replacesAll =
      !value.trim() || (selectionStart === 0 && selectionEnd === value.length);
    if (!replacesAll || !looksLikeMinutesDocument(pasted)) return;
    const parsed = parseMarkdown(pasted);
    if (!parsed.text) return;
    e.preventDefault();
    apply(parsed);
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(MINUTES_PROMPT);
      toast.success("Đã copy prompt, dán vào Claude/ChatGPT kèm file Word");
    } catch {
      toast.error("Không copy được prompt");
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="m-desc">Nội dung họp</Label>
        <div className="flex flex-wrap gap-2">
          {value.trim() && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setPreview((v) => !v)}
            >
              {preview ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {preview ? "Sửa nội dung" : "Xem trước"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={reading}
            onClick={() => fileRef.current?.click()}
          >
            <FileUp className="h-4 w-4" />
            {reading ? "Đang đọc..." : "Nhập từ file Word / Markdown"}
          </Button>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".docx,.md,.markdown,.txt"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />

      {preview && value.trim() ? (
        <div className="max-h-[45vh] overflow-y-auto rounded-md border px-3 py-2">
          <MarkdownView source={value} />
        </div>
      ) : (
        <Textarea
          id="m-desc"
          value={value}
          onChange={(e) => {
            setPreview(false);
            onChange(e.target.value);
          }}
          onPaste={handlePaste}
          placeholder="Gõ nội dung, dán markdown, hoặc nhập từ file biên bản. Có thể để trống."
          className="min-h-[180px]"
        />
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>Muốn AI tóm tắt biên bản: gửi prompt mẫu kèm file Word, rồi dán kết quả vào ô trên.</span>
        <button
          type="button"
          onClick={copyPrompt}
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <Copy className="h-3 w-3" /> Copy prompt mẫu
        </button>
        <a
          href="/mau-bien-ban-giao-ban.md"
          download
          className="font-medium text-primary hover:underline"
        >
          Tải file mẫu .md
        </a>
      </div>

      <ConfirmDialog
        open={!!replacement}
        onOpenChange={(open) => !open && setReplacement(null)}
        title="Thay nội dung họp hiện tại?"
        description="Nội dung đang có trong ô sẽ được thay bằng nội dung đọc từ file. Chỉ lưu lại khi bạn bấm Lưu hoặc Tạo."
        confirmLabel="Thay nội dung"
        onConfirm={() => {
          if (replacement) apply(replacement);
          setReplacement(null);
        }}
      />
    </div>
  );
}
