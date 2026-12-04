import { describe, expect, it } from 'vitest';
import { APP_INFO, toAsciiDigits } from '@haqguard/core';

describe('@haqguard/web phase 1 smoke', () => {
  it('resolves workspace core metadata and digit normalization', () => {
    expect(APP_INFO.name).toBe('HaqGuard');
    expect(toAsciiDigits('۲۱۸')).toBe('218');
  });
});
