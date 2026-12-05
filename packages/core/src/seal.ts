import type { UtilityCode } from './schemas.js';

export function fnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function createIntegritySealCode(params: {
  utility: UtilityCode;
  referenceNumber: string;
  billedUnits: number;
  expectedPayablePaisa: number;
  billingMonth: string;
}): string {
  const payload = [
    params.utility,
    params.referenceNumber || 'UNSET',
    String(params.billedUnits),
    String(params.expectedPayablePaisa),
    params.billingMonth
  ].join('|');

  return `HQG-${params.utility}-${fnv1a32Hex(payload)}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildIntegritySealSvg(params: {
  sealCode: string;
  sroCode: string;
  issuedDate: string;
  highContrast?: boolean;
}): string {
  const seal = escapeXml(params.sealCode);
  const sro = escapeXml(params.sroCode);
  const date = escapeXml(params.issuedDate);
  const rectFill = params.highContrast ? '#ffffff' : '#ecfdf5';
  const stroke = params.highContrast ? '#000000' : '#065f46';
  const headingFill = params.highContrast ? '#000000' : '#065f46';
  const inkFill = params.highContrast ? '#000000' : '#0f172a';
  const subFill = params.highContrast ? '#000000' : '#334155';

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" class="hg-seal-svg" viewBox="0 0 320 96" role="img" aria-label="HaqGuard Offline Integrity Seal">',
    `<rect x="2" y="2" width="316" height="92" rx="10" fill="${rectFill}" stroke="${stroke}" stroke-width="2.5"/>`,
    `<circle cx="44" cy="48" r="24" fill="${stroke}"/>`,
    '<path d="M34 49l7 7 14-16" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
    `<text x="82" y="30" font-family="monospace" font-size="11" font-weight="700" fill="${headingFill}">HAQGUARD OFFLINE AUDIT SEAL</text>`,
    `<text x="82" y="52" font-family="monospace" font-size="14" font-weight="700" fill="${inkFill}">${seal}</text>`,
    `<text x="82" y="72" font-family="sans-serif" font-size="10" fill="${subFill}">${sro} | ${date}</text>`,
    '</svg>'
  ].join('');
}
