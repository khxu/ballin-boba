import type { AllowedImageType } from "./photos.ts";

/**
 * Pure-TypeScript, lossless binary metadata stripper for JPEG, PNG, and WebP.
 *
 * Strips EXIF, XMP, IPTC, comments, and vendor metadata (including all GPS /
 * geolocation data) while preserving:
 * - EXIF Orientation (values 2..8) via a minimal 26-byte Orientation-only TIFF
 *   payload so portrait mobile photos render upright.
 * - Color profiles (JPEG APP2 ICC_PROFILE & APP14 Adobe, PNG iCCP/sRGB/gAMA/cHRM,
 *   WebP ICCP) so Display P3 / wide-gamut photos keep accurate colors.
 *
 * Fails closed (`{ ok: false }`) if an image container is truncated or corrupt
 * so unstripped metadata is never silently stored when removal was requested.
 */

export type StripMetadataResult =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; error: string };

const EXIF_HEADER = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"
const ICC_PROFILE_HEADER = new Uint8Array([
  0x49, 0x43, 0x43, 0x5f, 0x50, 0x52, 0x4f, 0x46, 0x49, 0x4c, 0x45, 0x00,
]); // "ICC_PROFILE\0"
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ALLOWED_PNG_ANCILLARY_CHUNKS = new Set([
  "tRNS",
  "gAMA",
  "cHRM",
  "sRGB",
  "iCCP",
  "cICP",
  "mDCV",
  "cLLI",
  "pHYs",
  "bKGD",
  "sBIT",
  "sPLT",
  "hIST",
  "acTL",
  "fcTL",
  "fdAT",
]);

function startsWithBytes(haystack: Uint8Array, prefix: Uint8Array): boolean {
  if (haystack.byteLength < prefix.byteLength) return false;
  for (let i = 0; i < prefix.byteLength; i++) {
    if (haystack[i] !== prefix[i]) return false;
  }
  return true;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    target[offset + i] = text.charCodeAt(i);
  }
}

// ---- Shared TIFF Orientation helpers ---------------------------------------

/**
 * Extracts EXIF Orientation (tag 0x0112) from a raw TIFF payload if it requires
 * rotation/flipping (values 2..8). Returns `null` for normal orientation (1)
 * or missing/malformed TIFF headers.
 */
export function readTiffOrientation(tiff: Uint8Array): number | null {
  if (tiff.byteLength < 8) return null;

  let littleEndian: boolean;
  if (tiff[0] === 0x49 && tiff[1] === 0x49) {
    littleEndian = true; // "II"
  } else if (tiff[0] === 0x4d && tiff[1] === 0x4d) {
    littleEndian = false; // "MM"
  } else {
    return null;
  }

  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (view.getUint16(2, littleEndian) !== 0x002a) return null;

  const ifd0Offset = view.getUint32(4, littleEndian);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.byteLength) return null;

  const entryCount = view.getUint16(ifd0Offset, littleEndian);
  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifd0Offset + 2 + i * 12;
    if (entryOffset + 12 > tiff.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag !== 0x0112) continue;

    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    if (type !== 3 || count !== 1) return null;

    const orientation = view.getUint16(entryOffset + 8, littleEndian);
    return orientation >= 2 && orientation <= 8 ? orientation : null;
  }

  return null;
}

function extractOrientationFromExifPayload(payload: Uint8Array): number | null {
  const tiff = startsWithBytes(payload, EXIF_HEADER) ? payload.subarray(6) : payload;
  return readTiffOrientation(tiff);
}

/**
 * Builds a minimal 26-byte little-endian TIFF payload containing only IFD0
 * tag 0x0112 (Orientation) with zero GPS, camera, or vendor metadata.
 */
export function buildMinimalOrientationTiff(orientation: number): Uint8Array {
  if (!Number.isInteger(orientation) || orientation < 2 || orientation > 8) {
    throw new RangeError(`Expected orientation in 2..8, got ${orientation}`);
  }

  return new Uint8Array([
    0x49, 0x49, // "II" little-endian
    0x2a, 0x00, // TIFF magic 42
    0x08, 0x00, 0x00, 0x00, // IFD0 offset = 8
    0x01, 0x00, // 1 IFD0 entry
    0x12, 0x01, // tag 0x0112 (Orientation)
    0x03, 0x00, // type 3 (SHORT)
    0x01, 0x00, 0x00, 0x00, // count = 1
    orientation, 0x00, 0x00, 0x00, // value (uint16 LE padded to 4 bytes)
    0x00, 0x00, 0x00, 0x00, // next IFD offset = 0
  ]);
}

