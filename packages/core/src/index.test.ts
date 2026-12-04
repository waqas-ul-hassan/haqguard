import { describe, expect, it } from 'vitest';
import { APP_INFO, toAsciiDigits } from './index.js';

describe('@haqguard/core phase 1 smoke', () => {
  it('loads SRO metadata from JSON without hardcoded constants', () => {
    expect(APP_INFO.sro).toBe('S.R.O. 279(I)/2026');
    expect(APP_INFO.effectiveDate).toBe('2026-02-12');
  });

  it('normalizes Urdu and Arabic-Indic digits to ASCII', () => {
    expect(toAsciiDigits('۲۰۸')).toBe('208');
    expect(toAsciiDigits('١٢٬٣٤٥٫٦٧')).toBe('12345.67');
  });
});
