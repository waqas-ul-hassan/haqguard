export type DetectedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_METER_PHOTO_BYTES = 15 * 1024 * 1024;

export type PhotoStampErrorCode =
  | 'OVERSIZED_FILE'
  | 'INVALID_MAGIC_BYTES'
  | 'SPOOFED_SVG'
  | 'SPOOFED_PDF'
  | 'DOM_UNAVAILABLE'
  | 'CANVAS_UNAVAILABLE'
  | 'DECODE_FAILED';

export class PhotoStampError extends Error {
  readonly code: PhotoStampErrorCode;
  readonly messageUr: string;

  constructor(code: PhotoStampErrorCode, message: string, messageUr: string) {
    super(message);
    this.name = 'PhotoStampError';
    this.code = code;
    this.messageUr = messageUr;
  }
}

export interface StampedMeterProof {
  mimeType: DetectedImageMime;
  sha256Hex: string;
  rawSha256: string;
  stampedSha256: string;
  timestampPkt: string;
  referenceNumber: string;
  readingKwh: number;
  pngDataUrl: string;
}

export function verifyImageMagicBytes(bytes: Uint8Array): DetectedImageMime | null {
  if (bytes.length < 12) {
    return null;
  }
  const header = bytes.subarray(0, 16);
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function detectSpoofedPayloadKind(bytes: Uint8Array): 'SPOOFED_SVG' | 'SPOOFED_PDF' | null {
  const sample = new TextDecoder().decode(bytes.subarray(0, Math.min(256, bytes.length))).trimStart().toLowerCase();
  if (sample.startsWith('%pdf-')) {
    return 'SPOOFED_PDF';
  }
  if (sample.startsWith('<svg') || (sample.startsWith('<?xml') && sample.includes('<svg'))) {
    return 'SPOOFED_SVG';
  }
  return null;
}

export function assertValidMeterPhotoBytes(bytes: Uint8Array): DetectedImageMime {
  if (bytes.byteLength > MAX_METER_PHOTO_BYTES) {
    throw new PhotoStampError(
      'OVERSIZED_FILE',
      'Meter photo exceeds 15 MB limit.',
      'میٹر کی تصویر 15 MB کی حد سے زیادہ ہے۔'
    );
  }
  const mimeType = verifyImageMagicBytes(bytes);
  if (!mimeType) {
    const spoofKind = detectSpoofedPayloadKind(bytes);
    if (spoofKind === 'SPOOFED_SVG') {
      throw new PhotoStampError(
        'SPOOFED_SVG',
        'Invalid image magic bytes: disguised SVG payload rejected (JPEG, PNG, WebP only).',
        'غلط فائل فارمیٹ: جعلی SVG فائل مسترد کر دی گئی (صرف JPEG، PNG یا WebP)۔'
      );
    }
    if (spoofKind === 'SPOOFED_PDF') {
      throw new PhotoStampError(
        'SPOOFED_PDF',
        'Invalid image magic bytes: disguised PDF payload rejected (JPEG, PNG, WebP only).',
        'غلط فائل فارمیٹ: جعلی PDF فائل مسترد کر دی گئی (صرف JPEG، PNG یا WebP)۔'
      );
    }
    throw new PhotoStampError(
      'INVALID_MAGIC_BYTES',
      'Invalid image magic bytes: only JPEG, PNG, and WebP files are accepted.',
      'غلط تصویری فارمیٹ: صرف JPEG، PNG اور WebP فائلیں قبول کی جاتی ہیں۔'
    );
  }
  return mimeType;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  const view = new Uint8Array(digest);
  return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function formatPktTimestamp(date = new Date()): string {
  const pktMs = date.getTime() + 300 * 60_000;
  const pkt = new Date(pktMs);
  const y = pkt.getUTCFullYear();
  const m = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(pkt.getUTCDate()).padStart(2, '0');
  const hh = String(pkt.getUTCHours()).padStart(2, '0');
  const mm = String(pkt.getUTCMinutes()).padStart(2, '0');
  const ss = String(pkt.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss} PKT`;
}

export async function stampWallMeterPhoto(params: {
  fileBytes: Uint8Array;
  referenceNumber: string;
  readingKwh: number;
  utilityCode: string;
  timestampPkt?: string;
}): Promise<StampedMeterProof> {
  const mimeType = assertValidMeterPhotoBytes(params.fileBytes);

  const rawSha256 = await computeSha256Hex(params.fileBytes);
  const timestampPkt = params.timestampPkt ?? formatPktTimestamp();
  const cleanRef = params.referenceNumber || 'UNSET';

  if (typeof document === 'undefined') {
    throw new PhotoStampError(
      'DOM_UNAVAILABLE',
      'Canvas stamping requires a browser DOM context.',
      'تصویر پر مہر لگانے کے لیے براؤزر ماحول درکار ہے۔'
    );
  }

  const copy = new Uint8Array(params.fileBytes.byteLength);
  copy.set(params.fileBytes);
  const blob = new Blob([copy.buffer], { type: mimeType });

  let objectUrl: string | null = null;
  let bitmap: ImageBitmap | null = null;
  let imgElement: HTMLImageElement | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      if (typeof Image !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new PhotoStampError(
          'DECODE_FAILED',
          'Could not decode image bytes for stamping.',
          'تصویر کو ڈیکوڈ نہیں کیا جا سکا۔'
        );
      }
      objectUrl = URL.createObjectURL(blob);
      const urlToLoad = objectUrl;
      imgElement = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () =>
          reject(
            new PhotoStampError(
              'DECODE_FAILED',
              'Could not decode image bytes for stamping.',
              'تصویر کو ڈیکوڈ نہیں کیا جا سکا۔'
            )
          );
        img.src = urlToLoad;
      });
    }

    const sourceWidth = bitmap ? bitmap.width : imgElement!.naturalWidth || imgElement!.width || 640;
    const sourceHeight = bitmap ? bitmap.height : imgElement!.naturalHeight || imgElement!.height || 480;
    const maxW = 1200;
    const scale = Math.min(1, maxW / sourceWidth);
    const drawW = Math.max(480, Math.round(sourceWidth * scale));
    const drawH = Math.max(240, Math.round(sourceHeight * scale));
    const stripH = 104;

    const canvas = document.createElement('canvas');
    canvas.width = drawW;
    canvas.height = drawH + stripH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new PhotoStampError(
        'CANVAS_UNAVAILABLE',
        'Could not acquire 2D canvas context.',
        'کینوس سیاق دستیاب نہیں۔'
      );
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage((bitmap ?? imgElement)!, 0, 0, drawW, drawH);

    // Solid dark tamper-evident forensic footer strip BELOW the meter photo (never covering digits)
    const stripY = drawH;
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, stripY, drawW, stripH);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, stripY, drawW, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(
      `HAQGUARD PROOF | ${params.utilityCode} | REF: ${cleanRef} | METER: ${params.readingKwh} kWh`,
      16,
      stripY + 30,
      drawW - 32
    );

    ctx.fillStyle = '#a7f3d0';
    ctx.font = '14px monospace';
    ctx.fillText(`TIME: ${timestampPkt}`, 16, stripY + 56, drawW - 32);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '12px monospace';
    ctx.fillText(`SHA-256: ${rawSha256}`, 16, stripY + 82, drawW - 32);

    const pngDataUrl = canvas.toDataURL('image/png');
    const stampedSha256 = await computeSha256Hex(dataUrlToBytes(pngDataUrl));

    return {
      mimeType,
      sha256Hex: rawSha256,
      rawSha256,
      stampedSha256,
      timestampPkt,
      referenceNumber: cleanRef,
      readingKwh: params.readingKwh,
      pngDataUrl
    };
  } finally {
    if (bitmap && typeof (bitmap as { close?: () => void }).close === 'function') {
      bitmap.close();
    }
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