// ---- JPEG ------------------------------------------------------------------

function buildMinimalJpegOrientationApp1(orientation: number): Uint8Array {
  const tiff = buildMinimalOrientationTiff(orientation);
  const segmentLength = 2 + EXIF_HEADER.byteLength + tiff.byteLength; // 34 (0x0022)
  const out = new Uint8Array(2 + segmentLength);
  out[0] = 0xff;
  out[1] = 0xe1;
  out[2] = (segmentLength >> 8) & 0xff;
  out[3] = segmentLength & 0xff;
  out.set(EXIF_HEADER, 4);
  out.set(tiff, 4 + EXIF_HEADER.byteLength);
  return out;
}

export function stripJpegMetadata(bytes: Uint8Array): StripMetadataResult {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { ok: false, error: "Invalid JPEG header." };
  }

  const app0Segments: Uint8Array[] = [];
  const bodyParts: Uint8Array[] = [];
  let orientation: number | null = null;
  let sawSos = false;
  let sawEoi = false;
  let pos = 2;

  while (pos < bytes.byteLength) {
    if (bytes[pos] !== 0xff) {
      return { ok: false, error: "Malformed JPEG marker stream." };
    }
    while (pos < bytes.byteLength && bytes[pos] === 0xff) {
      pos++;
    }
    if (pos >= bytes.byteLength) {
      return { ok: false, error: "Unexpected end of JPEG marker." };
    }

    const marker = bytes[pos++];
    if (marker === 0x00) {
      return { ok: false, error: "Invalid stuffed byte outside JPEG scan." };
    }

    // EOI ends the primary JPEG image (drops any trailing MPF/metadata after EOI).
    if (marker === 0xd9) {
      sawEoi = true;
      bodyParts.push(new Uint8Array([0xff, 0xd9]));
      break;
    }

    // Standalone markers without a length field.
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      bodyParts.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (pos + 2 > bytes.byteLength) {
      return { ok: false, error: "Truncated JPEG segment length." };
    }
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.byteLength) {
      return { ok: false, error: "Invalid JPEG segment length." };
    }

    // Start of Scan: copy header + entropy-coded data up to the next real marker.
    if (marker === 0xda) {
      sawSos = true;
      bodyParts.push(new Uint8Array([0xff, 0xda]));
      bodyParts.push(bytes.subarray(pos, pos + segLen));
      pos += segLen;

      const scanStart = pos;
      let foundNextMarker = false;
      while (pos < bytes.byteLength) {
        if (bytes[pos] !== 0xff) {
          pos++;
          continue;
        }
        const markerStart = pos;
        let p = pos + 1;
        while (p < bytes.byteLength && bytes[p] === 0xff) {
          p++;
        }
        if (p >= bytes.byteLength) {
          return { ok: false, error: "Truncated JPEG entropy-coded scan." };
        }
        const nextMarker = bytes[p];
        if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
          pos = p + 1;
          continue;
        }
        bodyParts.push(bytes.subarray(scanStart, markerStart));
        pos = markerStart;
        foundNextMarker = true;
        break;
      }

      if (!foundNextMarker) {
        return { ok: false, error: "Unterminated JPEG scan data." };
      }
      continue;
    }

    const payload = bytes.subarray(pos + 2, pos + segLen);
    const segment = concatBytes([new Uint8Array([0xff, marker]), bytes.subarray(pos, pos + segLen)]);
    pos += segLen;

    if (marker === 0xe0) {
      // Keep JFIF/JFXX APP0 right after SOI.
      if (!sawSos) {
        app0Segments.push(segment);
      } else {
        bodyParts.push(segment);
      }
    } else if (marker === 0xe1) {
      // APP1: EXIF / XMP — capture Orientation if EXIF, then drop.
      if (orientation === null && startsWithBytes(payload, EXIF_HEADER)) {
        orientation = readTiffOrientation(payload.subarray(EXIF_HEADER.byteLength));
      }
    } else if (marker === 0xe2) {
      // APP2: preserve ICC_PROFILE chunks only; drop MPF/other metadata.
      if (startsWithBytes(payload, ICC_PROFILE_HEADER)) {
        bodyParts.push(segment);
      }
    } else if (
      (marker >= 0xe3 && marker <= 0xed) ||
      marker === 0xef ||
      marker === 0xfe
    ) {
      // Drop APP3..APP13 (IPTC, Photoshop, vendor metadata), APP15, and COM comments.
    } else {
      // Keep APP14 (Adobe color transform) and all coding/structural markers.
      bodyParts.push(segment);
    }
  }

  if (!sawSos || !sawEoi) {
    return { ok: false, error: "Incomplete JPEG image stream." };
  }

  const outputParts: Uint8Array[] = [
    new Uint8Array([0xff, 0xd8]),
    ...app0Segments,
  ];
  if (orientation !== null) {
    outputParts.push(buildMinimalJpegOrientationApp1(orientation));
  }
  outputParts.push(...bodyParts);

  return { ok: true, bytes: concatBytes(outputParts) };
}

