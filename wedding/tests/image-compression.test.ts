import { describe, expect, it } from "vitest";
import { ImageCompressionError, compressImage, fitWithin, rawFallback } from "@/lib/image-compression";
import { inferImageType, isAcceptedImageType, MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

describe("image compression helpers", () => {
  it("fits within the long edge without upscaling", () => {
    expect(fitWithin(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3000, 4000, 1280)).toEqual({ width: 960, height: 1280 });
    expect(fitWithin(800, 600, 1280)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 600, 1280)).toEqual({ width: 0, height: 0 });
  });
  it("accepts phone formats and infers HEIC from the extension", () => {
    expect(inferImageType({ type: "", name: "IMG_0001.HEIC" })).toBe("image/heic");
    expect(isAcceptedImageType("image/heic")).toBe(true);
    expect(isAcceptedImageType("image/svg+xml")).toBe(false); // SVG can carry script
    expect(isAcceptedImageType("text/html")).toBe(false);
  });
  it("rejects unsupported types before decoding", async () => {
    const f = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    await expect(compressImage(f)).rejects.toMatchObject({ code: "unsupported_type" });
  });
  it("falls back to the raw file when decoding is impossible (no canvas here, like HEIC on Chrome)", async () => {
    const f = new File([new Uint8Array(1024)], "IMG.heic", { type: "image/heic" });
    const out = await compressImage(f);
    expect(out.fellBack).toBe(true);
    expect(out.original).toBe(f);
  });
  it("refuses the raw fallback above the upload limit", () => {
    const big = { size: MAX_UPLOAD_BYTES + 1 } as Blob;
    expect(() => rawFallback(big, MAX_UPLOAD_BYTES, new Error("x"))).toThrow(ImageCompressionError);
  });
});
