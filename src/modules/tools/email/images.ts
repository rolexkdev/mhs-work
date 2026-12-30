import { EMAIL_IMAGE_FILES, type EmailImageId } from "./templates";

export type EmailImageDataUris = Record<EmailImageId, string>;

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
};

let cachedPromise: Promise<EmailImageDataUris> | null = null;

function mimeForUrl(url: string): string {
  const ext = url.slice(url.lastIndexOf(".")).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(""));
}

export async function fetchDataUri(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url} (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  return `data:${mimeForUrl(url)};base64,${bufferToBase64(buffer)}`;
}

/**
 * Loads the template images once as data URIs for clipboard copy.
 * A failed load clears the cache so a retry fetches them again.
 */
export function loadEmailImages(): Promise<EmailImageDataUris> {
  if (!cachedPromise) {
    const entries = Object.entries(EMAIL_IMAGE_FILES) as [
      EmailImageId,
      string,
    ][];
    cachedPromise = Promise.all(
      entries.map(async ([id, url]) => [id, await fetchDataUri(url)] as const),
    )
      .then((pairs) => Object.fromEntries(pairs) as EmailImageDataUris)
      .catch((err) => {
        cachedPromise = null;
        throw err;
      });
  }
  return cachedPromise;
}

export function resetEmailImageCache(): void {
  cachedPromise = null;
}