// ---- PNG -------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.byteLength);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.byteLength, false);
  writeAscii(chunk, 4, type);
  chunk.set(data, 8);
  const checksum = crc32(chunk.subarray(4, 8 + data.byteLength));
  view.setUint32(8 + data.byteLength, checksum, false);
  return chunk;
}

function isValidPngChunkType(bytes: Uint8Array, offset: number): boolean {
  for (let i = 0; i < 4; i++) {
    const ch = bytes[offset + i];
    const isUpper = ch >= 0x41 && ch <= 0x5a;
    const isLower = ch >= 0x61 && ch <= 0x7a;
    if (!isUpper && !isLower) return false;
  }
  return true;
}

export function stripPngMetadata(bytes: Uint8Array): StripMetadataResult {
  if (!startsWithBytes(bytes, PNG_SIGNATURE)) {
    return { ok: false, error: "Invalid PNG signature." };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ihdrChunk: Uint8Array | null = null;
  const keptChunks: Uint8Array[] = [];
  let orientation: number | null = null;
  let sawIend = false;
  let pos = 8;

  while (pos < bytes.byteLength) {
    if (pos + 12 > bytes.byteLength) {
      return { ok: false, error: "Truncated PNG chunk header." };
    }
    const length = view.getUint32(pos, false);
    if (length > 0x7fffffff || pos + 12 + length > bytes.byteLength) {
      return { ok: false, error: "Invalid PNG chunk length." };
    }
    if (!isValidPngChunkType(bytes, pos + 4)) {
      return { ok: false, error: "Invalid PNG chunk type." };
    }

    const type = readAscii(bytes, pos + 4, 4);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    const chunkSlice = bytes.subarray(pos, pos + 12 + length);
    pos += 12 + length;

    if (type === "IHDR") {
      if (ihdrChunk !== null) {
        return { ok: false, error: "Duplicate PNG IHDR chunk." };
      }
      ihdrChunk = chunkSlice;
      continue;
    }

    if (ihdrChunk === null) {
      return { ok: false, error: "PNG must begin with an IHDR chunk." };
    }

    if (type === "eXIf") {
      if (orientation === null) {
        orientation = extractOrientationFromExifPayload(data);
      }
      continue;
    }

    if (type === "IEND") {
      keptChunks.push(chunkSlice);
      sawIend = true;
      break;
    }

    const isCritical = (type.charCodeAt(0) & 0x20) === 0;
    if (isCritical || ALLOWED_PNG_ANCILLARY_CHUNKS.has(type)) {
      keptChunks.push(chunkSlice);
    }
    // Drops tEXt, zTXt, iTXt (XMP), tIME, and unknown/private metadata chunks.
  }

  if (ihdrChunk === null || !sawIend) {
    return { ok: false, error: "Incomplete PNG image stream." };
  }

  const outputParts: Uint8Array[] = [PNG_SIGNATURE, ihdrChunk];
  if (orientation !== null) {
    outputParts.push(buildPngChunk("eXIf", buildMinimalOrientationTiff(orientation)));
  }
  outputParts.push(...keptChunks);

  return { ok: true, bytes: concatBytes(outputParts) };
}

// ---- WebP ------------------------------------------------------------------

interface RiffChunk {
  fourcc: string;
  payload: Uint8Array;
}

function buildWebpFromChunks(chunks: RiffChunk[]): Uint8Array<ArrayBuffer> {
  let bodySize = 4; // "WEBP"
  for (const chunk of chunks) {
    bodySize += 8 + chunk.payload.byteLength + (chunk.payload.byteLength & 1);
  }

  const out = new Uint8Array(8 + bodySize);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, "RIFF");
  view.setUint32(4, bodySize, true);
  writeAscii(out, 8, "WEBP");

  let pos = 12;
  for (const chunk of chunks) {
    writeAscii(out, pos, chunk.fourcc);
    view.setUint32(pos + 4, chunk.payload.byteLength, true);
    out.set(chunk.payload, pos + 8);
    pos += 8 + chunk.payload.byteLength;
    if ((chunk.payload.byteLength & 1) === 1) {
      out[pos++] = 0;
    }
  }

  return out;
}

