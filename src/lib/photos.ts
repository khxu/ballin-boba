import { stripImageMetadata } from "./exif.ts";

/**
 * Photo validation, Cloudflare R2 storage helpers, and URL builders for review photos.
 *
 * Files are inspected by magic bytes (not just client MIME headers), restricted to
 * JPEG, PNG, and WebP up to 5 MB each, optionally stripped of EXIF/XMP/IPTC metadata,
 * and stored under immutable UUID keys.
 */

export const MAX_PHOTOS_PER_REVIEW = 4;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedImageType = "image/jpeg" | "image/png" | "image/webp";

export interface ValidatedPhoto {
  bytes: Uint8Array;
  contentType: AllowedImageType;
  ext: "jpg" | "png" | "webp";
  byteSize: number;
}

export interface UploadedPhoto {
  r2Key: string;
  contentType: AllowedImageType;
  byteSize: number;
  position: number;
}

export interface ReviewPhoto {
  id: number;
  reviewId: number;
  r2Key: string;
  url: string;
  contentType: string;
  byteSize: number;
  position: number;
}

const KEY_PREFIX = "reviews/";
const SAFE_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** Inspects file header magic bytes to determine image format safely. */
export function sniffImageType(
  bytes: Uint8Array,
): { contentType: AllowedImageType; ext: "jpg" | "png" | "webp" } | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: "image/png", ext: "png" };
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { contentType: "image/webp", ext: "webp" };
  }

  return null;
}

/** Extracts non-empty File entries from a FormData photo input. */
export function extractPhotoFiles(form: FormData, fieldName = "photos"): File[] {
  const entries = form.getAll(fieldName);
  const files: File[] = [];
  for (const entry of entries) {
    if (entry instanceof File && entry.size > 0) {
      files.push(entry);
    }
  }
  return files;
}

/** Parses the opt-out EXIF/location removal checkbox from a multipart form. */
export function parseStripPhotoMetadata(form: FormData, defaultValue = true): boolean {
  const checked = String(form.get("stripPhotoMetadata") ?? "").trim().toLowerCase();
  if (checked === "1" || checked === "true" || checked === "on") {
    return true;
  }
  const present = String(form.get("stripPhotoMetadataPresent") ?? "").trim();
  if (present === "1") {
    return false;
  }
  return defaultValue;
}

export async function validatePhotoUploads(
  files: File[],
  existingKeptCount = 0,
  options: { stripMetadata?: boolean } = {},
): Promise<{ ok: true; photos: ValidatedPhoto[] } | { ok: false; error: string }> {
  if (files.length === 0) {
    return { ok: true, photos: [] };
  }

  if (existingKeptCount + files.length > MAX_PHOTOS_PER_REVIEW) {
    const remaining = Math.max(0, MAX_PHOTOS_PER_REVIEW - existingKeptCount);
    return {
      ok: false,
      error: existingKeptCount > 0
        ? `You can attach up to ${MAX_PHOTOS_PER_REVIEW} photos total (${remaining} slot${
          remaining === 1 ? "" : "s"
        } left).`
        : `You can attach up to ${MAX_PHOTOS_PER_REVIEW} photos per review.`,
    };
  }

  const photos: ValidatedPhoto[] = [];
  for (const file of files) {
    if (file.size > MAX_PHOTO_BYTES) {
      return {
        ok: false,
        error: `"${file.name || "Photo"}" exceeds the 5 MB limit.`,
      };
    }

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const detected = sniffImageType(rawBytes);
    if (!detected) {
      return {
        ok: false,
        error: `"${file.name || "Photo"}" must be a JPEG, PNG, or WebP image.`,
      };
    }

    let finalBytes = rawBytes;
    if (options.stripMetadata) {
      const stripped = stripImageMetadata(rawBytes, detected.contentType);
      if (!stripped.ok) {
        return {
          ok: false,
          error: `"${file.name || "Photo"}" could not be processed to remove location/EXIF metadata. Please re-export or choose another image.`,
        };
      }
      if (stripped.bytes.byteLength > MAX_PHOTO_BYTES) {
        return {
          ok: false,
          error: `"${file.name || "Photo"}" exceeds the 5 MB limit.`,
        };
      }
      finalBytes = stripped.bytes;
    }

    photos.push({
      bytes: finalBytes,
      contentType: detected.contentType,
      ext: detected.ext,
      byteSize: finalBytes.byteLength,
    });
  }

  return { ok: true, photos };
}

export function photoUrlFromKey(r2Key: string): string {
  const filename = r2Key.startsWith(KEY_PREFIX) ? r2Key.slice(KEY_PREFIX.length) : r2Key;
  return `/photos/${filename}`;
}

export function r2KeyFromFilename(filename: string): string | null {
  if (!SAFE_FILENAME_RE.test(filename)) return null;
  return `${KEY_PREFIX}${filename}`;
}

export async function uploadReviewPhotos(
  bucket: R2Bucket,
  photos: ValidatedPhoto[],
  startPosition = 0,
): Promise<UploadedPhoto[]> {
  const uploaded: UploadedPhoto[] = [];
  try {
    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      const r2Key = `${KEY_PREFIX}${crypto.randomUUID()}.${photo.ext}`;
      await bucket.put(r2Key, photo.bytes, {
        httpMetadata: {
          contentType: photo.contentType,
          cacheControl: "public, max-age=31536000, immutable",
        },
      });
      uploaded.push({
        r2Key,
        contentType: photo.contentType,
        byteSize: photo.byteSize,
        position: startPosition + i,
      });
    }
    return uploaded;
  } catch (err) {
    await deleteR2Objects(bucket, uploaded.map((p) => p.r2Key));
    throw err;
  }
}

export async function deleteR2Objects(bucket: R2Bucket, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await bucket.delete(keys);
  } catch (err) {
    console.error("Failed to delete R2 objects", keys, err);
  }
}
