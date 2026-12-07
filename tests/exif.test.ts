import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildMinimalOrientationTiff,
  readTiffOrientation,
  stripImageMetadata,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from "../src/lib/exif.ts";
import { parseStripPhotoMetadata, validatePhotoUploads } from "../src/lib/photos.ts";

const encoder = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const target = encoder.encode(needle);
  outer: for (let i = 0; i <= bytes.byteLength - target.byteLength; i++) {
    for (let j = 0; j < target.byteLength; j++) {
      if (bytes[i + j] !== target[j]) continue outer;
    }
    return true;
  }
  return false;
}

/** Builds a synthetic TIFF block with Orientation, Make, and GPSInfo IFD pointer + GPS string. */
function buildTiffWithGps(options: { orientation?: number; bigEndian?: boolean } = {}): Uint8Array {
  const le = !options.bigEndian;
  const entries: { tag: number; type: number; count: number; valueOrOffset: number }[] = [];

  // Put "SECRET-GPS-37.7749N-122.4194W" and "Apple iPhone" after IFD0.
  const makeStr = encoder.encode("Apple iPhone\0");
  const gpsStr = encoder.encode("SECRET-GPS-37.7749N-122.4194W\0");

  if (options.orientation !== undefined) {
    entries.push({ tag: 0x0112, type: 3, count: 1, valueOrOffset: options.orientation });
  }
  // Placeholder offsets filled once IFD size is known.
  const makeIndex = entries.length;
  entries.push({ tag: 0x010f, type: 2, count: makeStr.byteLength, valueOrOffset: 0 });
  const gpsIndex = entries.length;
  entries.push({ tag: 0x8825, type: 4, count: 1, valueOrOffset: 0 });

  const ifd0Offset = 8;
  const ifd0Size = 2 + entries.length * 12 + 4;
  const makeOffset = ifd0Offset + ifd0Size;
  const gpsIfdOffset = makeOffset + makeStr.byteLength;
  const gpsIfdSize = 2 + 12 + 4;
  const gpsDataOffset = gpsIfdOffset + gpsIfdSize;
  const totalSize = gpsDataOffset + gpsStr.byteLength;

  entries[makeIndex].valueOrOffset = makeOffset;
  entries[gpsIndex].valueOrOffset = gpsIfdOffset;

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  out[0] = le ? 0x49 : 0x4d;
  out[1] = le ? 0x49 : 0x4d;
  view.setUint16(2, 42, le);
  view.setUint32(4, ifd0Offset, le);

  view.setUint16(ifd0Offset, entries.length, le);
  entries.forEach((entry, idx) => {
    const pos = ifd0Offset + 2 + idx * 12;
    view.setUint16(pos, entry.tag, le);
    view.setUint16(pos + 2, entry.type, le);
    view.setUint32(pos + 4, entry.count, le);
    if (entry.type === 3 && entry.count === 1) {
      view.setUint16(pos + 8, entry.valueOrOffset, le);
    } else {
      view.setUint32(pos + 8, entry.valueOrOffset, le);
    }
  });
  view.setUint32(ifd0Offset + 2 + entries.length * 12, 0, le);

  out.set(makeStr, makeOffset);

  // GPS IFD pointing to gpsStr.
  view.setUint16(gpsIfdOffset, 1, le);
  view.setUint16(gpsIfdOffset + 2, 0x0002, le); // GPSLatitude
  view.setUint16(gpsIfdOffset + 4, 2, le);
  view.setUint32(gpsIfdOffset + 6, gpsStr.byteLength, le);
  view.setUint32(gpsIfdOffset + 10, gpsDataOffset, le);
  view.setUint32(gpsIfdOffset + 14, 0, le);
  out.set(gpsStr, gpsDataOffset);

  return out;
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const segLen = payload.byteLength + 2;
  const out = new Uint8Array(2 + segLen);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (segLen >> 8) & 0xff;
  out[3] = segLen & 0xff;
  out.set(payload, 4);
  return out;
}

function buildTestJpeg(segments: Uint8Array[], trailingAfterEoi?: Uint8Array): Uint8Array {
  // Minimal valid-structure SOS header + stuffed entropy-coded bytes + RST0 + EOI.
  const sosHeader = new Uint8Array([0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  const entropyData = new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0x78]);
  const parts: Uint8Array[] = [
    new Uint8Array([0xff, 0xd8]), // SOI
    ...segments,
    new Uint8Array([0xff, 0xda]), // SOS
    sosHeader,
    entropyData,
    new Uint8Array([0xff, 0xd9]), // EOI
  ];
  if (trailingAfterEoi) parts.push(trailingAfterEoi);
  return concat(...parts);
}

function computeCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.byteLength, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.byteLength, computeCrc32(out.subarray(4, 8 + data.byteLength)), false);
  return out;
}

function buildTestPng(extraChunks: Uint8Array[]): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = pngChunk("IHDR", new Uint8Array(13));
  const idat = pngChunk("IDAT", new Uint8Array([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]));
  const iend = pngChunk("IEND", new Uint8Array(0));
  return concat(sig, ihdr, ...extraChunks, idat, iend);
}

function parsePngChunks(bytes: Uint8Array): { type: string; data: Uint8Array; crcValid: boolean }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: { type: string; data: Uint8Array; crcValid: boolean }[] = [];
  let pos = 8;
  while (pos < bytes.byteLength) {
    const length = view.getUint32(pos, false);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    const storedCrc = view.getUint32(pos + 8 + length, false);
    const actualCrc = computeCrc32(bytes.subarray(pos + 4, pos + 8 + length));
    chunks.push({ type, data, crcValid: storedCrc === actualCrc });
    pos += 12 + length;
  }
  return chunks;
}

function riffChunk(fourcc: string, payload: Uint8Array): Uint8Array {
  const pad = payload.byteLength & 1;
  const out = new Uint8Array(8 + payload.byteLength + pad);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = fourcc.charCodeAt(i);
  view.setUint32(4, payload.byteLength, true);
  out.set(payload, 8);
  return out;
}

function buildTestWebp(chunks: Uint8Array[]): Uint8Array {
  const body = concat(encoder.encode("WEBP"), ...chunks);
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  header.set(encoder.encode("RIFF"), 0);
  view.setUint32(4, body.byteLength, true);
  return concat(header, body);
}

function parseWebpChunks(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  assert.equal(riffSize + 8, bytes.byteLength);
  const map = new Map<string, Uint8Array>();
  let pos = 12;
  while (pos < bytes.byteLength) {
    const fourcc = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const size = view.getUint32(pos + 4, true);
    map.set(fourcc, bytes.subarray(pos + 8, pos + 8 + size));
    pos += 8 + size + (size & 1);
  }
  return map;
}

describe("TIFF Orientation helpers", () => {
  it("parses orientation from both little-endian and big-endian TIFF blocks", () => {
    assert.equal(readTiffOrientation(buildTiffWithGps({ orientation: 6, bigEndian: false })), 6);
    assert.equal(readTiffOrientation(buildTiffWithGps({ orientation: 8, bigEndian: true })), 8);
    assert.equal(readTiffOrientation(buildTiffWithGps({ orientation: 1 })), null);
    assert.equal(readTiffOrientation(buildTiffWithGps({})), null);
  });

  it("round-trips buildMinimalOrientationTiff", () => {
    for (let orientation = 2; orientation <= 8; orientation++) {
      const minimal = buildMinimalOrientationTiff(orientation);
      assert.equal(minimal.byteLength, 26);
      assert.equal(readTiffOrientation(minimal), orientation);
    }
  });
});