export function stripWebpMetadata(bytes: Uint8Array): StripMetadataResult {
  if (
    bytes.byteLength < 12 ||
    readAscii(bytes, 0, 4) !== "RIFF" ||
    readAscii(bytes, 8, 4) !== "WEBP"
  ) {
    return { ok: false, error: "Invalid WebP RIFF header." };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > bytes.byteLength) {
    return { ok: false, error: "Invalid WebP RIFF size." };
  }

  const chunks: RiffChunk[] = [];
  let pos = 12;
  while (pos < riffEnd) {
    if (pos + 8 > riffEnd) {
      return { ok: false, error: "Truncated WebP chunk header." };
    }
    const fourcc = readAscii(bytes, pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    if (pos + 8 + chunkSize > riffEnd) {
      return { ok: false, error: "Truncated WebP chunk payload." };
    }
    const payload = bytes.subarray(pos + 8, pos + 8 + chunkSize);
    chunks.push({ fourcc, payload });

    const paddedSize = chunkSize + (chunkSize & 1);
    pos += 8 + paddedSize;
    if (pos > riffEnd) {
      // Tolerate encoders that omit the final pad byte at exact riffEnd.
      pos = riffEnd;
    }
  }

  if (chunks.length === 0) {
    return { ok: false, error: "WebP contains no image chunks." };
  }

  const first = chunks[0];
  if (first.fourcc === "VP8 " || first.fourcc === "VP8L") {
    // Simple WebP cannot hold EXIF or XMP chunks.
    return { ok: true, bytes: buildWebpFromChunks([first]) };
  }

  if (first.fourcc !== "VP8X" || first.payload.byteLength !== 10) {
    return { ok: false, error: "Unsupported or malformed WebP header chunk." };
  }

  const vp8xPayload = new Uint8Array(first.payload);
  const kept: RiffChunk[] = [{ fourcc: "VP8X", payload: vp8xPayload }];
  let orientation: number | null = null;

  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (chunk.fourcc === "EXIF") {
      if (orientation === null) {
        orientation = extractOrientationFromExifPayload(chunk.payload);
      }
      continue;
    }
    if (chunk.fourcc === "XMP ") {
      continue;
    }
    kept.push(chunk);
  }

  // Clear XMP bit (0x04); set EXIF bit (0x08) only if preserving Orientation.
  vp8xPayload[0] &= ~0x04;
  if (orientation !== null) {
    vp8xPayload[0] |= 0x08;
    kept.push({ fourcc: "EXIF", payload: buildMinimalOrientationTiff(orientation) });
  } else {
    vp8xPayload[0] &= ~0x08;
  }

  return { ok: true, bytes: buildWebpFromChunks(kept) };
}

// ---- Public entrypoint -----------------------------------------------------

/**
 * Strips EXIF, XMP, IPTC, comments, and geolocation metadata from a validated
 * JPEG, PNG, or WebP buffer while preserving orientation and color profiles.
 */
export function stripImageMetadata(
  bytes: Uint8Array,
  contentType: AllowedImageType,
): StripMetadataResult {
  switch (contentType) {
    case "image/jpeg":
      return stripJpegMetadata(bytes);
    case "image/png":
      return stripPngMetadata(bytes);
    case "image/webp":
      return stripWebpMetadata(bytes);
  }
}
