"use client";

import { useEffect, useState } from "react";
import { ExternalLink, ImageOff, Loader2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCommentImageUrl,
  type CommentImageDraft,
} from "@/modules/tasks/comment-hooks";
import type { TaskCommentImage } from "@/types/database";

/** Thumbnails of a saved comment; clicking one opens it large. */
export function CommentImages({ images }: { images: TaskCommentImage[] }) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  if (!images.length) return null;

  return (
    <div className="flex flex-wrap gap-2 pt-1.5">
      {images.map((image) => (
        <button
          key={image.path}
          type="button"
          aria-label="Xem ảnh lớn"
          onClick={() => setOpenPath(image.path)}
          // The known size keeps the comments from jumping while images load.
          style={{ aspectRatio: `${image.width} / ${image.height}` }}
          className="h-24 min-w-12 max-w-full cursor-zoom-in overflow-hidden rounded-md border bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <SavedImage path={image.path} className="h-full w-full object-cover" />
        </button>
      ))}
      <Dialog
        open={openPath !== null}
        onOpenChange={(v) => !v && setOpenPath(null)}
      >
        <DialogContent className="max-w-5xl grid-cols-[minmax(0,1fr)]">
          {openPath && <LargeImage path={openPath} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LargeImage({ path }: { path: string }) {
  const { data: url } = useCommentImageUrl(path);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Ảnh trong bình luận</DialogTitle>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Mở trong tab mới
          </a>
        )}
      </DialogHeader>
      <SavedImage
        path={path}
        className="mx-auto max-h-[72dvh] max-w-full object-contain"
      />
    </>
  );
}

function SavedImage({ path, className }: { path: string; className: string }) {
  const { data: url, isError } = useCommentImageUrl(path);
  // Kept per URL, so a renewed one is tried again.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  if (url ? brokenUrl === url : isError) {
    return (
      <span
        title="Không tải được ảnh"
        className="flex h-full min-h-24 items-center justify-center text-muted-foreground"
      >
        <ImageOff className="h-5 w-5" />
        <span className="sr-only">Không tải được ảnh</span>
      </span>
    );
  }
  if (!url) return <ImageSpinner />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="Ảnh trong bình luận"
      loading="lazy"
      onError={() => setBrokenUrl(url)}
      className={className}
    />
  );
}

function ImageSpinner() {
  return (
    <span className="flex h-full items-center justify-center">
      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
    </span>
  );
}

/** Images of a comment being written, each with a remove button. */
export function DraftImages({
  images,
  onRemove,
  disabled,
}: {
  images: CommentImageDraft[];
  onRemove: (key: string) => void;
  disabled?: boolean;
}) {
  if (!images.length) return null;
  return (
    <ul aria-label="Ảnh sẽ gửi" className="flex flex-wrap gap-2 pt-2">
      {images.map((image) => (
        <li
          key={image.key}
          className="relative h-16 w-16 overflow-hidden rounded-md border bg-muted/40"
        >
          {image.saved ? (
            <SavedImage
              path={image.saved.path}
              className="h-full w-full object-cover"
            />
          ) : image.file ? (
            <LocalImage blob={image.file.blob} />
          ) : (
            <ImageSpinner />
          )}
          <button
            type="button"
            aria-label="Bỏ ảnh"
            title="Bỏ ảnh"
            disabled={disabled}
            onClick={() => onRemove(image.key)}
            className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function LocalImage({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);

  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="Ảnh sẽ gửi" className="h-full w-full object-cover" />
  );
}
