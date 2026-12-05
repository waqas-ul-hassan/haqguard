import { describe, expect, it } from 'vitest';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  buildIntegritySealSvg,
  formatPaisaAsPkr,
  parseNumericInput,
  parseSpokenUrduNumber,
  runHaqGuardAudit,
  toAsciiDigits
} from './index.js';

describe('QA Audit Checks #13–#18 (@haqguard/core)', () => {
  it('Check #13: I18N_DICTIONARY has 100% key parity and all 14 utilities have Urdu names/notes', () => {
    const enKeys = Object.keys(I18N_DICTIONARY.en).sort();
    const urKeys = Object.keys(I18N_DICTIONARY.ur).sort();
    expect(urKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const val = I18N_DICTIONARY.ur[key as keyof typeof I18N_DICTIONARY.ur];
      expect(val.trim().length).toBeGreaterThan(0);
      if (key !== 'toggleLanguage') {
        expect(val).toMatch(/[\u0600-\u06FF]/);
      }
    }

    expect(NEPRA_DATA.utilities).toHaveLength(14);
    for (const u of NEPRA_DATA.utilities) {
      expect(u.nameUr).toMatch(/[\u0600-\u06FF]/);
      expect(u.noteUr).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('Check #14: Urdu/Arabic-Indic digits and signed negative adjustments normalize cleanly without NaN', () => {
    expect(toAsciiDigits('۲۰۸')).toBe('208');
    expect(toAsciiDigits('١٤٣١٨')).toBe('14318');
    expect(parseNumericInput('-۱۴۵۰')).toBe(-1450);
    expect(parseNumericInput('۱۴۵۰-')).toBe(-1450);
    expect(parseNumericInput('٫۲۵')).toBeNull();
    expect(parseNumericInput('۰٫۲۵')).toBe(0.25);

    expect(formatPaisaAsPkr(-145_000)).toBe('-Rs 1,450');
    expect(formatPaisaAsPkr(-145_000, true)).toBe('-Rs 1,450.00');
  });

  it('Check #16: parseSpokenUrduNumber parses Roman-Urdu, Urdu script, fractional dedh sau, and mixed digits', () => {
    expect(parseSpokenUrduNumber('do sau aath')).toBe(208);
    expect(parseSpokenUrduNumber('دو سو آٹھ')).toBe(208);
    expect(parseSpokenUrduNumber('dedh sau')).toBe(150);
    expect(parseSpokenUrduNumber('ڈیڑھ سو')).toBe(150);
    expect(parseSpokenUrduNumber('dhai sau')).toBe(250);
    expect(parseSpokenUrduNumber('2 سو 8')).toBe(208);
    expect(parseSpokenUrduNumber('۲ سو ۸')).toBe(208);
    expect(parseSpokenUrduNumber('')).toBeNull();
    expect(parseSpokenUrduNumber('hello world')).toBeNull();
  });

  it('Check #17: buildIntegritySealSvg highContrast mode renders pure black-on-white SVG', () => {
    const standardSvg = buildIntegritySealSvg({
      sealCode: 'HQG-LESCO-AABBCCDD',
      sroCode: NEPRA_DATA.meta.sro,
      issuedDate: '2026-06'
    });
    expect(standardSvg).toContain('class="hg-seal-svg"');
    expect(standardSvg).toContain('fill="#ecfdf5"');

    const sunlightSvg = buildIntegritySealSvg({
      sealCode: 'HQG-LESCO-AABBCCDD',
      sroCode: NEPRA_DATA.meta.sro,
      issuedDate: '2026-06',
      highContrast: true
    });
    expect(sunlightSvg).toContain('class="hg-seal-svg"');
    expect(sunlightSvg).toContain('fill="#ffffff" stroke="#000000"');
    expect(sunlightSvg).toContain('<circle cx="44" cy="48" r="24" fill="#000000"/>');
    expect(sunlightSvg).not.toContain('#ecfdf5');
    expect(sunlightSvg).not.toContain('#334155');

    const audit = runHaqGuardAudit(
      {
        utility: 'LESCO',
        referenceNumber: '14231100458912',
        billingMonth: '2026-06',
        billingDays: 35,
        phase: 1,
        sanctionedLoadKw: 1,
        billedUnits: 218,
        hasSixMonthProtectedHistory: true,
        isFiler: true,
        isCantonment: false,
        fpaPkrPerUnit: 0,
        qtaPkrPerUnit: 0,
        billedPtvFeePaisa: 3500,
        meterStatusCode: 'NORMAL',
        isVacantPremises: false,
        billedDetectionOrAveragePaisa: 0,
        isTenantWithoutLandlordCnic: false,
        hasPendingWrittenComplaint: false,
        isGenuineHomeEventSpike: false,
        extractionSource: 'manual'
      },
      { highContrast: true }
    );
    expect(audit.sealSvg).toContain('fill="#ffffff" stroke="#000000"');
  });
});
