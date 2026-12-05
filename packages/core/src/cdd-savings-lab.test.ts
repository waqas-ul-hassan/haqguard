import { describe, expect, it } from 'vitest';
import {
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
});
