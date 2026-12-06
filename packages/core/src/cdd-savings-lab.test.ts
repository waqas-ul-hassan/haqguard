import { describe, expect, it } from 'vitest';
import {
  NEPRA_DATA,
  PAKISTANI_APPLIANCES,
  buildPowerSmartIcs,
  calculateSixMonthPenalty,
  cdd,
  computeMinimumRescuePlan,
  projectWeatherWeightedSavings,
  simulateApplianceCuts
} from './index.js';

describe('CDD household savings lab', () => {
  it('detects heatwave linear traps and safely handles winter CDD', () => {
    const summer = projectWeatherWeightedSavings({ projectedUnits: 215, elapsedUnits: 98, elapsedDays: 14, elapsedCdd: 28, remainingCdd: 192, cycleDays: 30 });
    expect(summer.linearProjectedUnits).toBe(210);
    expect(summer.cddProjectedUnits).toBeGreaterThan(summer.linearProjectedUnits);
    expect(summer.breachStatus).toBe('BREACH');

    const winter = projectWeatherWeightedSavings({ projectedUnits: 135, elapsedUnits: 60, elapsedDays: 14, elapsedCdd: 0, remainingCdd: 0, cycleDays: 30 });
    expect(winter.cddProjectedUnits).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(winter.safeDailyBudgetKwh)).toBe(true);

    // Bug 2: safeDailyBudgetKwh = (200 - elapsedUnits) / remainingDays (6.1 for 102 kWh / 16 days)
    const midMonth = projectWeatherWeightedSavings({
      projectedUnits: 230,
      elapsedUnits: 102,
      elapsedDays: 14,
      elapsedCdd: 140,
      remainingCdd: 200,
      cycleDays: 30
    });
    expect(midMonth.safeDailyBudgetKwh).toBe(6.1);

    // Only 0.0 when elapsedUnits >= 200 or remainingDays === 0
    const over200 = projectWeatherWeightedSavings({ projectedUnits: 240, elapsedUnits: 205, elapsedDays: 14, cycleDays: 30 });
    expect(over200.safeDailyBudgetKwh).toBe(0);
    const noDaysLeft = projectWeatherWeightedSavings({ projectedUnits: 180, elapsedUnits: 102, elapsedDays: 30, cycleDays: 30 });
    expect(noDaysLeft.safeDailyBudgetKwh).toBe(0);
  });

  it('uses 24°C CDD base and calibrated protected-loss cliff band', () => {
    expect(cdd(24)).toBe(0);
    expect(cdd(40)).toBe(16);
    expect(calculateSixMonthPenalty(200)).toEqual({ penaltyMinRs: 0, penaltyMaxRs: 0, whatIfBreach: [] });
    const penalty = calculateSixMonthPenalty(201);
    expect(penalty.penaltyMinRs).toBeGreaterThan(0);
    expect(penalty.whatIfBreach).toHaveLength(6);
  });

  it('exports seven appliance presets and flips rescue status', () => {
    expect(PAKISTANI_APPLIANCES).toHaveLength(7);
    const cuts = computeMinimumRescuePlan({ projectedUnits: 225, daysRemaining: 15 });
    const map = Object.fromEntries(cuts.map((cut) => [cut.applianceId, cut.cutHoursPerDay]));
    const result = simulateApplianceCuts({ projectedUnits: 225, cutHoursPerDay: map, daysRemaining: 15 });
    expect(result.rescuesProtectedStatus).toBe(true);
    expect(result.simulatedUnits).toBeLessThanOrEqual(200);
  });

  it('generates RFC 5545 CRLF calendar with Day-25 and Day-30 reminders', () => {
    const ics = buildPowerSmartIcs({
      cycleStartDateIso: '2026-06-01', utility: 'LESCO', disco: 'LESCO', city: 'Lahore',
      targetUnits: 200, safeDailyBudgetKwh: 6.67, activeApplianceCuts: ['AC 2h/day']
    });
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('SUMMARY:Day-25 Power Smart Pre-Check\r\n');
    expect(ics).toContain('SUMMARY:Day-30 Power Smart Meter Snapshot\r\n');
    expect(ics).toContain('BEGIN:VALARM\r\n');
    expect(ics.endsWith('\r\n')).toBe(true);
  });

  it('R2.1: normalizes -0 to 0 across CDD projections and derives simulateApplianceCuts marginal rate from NEPRA_DATA', () => {
    const zeroProj = projectWeatherWeightedSavings({
      projectedUnits: -0,
      elapsedUnits: -0,
      elapsedDays: 0,
      elapsedCdd: 0,
      remainingCdd: 0,
      cycleDays: 30
    });
    expect(Object.is(zeroProj.linearProjectedUnits, -0)).toBe(false);
    expect(Object.is(zeroProj.cddProjectedUnits, -0)).toBe(false);
    expect(Object.is(zeroProj.deltaVsLinearKwh, -0)).toBe(false);

    const noBudget = projectWeatherWeightedSavings({
      projectedUnits: 210,
      elapsedUnits: 200,
      elapsedDays: 14,
      cycleDays: 30
    });
    expect(Object.is(noBudget.safeDailyBudgetKwh, -0)).toBe(false);
    expect(noBudget.safeDailyBudgetKwh).toBe(0);

    // Zero cuts -> 0 kWh and 0 Rs (never -0)
    const zeroSim = simulateApplianceCuts({
      projectedUnits: 230,
      cutHoursPerDay: { inverter_ac_1_5t: -0 },
      daysRemaining: 16
    });
    expect(Object.is(zeroSim.kwhSavedRemaining, -0)).toBe(false);
    expect(Object.is(zeroSim.directEnergySavingsRs, -0)).toBe(false);
    expect(zeroSim.kwhSavedRemaining).toBe(0);
    expect(zeroSim.directEnergySavingsRs).toBe(0);

    // Non-zero cut derives marginal rate strictly from NEPRA_DATA unprotected slab (201-300 @ 3310p + 323p FC + 18% GST)
    const cutSim = simulateApplianceCuts({
      projectedUnits: 230,
      cutHoursPerDay: { electric_iron: 2 },
      daysRemaining: 10
    });
    const expectedKwh = 20; // 1000W * 2h * 10d / 1000
    const slab = NEPRA_DATA.tariffs.unprotected.slabs.find(
      (s) => s.maxUnits === null || 230 <= s.maxUnits
    )!;
    const expectedRatePkr =
      ((slab.ratePaisa + NEPRA_DATA.tariffs.unprotected.fcSurchargePaisaPerUnit) *
        (1 + NEPRA_DATA.taxesAndSurcharges.gstBps / 10_000)) /
      100;
    expect(cutSim.kwhSavedRemaining).toBe(expectedKwh);
    expect(cutSim.directEnergySavingsRs).toBe(
      Number((expectedKwh * expectedRatePkr).toFixed(2))
    );
    expect(cutSim.directEnergySavingsRs).not.toBe(expectedKwh * 50);
  });
});
