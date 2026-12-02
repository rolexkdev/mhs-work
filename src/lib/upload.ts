/** Supabase Free plan rejects uploads larger than 50 MB. */
export const MAX_UPLOAD_MB = 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/**
 * Returns a user-facing error when the file is over the upload limit, so it is
 * rejected before sending the bytes instead of failing after a long upload.
 */
export function fileSizeError(file: File): string | null {
  if (file.size <= MAX_UPLOAD_BYTES) return null;
  const mb = (file.size / 1024 / 1024).toFixed(1);
  return `Tệp "${file.name}" nặng ${mb} MB, vượt giới hạn ${MAX_UPLOAD_MB} MB.`;
}
