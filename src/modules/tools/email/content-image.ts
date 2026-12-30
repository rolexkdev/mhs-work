import type { EmailContentImage } from "./email-format";

// 1.5x the widest display size: sharp enough, and keeps the email and the saved draft small.
const MAX_WIDTH = 1200;
const MAX_HEIGHT = 1600;
const MAX_PNG_BYTES = 600 * 1024;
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

function toDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function draw(bitmap: ImageBitmap, background?: string): HTMLCanvasElement {
  const scale = Math.min(
    1,
    MAX_WIDTH / bitmap.width,
    MAX_HEIGHT / bitmap.height,
  );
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
 * Shrinks an image file and returns it embedded, ready for the email content.
 * Screenshots stay PNG so their text is sharp, unless that would be too large.
 * Rejects when the browser cannot read the file (e.g. HEIC).
 */
export async function prepareContentImage(
  file: Blob,
): Promise<EmailContentImage> {
  const bitmap = await createImageBitmap(file);
  try {
    let canvas = draw(bitmap);
    let blob =
      file.type === "image/png" ? await toBlob(canvas, "image/png") : null;
    if (!blob || blob.size > MAX_PNG_BYTES) {
      // JPEG has no transparency; without a background those areas turn black.
      canvas = draw(bitmap, "#FFFFFF");
      blob = await toBlob(canvas, "image/jpeg");
    }
    return {
      src: await toDataUri(blob),
      width: canvas.width,
      height: canvas.height,
      size: "m",
    };
  } finally {
    bitmap.close();
  }
}
