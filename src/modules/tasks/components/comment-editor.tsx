"use client";

import { useRef, useState, type ComponentProps } from "react";
import { ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { shrinkImage } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";
import {
  MAX_COMMENT_IMAGES,
  type CommentImageDraft,
} from "@/modules/tasks/comment-hooks";
import { DraftImages } from "./comment-images";
import { MentionTextarea } from "./mention-textarea";

const IMAGE_LIMITS = {
  maxWidth: 2000,
  maxHeight: 2000,
  maxPngBytes: 1024 * 1024,
  maxGifBytes: 5 * 1024 * 1024,
};

let nextKey = 0;

/** Text or images, and every picked image has been read. */
export function canSendComment(text: string, images: CommentImageDraft[]) {
  return (
    (text.trim() !== "" || images.length > 0) &&
    images.every((i) => i.saved || i.file)
  );
}

/** Finder puts the names of the copied files next to them as text. */
function isFileNames(text: string, files: File[]) {
  const names = new Set(files.map((f) => f.name));
  return text.split(/[\r\n]+/).every((line) => !line || names.has(line));
}

/** Mention box that also takes images: toolbar button, paste and drop. */
export function CommentEditor({
  images,
  onImagesChange,
  ...textarea
}: {
  images: CommentImageDraft[];
  onImagesChange: React.Dispatch<React.SetStateAction<CommentImageDraft[]>>;
} & Omit<ComponentProps<typeof MentionTextarea>, "toolbarEnd">) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  async function addFiles(files: File[]) {
    if (textarea.disabled) return;
    const accepted = files.slice(0, MAX_COMMENT_IMAGES - images.length);
    if (accepted.length < files.length) {
      toast.error(
        `Mỗi bình luận tối đa ${MAX_COMMENT_IMAGES} ảnh, đã bỏ bớt ${files.length - accepted.length} ảnh.`,
      );
    }
    const added = accepted.map((source) => ({
      key: `new-${nextKey++}`,
      source,
    }));
    onImagesChange((prev) => [...prev, ...added.map(({ key }) => ({ key }))]);

    const largeGifs = accepted.filter(
      (f) => f.type === "image/gif" && f.size > IMAGE_LIMITS.maxGifBytes,
    );
    if (largeGifs.length) {
      toast.warning(
        `${largeGifs.map((f) => f.name).join(", ")} nặng hơn 5 MB nên chỉ gửi được ảnh tĩnh.`,
      );
    }

    const unreadable: string[] = [];
    await Promise.all(
      added.map(async ({ key, source }) => {
        try {
          const file = await shrinkImage(source, IMAGE_LIMITS);
          onImagesChange((prev) =>
            prev.map((i) => (i.key === key ? { key, file } : i)),
          );
        } catch {
          unreadable.push(source.name);
          onImagesChange((prev) => prev.filter((i) => i.key !== key));
        }
      }),
    );
    if (unreadable.length) {
      toast.error(
        `Không đọc được ${unreadable.join(", ")}. Hãy dùng ảnh JPG hoặc PNG.`,
      );
    }
  }

  return (
    <div
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files);
        if (!files.length) return;
        // Excel and Word put a picture next to the text: keep the text.
        if (!isFileNames(e.clipboardData.getData("text/plain"), files)) return;
        e.preventDefault();
        void addFiles(files);
      }}
      onDragOver={(e) => {
        if (textarea.disabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        setDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (textarea.disabled || !files.length) return;
        e.preventDefault();
        void addFiles(files);
      }}
    >
      <MentionTextarea
        {...textarea}
        className={cn(
          textarea.className,
          dragging && "border-primary bg-primary/5 ring-1 ring-primary",
        )}
        toolbarEnd={
          <button
            type="button"
            title="Thêm ảnh (có thể dán hoặc kéo thả)"
            aria-label="Thêm ảnh"
            disabled={textarea.disabled}
            onClick={() => inputRef.current?.click()}
            className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none"
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void addFiles(files);
        }}
      />
      <DraftImages
        images={images}
        disabled={textarea.disabled}
        onRemove={(key) =>
          onImagesChange((prev) => prev.filter((i) => i.key !== key))
        }
      />
    </div>
  );
}
