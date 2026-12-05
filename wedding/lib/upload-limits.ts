/** Shared by the client compressor and the /api/upload-url validator (Prompt 2). */
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif",
] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

/** Hard ceiling for any single object we accept (raw fallback included). */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const THUMB_TARGET_BYTES = 400 * 1024;
/** Server-side cap for a thumbnail upload (compressed thumbs target ~400 KB). */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;
export const ORIGINAL_TARGET_BYTES = 3 * 1024 * 1024;

export function isAcceptedImageType(mime: string | null | undefined): mime is AcceptedImageType {
  return typeof mime === "string" && (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(mime.toLowerCase());
}

/** Some Android pickers report "" for HEIC; infer from the extension. */
export function inferImageType(file: { type: string; name: string }): string {
  if (file.type) return file.type.toLowerCase();
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    avif: "image/avif", gif: "image/gif", heic: "image/heic", heif: "image/heif",
  };
  return byExt[ext] ?? "";
}
