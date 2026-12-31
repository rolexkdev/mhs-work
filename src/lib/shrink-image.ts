export type ShrunkImage = { blob: Blob; width: number; height: number };

export type ShrinkLimits = {
  maxWidth: number;
  maxHeight: number;
  /** A PNG over this size is stored as JPEG instead. */
  maxPngBytes: number;
  /** A GIF up to this size is kept as it is, so it stays animated. */
  maxGifBytes?: number;
};

const JPEG_QUALITY = 0.85;

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Cannot encode image"))),
      type,
      JPEG_QUALITY,
    );
  });
}

function draw(
  bitmap: ImageBitmap,
  { maxWidth, maxHeight }: ShrinkLimits,
  background?: string,
): HTMLCanvasElement {
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Shrinks an image file to PNG or JPEG. Screenshots stay PNG so their text is
 * sharp, unless that would be too large.
 * Rejects when the browser cannot read the file (e.g. HEIC).
 */
export async function shrinkImage(
  file: Blob,
  limits: ShrinkLimits,
): Promise<ShrunkImage> {
  const bitmap = await createImageBitmap(file);
  try {
    if (file.type === "image/gif" && file.size <= (limits.maxGifBytes ?? 0)) {
      return { blob: file, width: bitmap.width, height: bitmap.height };
    }
    let canvas = draw(bitmap, limits);
    let blob =
      file.type === "image/png" ? await toBlob(canvas, "image/png") : null;
    if (!blob || blob.size > limits.maxPngBytes) {
      // JPEG has no transparency; without a background those areas turn black.
      canvas = draw(bitmap, limits, "#FFFFFF");
      blob = await toBlob(canvas, "image/jpeg");
    }
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}
