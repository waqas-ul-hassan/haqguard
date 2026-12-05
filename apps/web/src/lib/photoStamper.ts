export type DetectedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface StampedMeterProof {
  mimeType: DetectedImageMime;
  sha256Hex: string;
  timestampPkt: string;
  referenceNumber: string;
  readingKwh: number;
  pngDataUrl: string;
}

export function verifyImageMagicBytes(bytes: Uint8Array): DetectedImageMime | null {
  if (bytes.length < 12) {
    return null;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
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
    return 'image/png';
  }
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
    return 'image/webp';
  }
  return null;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  const view = new Uint8Array(digest);
  return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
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
  const mimeType = verifyImageMagicBytes(params.fileBytes);
  if (!mimeType) {
    throw new Error('Invalid image magic bytes: only JPEG, PNG, and WebP files are accepted.');
  }

  const sha256Hex = await computeSha256Hex(params.fileBytes);
  const timestampPkt = params.timestampPkt ?? formatPktTimestamp();
  const cleanRef = params.referenceNumber || 'UNSET';

  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    throw new Error('Canvas stamping requires a browser DOM context.');
  }

  const copy = new Uint8Array(params.fileBytes.byteLength);
  copy.set(params.fileBytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);

  const maxW = 1200;
  const scale = Math.min(1, maxW / bitmap.width);
  const drawW = Math.max(480, Math.round(bitmap.width * scale));
  const drawH = Math.max(240, Math.round(bitmap.height * scale));
  const stripH = 104;

  const canvas = document.createElement('canvas');
  canvas.width = drawW;
  canvas.height = drawH + stripH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context.');
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, drawW, drawH);

  // Tamper-evident bottom strip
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
  ctx.fillText(`SHA-256: ${sha256Hex}`, 16, stripY + 82, drawW - 32);

  const pngDataUrl = canvas.toDataURL('image/png');
  return {
    mimeType,
    sha256Hex,
    timestampPkt,
    referenceNumber: cleanRef,
    readingKwh: params.readingKwh,
    pngDataUrl
  };
}
