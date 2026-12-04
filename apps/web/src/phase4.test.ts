import { describe, expect, it } from 'vitest';
import { parseSpokenUrduNumber, runHaqGuardAudit } from '@haqguard/core';
import { BILL_PRESETS } from './lib/presets.js';
import { extractBillViaOptionalVision } from './lib/visionClient.js';
import { buildOfflineForecastSeries, fetchOpenMeteoWithOfflineFallback } from './lib/weather.js';

describe('@haqguard/web Phase 4 logic & presets', () => {
  it('audits all 4 quick presets with expected deterministic verdicts', () => {
    const byId = new Map(BILL_PRESETS.map((p) => [p.id, runHaqGuardAudit(p.input)]));

    const proRata = byId.get('pro_rata_trap')!;
    expect(proRata.comparison.protectedStatusLostByDaysTrap).toBe(true);
    expect(proRata.comparison.ptvViolationPaisa).toBe(3500);
    expect(proRata.complaintGate.complaintLocked).toBe(false);

    const lockedEvent = byId.get('genuine_event_lock')!;
    expect(lockedEvent.complaintGate.complaintLocked).toBe(true);
    expect(lockedEvent.trace.find((s) => s.step === 'gate_human_approval')?.status).toBe('locked');

    const wallMismatch = byId.get('wall_meter_inflation')!;
    expect(wallMismatch.wallCheck.wallMeterError).toBe(true);
    expect(wallMismatch.wallCheck.wallMeterExcessUnits).toBe(50);

    const vacant = byId.get('vacant_ss_shield')!;
    expect(vacant.findings.some((f) => f.ruleId === 'CSM_4_3_6_VACANT_SS_SHIELD')).toBe(true);
  });

  it('provides 30-day offline seasonal weather fallback when offline or fetch fails', async () => {
    const offline = buildOfflineForecastSeries('multan', 5, 30);
    expect(offline.source).toBe('offline_seasonal_fallback');
    expect(offline.dailyAvgTempC).toHaveLength(30);
    expect(offline.dailyAvgTempC[0]).toBeGreaterThan(30);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;

    try {
      const res = await fetchOpenMeteoWithOfflineFallback('lahore', 5, 30);
      expect(res.source).toBe('offline_seasonal_fallback');
      expect(res.dailyAvgTempC).toHaveLength(30);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects >350KB images in Vision client and falls back cleanly without API key', async () => {
    const oversized = new Uint8Array(350_001);
    const tooLarge = await extractBillViaOptionalVision({ imageBytes: oversized });
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.source).toBe('manual_fallback');

    const small = new Uint8Array(128);
    const noConfig = await extractBillViaOptionalVision({ imageBytes: small });
    expect(noConfig.ok).toBe(false);
    expect(noConfig.source).toBe('manual_fallback');
  });

  it('supports Urdu & Roman-Urdu voice transcript number parsing', () => {
    expect(parseSpokenUrduNumber('do sau aath')).toBe(208);
    expect(parseSpokenUrduNumber('دو سو اٹھارہ')).toBe(218);
  });
});
