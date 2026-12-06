import { useEffect, useMemo, useRef, useState } from 'react';
import {
  NEPRA_DATA,
  getUtilityInfo,
  type SupportedLocale,
  type UtilityCode
} from '@haqguard/core';
import { Check, Copy, MessageSquare, QrCode, X } from 'lucide-react';
import { BdiNum } from './Bdi.js';
import { buildSmsUri, copyTextToClipboard } from '../lib/protocolLinks.js';

export interface SmsHandoffModalProps {
  isOpen: boolean;
  recipient: string;
  body: string;
  utility?: UtilityCode;
  locale?: SupportedLocale;
  onClose: () => void;
}

export function resolveSmsShortcode(utility?: UtilityCode, fallbackRecipient?: string): string {
  if (utility === 'KE') {
    return NEPRA_DATA.csmRules.officialKeSms;
  }
  if (utility) {
    const info = getUtilityInfo(utility);
    if (info.system === 'pitc') {
      return info.smsShortcode ?? NEPRA_DATA.csmRules.officialPitcSms;
    }
    if (info.smsShortcode) {
      return info.smsShortcode;
    }
  }
  const cleanedFallback = fallbackRecipient?.replace(/[^\d+]/g, '') ?? '';
  return cleanedFallback || NEPRA_DATA.csmRules.officialPitcSms;
}

// ISO/IEC 18004 Table 9 — ECC Level L (Versions 1..20)
// [totalDataCodewords, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw]
const QR_EC_L_TABLE: readonly [number, number, number, number, number, number][] = [
  [19, 7, 1, 19, 0, 0], // V1
  [34, 10, 1, 34, 0, 0], // V2
  [55, 15, 1, 55, 0, 0], // V3
  [80, 20, 1, 80, 0, 0], // V4
  [108, 26, 1, 108, 0, 0], // V5
  [136, 18, 2, 68, 0, 0], // V6
  [156, 20, 2, 78, 0, 0], // V7
  [194, 24, 2, 97, 0, 0], // V8
  [232, 30, 2, 116, 0, 0], // V9
  [274, 18, 2, 68, 2, 69], // V10
  [324, 20, 4, 81, 0, 0], // V11
  [370, 24, 2, 92, 2, 93], // V12
  [428, 26, 4, 107, 0, 0], // V13
  [461, 30, 3, 115, 1, 116], // V14
  [523, 22, 5, 87, 1, 88], // V15
  [589, 24, 5, 98, 1, 99], // V16
  [647, 28, 1, 107, 5, 108], // V17
  [721, 30, 5, 120, 1, 121], // V18
  [795, 28, 3, 113, 4, 114], // V19
  [861, 28, 3, 107, 5, 108] // V20
];