describe("stripJpegMetadata", () => {
  it("strips GPS EXIF, XMP, IPTC, COM, and trailing EOI data while preserving Orientation, JFIF, ICC, and Adobe APP14", () => {
    const app0 = jpegSegment(0xe0, encoder.encode("JFIF\0\x01\x01\x00\x00\x01\x00\x01\x00\x00"));
    const exifPayload = concat(encoder.encode("Exif\0\0"), buildTiffWithGps({ orientation: 6 }));
    const app1Exif = jpegSegment(0xe1, exifPayload);
    const app1Xmp = jpegSegment(
      0xe1,
      encoder.encode("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS-XMP-SECRET</x:xmpmeta>"),
    );
    const app2Icc = jpegSegment(0xe2, encoder.encode("ICC_PROFILE\0DISPLAY-P3-DATA"));
    const app2Mpf = jpegSegment(0xe2, encoder.encode("MPF\0SECRET-MPF-THUMBNAIL"));
    const app13Iptc = jpegSegment(0xed, encoder.encode("Photoshop 3.0\0IPTC-CITY-SECRET"));
    const app14Adobe = jpegSegment(0xee, encoder.encode("Adobe\0d\0\0\0\0\x01"));
    const com = jpegSegment(0xfe, encoder.encode("SECRET-COMMENT"));
    const dqt = jpegSegment(0xdb, new Uint8Array([0x00, 0x10, 0x11, 0x12]));
    const trailing = encoder.encode("TRAILING-EXIF-GPS-AFTER-EOI");

    const jpeg = buildTestJpeg(
      [app0, app1Exif, app1Xmp, app2Icc, app2Mpf, app13Iptc, app14Adobe, com, dqt],
      trailing,
    );

    const res = stripJpegMetadata(jpeg);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(containsAscii(res.bytes, "SECRET-GPS"), false);
    assert.equal(containsAscii(res.bytes, "Apple iPhone"), false);
    assert.equal(containsAscii(res.bytes, "GPS-XMP-SECRET"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-MPF-THUMBNAIL"), false);
    assert.equal(containsAscii(res.bytes, "IPTC-CITY-SECRET"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-COMMENT"), false);
    assert.equal(containsAscii(res.bytes, "TRAILING-EXIF-GPS"), false);

    // Preserved visual/color segments
    assert.equal(containsAscii(res.bytes, "JFIF\0"), true);
    assert.equal(containsAscii(res.bytes, "ICC_PROFILE\0DISPLAY-P3-DATA"), true);
    assert.equal(containsAscii(res.bytes, "Adobe\0"), true);

    // Minimal Orientation=6 APP1 preserved right after APP0
    const exifOffset = res.bytes.indexOf(0x45); // 'E' in Exif\0\0 (after JFIF)
    assert.ok(exifOffset > 2);
    assert.equal(readTiffOrientation(res.bytes.subarray(exifOffset + 6, exifOffset + 32)), 6);
  });

  it("omits APP1 completely when Orientation is 1 (normal)", () => {
    const exifPayload = concat(encoder.encode("Exif\0\0"), buildTiffWithGps({ orientation: 1 }));
    const jpeg = buildTestJpeg([jpegSegment(0xe1, exifPayload)]);

    const res = stripJpegMetadata(jpeg);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(containsAscii(res.bytes, "Exif\0\0"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-GPS"), false);
  });

  it("fails closed on truncated or corrupt JPEG data", () => {
    const truncated = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40, 0x01, 0x02]);
    const res = stripJpegMetadata(truncated);
    assert.equal(res.ok, false);
  });
});

describe("stripPngMetadata", () => {
  it("strips eXIf GPS, iTXt XMP, tEXt, tIME while preserving iCCP, sRGB, and Orientation with valid CRC-32", () => {
    const png = buildTestPng([
      pngChunk("sRGB", new Uint8Array([0])),
      pngChunk("iCCP", encoder.encode("Display P3\0\0payload")),
      pngChunk("eXIf", buildTiffWithGps({ orientation: 3, bigEndian: true })),
      pngChunk("iTXt", encoder.encode("XML:com.adobe.xmp\0\0\0\0\0<gps>SECRET-XMP</gps>")),
      pngChunk("tEXt", encoder.encode("Comment\0SECRET-TEXT")),
      pngChunk("tIME", new Uint8Array([0x07, 0xea, 0x0c, 0x06, 0x12, 0x00, 0x00])),
    ]);

    const res = stripPngMetadata(png);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(containsAscii(res.bytes, "SECRET-GPS"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-XMP"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-TEXT"), false);

    const chunks = parsePngChunks(res.bytes);
    const types = chunks.map((c) => c.type);
    assert.deepEqual(types, ["IHDR", "eXIf", "sRGB", "iCCP", "IDAT", "IEND"]);
    for (const chunk of chunks) {
      assert.equal(chunk.crcValid, true, `CRC mismatch on chunk ${chunk.type}`);
    }
    const exifChunk = chunks.find((c) => c.type === "eXIf");
    assert.ok(exifChunk);
    assert.equal(readTiffOrientation(exifChunk.data), 3);
  });

  it("drops eXIf completely when orientation is normal (1)", () => {
    const png = buildTestPng([pngChunk("eXIf", buildTiffWithGps({ orientation: 1 }))]);
    const res = stripPngMetadata(png);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const types = parsePngChunks(res.bytes).map((c) => c.type);
    assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
  });

  it("fails closed on truncated PNG data", () => {
    const bad = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    assert.equal(stripPngMetadata(bad).ok, false);
  });
});

describe("stripWebpMetadata", () => {
  it("strips EXIF GPS and XMP from VP8X WebP, preserves Orientation=8 and ICCP, updates VP8X flags", () => {
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x20 | 0x08 | 0x04; // ICCP + EXIF + XMP
    const iccp = encoder.encode("ICC-P3-WEBP");
    const vp8 = new Uint8Array([0x9d, 0x01, 0x2a, 0x01, 0x00, 0x01, 0x00]); // odd length (7)
    const exif = buildTiffWithGps({ orientation: 8 });
    const xmp = encoder.encode("<x:xmpmeta>SECRET-WEBP-XMP</x:xmpmeta>");

    const webp = buildTestWebp([
      riffChunk("VP8X", vp8x),
      riffChunk("ICCP", iccp),
      riffChunk("VP8 ", vp8),
      riffChunk("EXIF", exif),
      riffChunk("XMP ", xmp),
    ]);

    const res = stripWebpMetadata(webp);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(containsAscii(res.bytes, "SECRET-GPS"), false);
    assert.equal(containsAscii(res.bytes, "SECRET-WEBP-XMP"), false);

    const chunks = parseWebpChunks(res.bytes);
    assert.equal(chunks.has("XMP "), false);
    assert.equal(chunks.has("ICCP"), true);
    assert.equal(chunks.has("EXIF"), true);
    assert.equal(readTiffOrientation(chunks.get("EXIF")!), 8);

    const updatedFlags = chunks.get("VP8X")![0];
    assert.equal((updatedFlags & 0x04) !== 0, false, "XMP flag must be cleared");
    assert.equal((updatedFlags & 0x08) !== 0, true, "EXIF flag must stay set for Orientation=8");
    assert.equal((updatedFlags & 0x20) !== 0, true, "ICCP flag must stay set");
  });

  it("clears both EXIF and XMP flags when Orientation is 1", () => {
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x08 | 0x04;
    const webp = buildTestWebp([
      riffChunk("VP8X", vp8x),
      riffChunk("VP8L", new Uint8Array([0x2f, 0x00, 0x00, 0x00, 0x00])),
      riffChunk("EXIF", buildTiffWithGps({ orientation: 1 })),
      riffChunk("XMP ", encoder.encode("SECRET-XMP")),
    ]);

    const res = stripWebpMetadata(webp);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const chunks = parseWebpChunks(res.bytes);
    assert.equal(chunks.has("EXIF"), false);
    assert.equal(chunks.has("XMP "), false);
    assert.equal(chunks.get("VP8X")![0] & (0x08 | 0x04), 0);
  });

  it("passes simple VP8L WebP through intact", () => {
    const webp = buildTestWebp([riffChunk("VP8L", new Uint8Array([0x2f, 0x01, 0x02, 0x03]))]);
    const res = stripImageMetadata(webp, "image/webp");
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.deepEqual(res.bytes, webp);
    }
  });

  it("fails closed on truncated WebP", () => {
    const bad = concat(encoder.encode("RIFF"), new Uint8Array([0xff, 0x00, 0x00, 0x00]), encoder.encode("WEBP"));
    assert.equal(stripWebpMetadata(bad).ok, false);
  });
});

describe("parseStripPhotoMetadata and validatePhotoUploads", () => {
  it("defaults to true, honors explicit checked, and honors explicit unchecked via sentinel", () => {
    const empty = new FormData();
    assert.equal(parseStripPhotoMetadata(empty), true);

    const checked = new FormData();
    checked.set("stripPhotoMetadataPresent", "1");
    checked.set("stripPhotoMetadata", "1");
    assert.equal(parseStripPhotoMetadata(checked), true);

    const unchecked = new FormData();
    unchecked.set("stripPhotoMetadataPresent", "1");
    assert.equal(parseStripPhotoMetadata(unchecked), false);
  });

  it("strips metadata only when stripMetadata is enabled", async () => {
    const exifPayload = concat(encoder.encode("Exif\0\0"), buildTiffWithGps({ orientation: 6 }));
    const jpeg = buildTestJpeg([jpegSegment(0xe1, exifPayload)]);
    const file = new File([jpeg], "boba.jpg", { type: "image/jpeg" });

    const stripped = await validatePhotoUploads([file], 0, { stripMetadata: true });
    assert.equal(stripped.ok, true);
    if (stripped.ok) {
      assert.equal(containsAscii(stripped.photos[0].bytes, "SECRET-GPS"), false);
      assert.equal(stripped.photos[0].byteSize, stripped.photos[0].bytes.byteLength);
      assert.ok(stripped.photos[0].byteSize < jpeg.byteLength);
    }

    const kept = await validatePhotoUploads([file], 0, { stripMetadata: false });
    assert.equal(kept.ok, true);
    if (kept.ok) {
      assert.equal(containsAscii(kept.photos[0].bytes, "SECRET-GPS"), true);
      assert.equal(kept.photos[0].byteSize, jpeg.byteLength);
    }
  });

  it("rejects malformed JPEG when stripMetadata is enabled (fail-closed)", async () => {
    const badJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x50, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
    const file = new File([badJpeg], "corrupt.jpg", { type: "image/jpeg" });
    const res = await validatePhotoUploads([file], 0, { stripMetadata: true });
    assert.equal(res.ok, false);
  });
});
