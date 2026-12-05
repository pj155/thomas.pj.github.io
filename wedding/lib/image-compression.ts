/**
 * Client-side image compression, so guests on 3G upload ~3 MB instead of 8-15 MB
 * and the gallery grid loads ~400 KB thumbnails.
 *
 * Re-encoding also strips EXIF, including GPS (guests' home locations).
 * If the browser cannot decode the file (e.g. HEIC on Chrome/Android), we fall
 * back to uploading the file as-is when it is under MAX_UPLOAD_BYTES.
 */
import {
  MAX_UPLOAD_BYTES,
  ORIGINAL_TARGET_BYTES,
  THUMB_TARGET_BYTES,
  inferImageType,
  isAcceptedImageType,
} from "./upload-limits";

export interface CompressOptions {
  thumbMaxEdge?: number;
  thumbTargetBytes?: number;
  originalMaxEdge?: number;
  originalTargetBytes?: number;
  maxUploadBytes?: number;
}

export interface CompressedImage {
  thumb: Blob;
  original: Blob;
  /** Dimensions of the uploaded original (0 if unknown in fallback mode). */
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  /** True when compression was skipped and the raw file is used. */
  fellBack: boolean;
  reason?: string;
}

export class ImageCompressionError extends Error {
  readonly name = "ImageCompressionError";
  constructor(
    message: string,
    readonly code: "unsupported_type" | "too_large",
  ) {
    super(message);
  }
}

const QUALITY_STEPS = [0.82, 0.74, 0.66, 0.58, 0.5] as const;
const SHRINK_FACTOR = 0.8;
const MAX_SHRINKS = 3;

/** Scale (w,h) to fit a max long edge, never upscaling. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" applies EXIF rotation so portrait phone shots aren't sideways.
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img>, which decodes more formats on some Safari versions */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function canvasToBlob(canvas: AnyCanvas, type: string, quality: number): Promise<Blob | null> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality }).catch(() => null);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

let webpSupported: boolean | undefined;

async function encode(src: Decoded, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // White matte: transparent PNGs would otherwise turn black as JPEG.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(src.source, 0, 0, width, height);

  if (webpSupported !== false) {
    const webp = await canvasToBlob(canvas, "image/webp", quality);
    // Older Safari silently returns PNG for unsupported types.
    webpSupported = webp?.type === "image/webp";
    if (webp && webpSupported) return webp;
  }
  const jpeg = await canvasToBlob(canvas, "image/jpeg", quality);
  if (!jpeg) throw new Error("Canvas encode failed");
  return jpeg;
}

/** Lowers quality, then dimensions, until under targetBytes; returns the smallest seen. */
async function encodeToTarget(
  src: Decoded,
  maxEdge: number,
  targetBytes: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  let { width, height } = fitWithin(src.width, src.height, maxEdge);
  let best: { blob: Blob; width: number; height: number } | undefined;
  for (let shrink = 0; shrink <= MAX_SHRINKS; shrink++) {
    for (const q of QUALITY_STEPS) {
      const blob = await encode(src, width, height, q);
      if (!best || blob.size < best.blob.size) best = { blob, width, height };
      if (blob.size <= targetBytes) return { blob, width, height };
    }
    width = Math.max(1, Math.round(width * SHRINK_FACTOR));
    height = Math.max(1, Math.round(height * SHRINK_FACTOR));
  }
  return best!;
}

export async function compressImage(file: File, opts: CompressOptions = {}): Promise<CompressedImage> {
  const {
    thumbMaxEdge = 1280,
    thumbTargetBytes = THUMB_TARGET_BYTES,
    originalMaxEdge = 2560,
    originalTargetBytes = ORIGINAL_TARGET_BYTES,
    maxUploadBytes = MAX_UPLOAD_BYTES,
  } = opts;

  const type = inferImageType(file);
  if (!isAcceptedImageType(type)) {
    throw new ImageCompressionError(`Unsupported file type: ${type || "unknown"}`, "unsupported_type");
  }

  let decoded: Decoded | undefined;
  try {
    decoded = await decode(file);
    if (!decoded.width || !decoded.height) throw new Error("Image has no dimensions");
    // Original first, then derive the thumbnail from the same decoded bitmap.
    const original = await encodeToTarget(decoded, originalMaxEdge, originalTargetBytes);
    const thumb = await encodeToTarget(decoded, thumbMaxEdge, thumbTargetBytes);
    return {
      original: original.blob,
      width: original.width,
      height: original.height,
      thumb: thumb.blob,
      thumbWidth: thumb.width,
      thumbHeight: thumb.height,
      fellBack: false,
    };
  } catch (err) {
    return rawFallback(file, maxUploadBytes, err);
  } finally {
    decoded?.close();
  }
}

/** Upload the untouched file when we can't process it ourselves. */
export function rawFallback(file: Blob, maxUploadBytes: number, cause: unknown): CompressedImage {
  if (file.size > maxUploadBytes) {
    throw new ImageCompressionError(
      `Photo is ${(file.size / 1048576).toFixed(1)} MB and could not be compressed (limit ${(maxUploadBytes / 1048576).toFixed(0)} MB)`,
      "too_large",
    );
  }
  return {
    thumb: file,
    original: file,
    width: 0,
    height: 0,
    thumbWidth: 0,
    thumbHeight: 0,
    fellBack: true,
    reason: cause instanceof Error ? cause.message : String(cause),
  };
}