// ISO/IEC 18004 Table E.1 — Alignment pattern coordinates (Versions 1..20)
const QR_ALIGNMENT_COORDS: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90]
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) {
        rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function getFormatInfoBits(mask: number): number {
  // ECC Level L = 01
  const data = (1 << 3) | mask;
  let rem = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= gen << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function getVersionInfoBits(version: number): number {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= gen << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function isMaskMatched(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(grid: boolean[][]): number {
  const n = grid.length;
  let penalty = 0;

  // N1: 5+ consecutive same-color modules in row or col
  for (let r = 0; r < n; r += 1) {
    const row = grid[r]!;
    let runColor = row[0]!;
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (row[c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = row[c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < n; c += 1) {
    let runColor = grid[0]![c]!;
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      const cell = grid[r]![c]!;
      if (cell === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = cell;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r]![c]!;
      if (v === grid[r]![c + 1] && v === grid[r + 1]![c] && v === grid[r + 1]![c + 1]) {
        penalty += 3;
      }
    }
  }

  // N4: dark module ratio
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r]![c]) darkCount += 1;
    }
  }
  const percent = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Generates an ISO/IEC 18004 QR Code boolean matrix (`true` = dark module) using Byte mode
 * and ECC Level L (Versions 1..20, up to ~850 UTF-8 bytes) with zero external dependencies.
 */
export function generateQrMatrix(payload: string): boolean[][] {
  const bytes = new TextEncoder().encode(payload);

  let version = 0;
  for (let v = 1; v <= QR_EC_L_TABLE.length; v += 1) {
    const [totalDataCw] = QR_EC_L_TABLE[v - 1]!;
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const capacityBytes = Math.floor((totalDataCw * 8 - headerBits) / 8);
    if (bytes.length <= capacityBytes) {
      version = v;
      break;
    }
  }

  // Fallback: truncate UTF-8 byte slice safely if payload exceeds Version 20 capacity
  const effectiveBytes =
    version === 0
      ? bytes.slice(0, Math.floor((QR_EC_L_TABLE[19]![0] * 8 - 20) / 8))
      : bytes;
  if (version === 0) {
    version = 20;
  }

  const [totalDataCw, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] =
    QR_EC_L_TABLE[version - 1]!;

  // Build bit stream: Byte mode (0100) + length + data + terminator + padding
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(effectiveBytes.length, version <= 9 ? 8 : 16);
  for (const b of effectiveBytes) {
    pushBits(b, 8);
  }
  const maxDataBits = totalDataCw * 8;
  const terminatorLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxDataBits) {
    pushBits(padBytes[padIdx % 2]!, 8);
    padIdx += 1;
  }

  const dataCw = new Uint8Array(totalDataCw);
  for (let i = 0; i < totalDataCw; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i * 8 + b]!;
    }
    dataCw[i] = byte;
  }

  // Split into RS blocks and interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i += 1) {
    const blk = dataCw.slice(offset, offset + g1DataCw);
    offset += g1DataCw;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i += 1) {
    const blk = dataCw.slice(offset, offset + g2DataCw);
    offset += g2DataCw;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecPerBlock));
  }

  const interleaved: number[] = [];
  const maxBlockData = Math.max(g1DataCw, g2DataCw);
  for (let i = 0; i < maxBlockData; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]!);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      interleaved.push(ec[i]!);
    }
  }

  const size = version * 4 + 17;
  const isFunction = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const baseGrid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      baseGrid[r]![c] = dark;
      isFunction[r]![c] = true;
    }
  };

  // Finder patterns + 1-module white separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const alignCoords = QR_ALIGNMENT_COORDS[version - 1] ?? [];
  for (const ar of alignCoords) {
    for (const ac of alignCoords) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 9) ||
        (ar >= size - 9 && ac <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFunc(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Dark module
  setFunc(4 * version + 9, 8, true);

  // Reserve format info modules
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      isFunction[8]![i] = true;
      isFunction[i]![8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    isFunction[8]![size - 1 - i] = true;
    isFunction[size - 1 - i]![8] = true;
  }

  // Version info (V7+)
  if (version >= 7) {
    const vBits = getVersionInfoBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place data bits in zig-zag order
  const dataBits: boolean[] = [];
  for (const cw of interleaved) {
    for (let b = 7; b >= 0; b -= 1) {
      dataBits.push(((cw >> b) & 1) === 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = col - dx;
        if (!isFunction[row]![c]) {
          baseGrid[row]![c] = bitIdx < dataBits.length ? dataBits[bitIdx]! : false;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick the lowest penalty
  let bestGrid = baseGrid;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row, r) =>
      row.map((val, c) => (isFunction[r]![c] ? val : val !== isMaskMatched(mask, r, c)))
    );

    const fmt = getFormatInfoBits(mask);
    for (let i = 0; i < 15; i += 1) {
      const dark = ((fmt >> i) & 1) === 1;
      if (i < 6) {
        candidate[8]![i] = dark;
      } else if (i < 8) {
        candidate[8]![i + 1] = dark;
      } else {
        candidate[8]![size - 15 + i] = dark;
      }

      if (i < 8) {
        candidate[size - 1 - i]![8] = dark;
      } else if (i < 9) {
        candidate[15 - i]![8] = dark;
      } else {
        candidate[14 - i]![8] = dark;
      }
    }

    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestGrid = candidate;
    }
  }

  return bestGrid;
}

const QR_QUIET_ZONE_MODULES = 4;

export function SmsHandoffModal({
  isOpen,
  recipient,
  body,
  utility,
  locale = 'en',
  onClose
}: SmsHandoffModalProps) {
  const isUrdu = locale === 'ur';
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'number' | 'message' | null>(null);

  const cleanRecipient = resolveSmsShortcode(utility, recipient);
  const smstoPayload = `SMSTO:${cleanRecipient}:${body}`;
  const fallbackSmsUri = buildSmsUri(cleanRecipient, body, 'android');

  const qrData = useMemo(() => {
    if (!isOpen) {
      return { totalSize: 29, pathD: '' };
    }
    const matrix = generateQrMatrix(smstoPayload);
    const size = matrix.length;
    const totalSize = size + QR_QUIET_ZONE_MODULES * 2;
    const commands: string[] = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (matrix[r]![c]) {
          commands.push(`M${c + QR_QUIET_ZONE_MODULES},${r + QR_QUIET_ZONE_MODULES}h1v1h-1z`);
        }
      }
    }
    return {
      totalSize,
      pathD: commands.join('')
    };
  }, [isOpen, smstoPayload]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      setCopiedTarget(null);
      if (!dialog.open && typeof dialog.showModal === 'function') {
        try {
          dialog.showModal();
        } catch {
          // Ignore if already open or unsupported in test DOM
        }
      }
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  async function handleCopy(target: 'number' | 'message', value: string) {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((prev) => (prev === target ? null : prev));
      }, 2000);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sms-handoff-modal-title"
      data-testid="sms-handoff-modal"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (isOpen) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      className="hg-surface fixed inset-x-0 bottom-0 top-auto z-50 mt-auto mb-0 mx-auto max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-2xl rounded-b-none border-2 p-6 shadow-2xl backdrop:bg-slate-900/60 sm:inset-0 sm:m-auto sm:max-h-[90vh] sm:w-[min(92vw,32rem)] sm:rounded-2xl"
    >
      {isOpen ? (
        <div className="space-y-4 text-start">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 id="sms-handoff-modal-title" className="text-lg font-extrabold">
              {isUrdu ? 'موبائل سے SMS بھیجیں' : 'Send SMS from Your Phone'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUrdu ? 'بند کریں' : 'Close'}
            className="hg-surface-alt inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm leading-relaxed">
          {isUrdu ? (
            <>
              ڈیسک ٹاپ براؤزر براہِ راست SMS نہیں بھیج سکتا۔ اپنے فون کے کیمرے سے QR کوڈ اسکین کریں یا{' '}
              <BdiNum className="font-bold">{cleanRecipient}</BdiNum> پر پیغام نقل کریں۔
            </>
          ) : (
            <>
              Desktop browsers cannot send carrier SMS directly. Scan this QR code with your phone
              camera or copy the message to <BdiNum className="font-bold">{cleanRecipient}</BdiNum>.
            </>
          )}
        </p>

        {/* Offline ISO/IEC 18004 SVG QR Code with >=4 module quiet zone (#000 on #FFF) */}
        <div className="flex flex-col items-center justify-center rounded-xl border bg-white p-4">
          <svg
            role="img"
            aria-label={`SMS QR code for ${cleanRecipient}`}
            data-testid="sms-handoff-qr-svg"
            viewBox={`0 0 ${qrData.totalSize} ${qrData.totalSize}`}
            className="h-52 w-52"
            shapeRendering="crispEdges"
          >
            <rect width={qrData.totalSize} height={qrData.totalSize} fill="#ffffff" />
            <path d={qrData.pathD} fill="#000000" />
          </svg>
        </div>

        <div className="hg-surface-alt space-y-2 rounded-xl border p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              {isUrdu ? 'شارٹ کوڈ:' : 'SMS Shortcode:'}
            </span>
            <BdiNum className="text-sm font-extrabold">{cleanRecipient}</BdiNum>
          </div>
          <div className="space-y-1">
            <span className="block font-semibold">
              {isUrdu ? 'پیغام کا متن:' : 'Message Preview:'}
            </span>
            <pre
              dir="auto"
              className="hg-surface max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border p-2 text-xs font-medium"
            >
              {body}
            </pre>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleCopy('number', cleanRecipient)}
            className="hg-surface-alt inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"
          >
            {copiedTarget === 'number' ? (
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {copiedTarget === 'number'
                ? isUrdu
                  ? 'نمبر کاپی ہو گیا'
                  : 'Number Copied'
                : isUrdu
                  ? 'نمبر کاپی کریں'
                  : 'Copy Number'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopy('message', body)}
            className="hg-accent inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold"
          >
            {copiedTarget === 'message' ? (
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {copiedTarget === 'message'
                ? isUrdu
                  ? 'پیغام کاپی ہو گیا'
                  : 'Message Copied'
                : isUrdu
                  ? 'پیغام کاپی کریں'
                  : 'Copy Message'}
            </span>
          </button>
        </div>

        <div className="pt-1 text-center">
          <a
            href={fallbackSmsUri}
            className="inline-flex items-center gap-1.5 text-xs underline opacity-80 hover:opacity-100"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isUrdu ? (
                <>
                  اگر ڈیوائس پر SMS ایپ موجود ہے تو کھولیں (<BdiNum>{cleanRecipient}</BdiNum>)
                </>
              ) : (
                <>
                  Try opening local SMS app (<BdiNum>{cleanRecipient}</BdiNum>)
                </>
              )}
            </span>
          </a>
        </div>
      </div>
      ) : null}
    </dialog>
  );
}
