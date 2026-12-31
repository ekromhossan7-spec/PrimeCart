// Cloudflare R2 object storage adapter replacing multer disk storage & express.static.
// Matches Prime Cart's allowed raster image types and 10 MB upload limit.

import type { R2BucketLike } from "./config.ts";
import { EdgeHttpError } from "./crypto.ts";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME = new Map<string, string>([
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/avif", ".avif"],
]);

const SAFE_OBJECT_KEY_RE = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|gif|avif)$/i;

export function assertSafeObjectKey(rawFilename: string): string {
  const clean = String(rawFilename || "").trim();
  if (!clean || clean.includes("/") || clean.includes("\\") || clean.includes("..") || !SAFE_OBJECT_KEY_RE.test(clean)) {
    throw new EdgeHttpError(400, "Invalid file name.");
  }
  return clean;
}

export function validateUploadFile(file: File): { ext: string; mime: string } {
  const mime = (file.type || "").toLowerCase();
  const ext = ALLOWED_IMAGE_MIME.get(mime);
  if (!ext) {
    throw new EdgeHttpError(400, "Only JPG, PNG, WebP, GIF, and AVIF images are allowed.");
  }
  if (file.size <= 0) {
    throw new EdgeHttpError(400, "Uploaded file is empty.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new EdgeHttpError(400, "Image must be 10 MB or smaller.");
  }
  return { ext, mime };
}

export async function uploadImageToR2(
  bucket: R2BucketLike,
  file: File
): Promise<{ filename: string; url: string }> {
  const { ext, mime } = validateUploadFile(file);
  const filename = `${crypto.randomUUID()}${ext}`;
  const bytes = await file.arrayBuffer();
  await bucket.put(filename, bytes, {
    httpMetadata: {
      contentType: mime,
      cacheControl: "public, max-age=31536000, immutable",
    },
  });
  return { filename, url: `/uploads/${filename}` };
}

export async function serveImageFromR2(bucket: R2BucketLike, rawFilename: string): Promise<Response> {
  const key = assertSafeObjectKey(rawFilename);
  const obj = await bucket.get(key);
  if (!obj) {
    return new Response("Not found", { status: 404 });
  }
  const headers = new Headers();
  headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
  headers.set("Cache-Control", obj.httpMetadata?.cacheControl || "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (obj.httpEtag) {
    headers.set("ETag", obj.httpEtag);
  }
  return new Response(obj.body, { status: 200, headers });
}

export async function deleteImageFromR2(bucket: R2BucketLike, rawFilename: string): Promise<void> {
  const key = assertSafeObjectKey(rawFilename);
  await bucket.delete(key);
}
