import { shrinkImage } from "@/lib/shrink-image";
import type { EmailContentImage } from "./email-format";

// 1.5x the widest display size: sharp enough, and keeps the email and the saved draft small.
const LIMITS = { maxWidth: 1200, maxHeight: 1600, maxPngBytes: 600 * 1024 };

function toDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Shrinks an image file and returns it embedded, ready for the email content.
 * Rejects when the browser cannot read the file (e.g. HEIC).
 */
export async function prepareContentImage(
  file: Blob,
): Promise<EmailContentImage> {
  const { blob, width, height } = await shrinkImage(file, LIMITS);
  return { src: await toDataUri(blob), width, height, size: "m" };
}
