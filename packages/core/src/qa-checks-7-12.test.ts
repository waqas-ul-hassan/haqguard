import { describe, expect, it } from 'vitest';
import {
  NEPRA_DATA,
  calibrateHouseholdThermalModel,
  computeSixMonthProtectedCliff,
  evaluateEventBreakEvenAndSecondMeterRoi,
  generatePowerSmartIcs,
  predictMonthUnitsWithCdd,
  runHaqGuardAudit,
  simulateApplianceCuts
} from './index.js';

describe('QA Audit Checks #7–#12 (@haqguard/core)', () => {
  it('Check #7: Calibrates U_base (winter min) & k_heat and runs offline seasonal fallback across all cities', () => {
    const history12 = [120, 125, 132, 155, 205, 258, 248, 236, 202, 162, 134, 122];
    const cal = calibrateHouseholdThermalModel(history12, 'lahore');

    expect(cal.uBase).toBe(120);
    expect(cal.kHeat).toBeGreaterThan(0);
    expect(cal.cityProfile.id).toBe('lahore');

    // Offline seasonal fallback (no dailyAvgTempC array provided) works cleanly for every city
    for (const city of NEPRA_DATA.cddDefaults.cityClimateProfiles) {
      const pred = predictMonthUnitsWithCdd({
        uBase: cal.uBase,
        kHeat: cal.kHeat,
        cityId: city.id,
        monthIndex0: 5, // June
        meterStartReading: 5000
      });
      expect(pred.totalCdd).toBeGreaterThanOrEqual(0);
      expect(pred.projectedTotalUnits).toBeGreaterThanOrEqual(cal.uBase);
    }
  });

  it('Check #8: Mid-month Day-14 snapshot fuses measured (R1-R0) with remaining CDD forecast vs naive linear', () => {
    // Days 1-14: mild 28C (2 CDD/day = 28 CDD elapsed); Days 15-30: heatwave 38C (12 CDD/day = 192 CDD remaining)
    const heatwaveTemps = [
      ...Array.from({ length: 14 }, () => 28),
      ...Array.from({ length: 16 }, () => 38)
    ];

    const pred = predictMonthUnitsWithCdd({
      uBase: 120,
      kHeat: 0.8,
      cityId: 'lahore',
      monthIndex0: 5,
      dailyAvgTempC: heatwaveTemps,
      cycleDays: 30,
      meterStartReading: 5000,
      midMonthReading: 5098,
      daysElapsed: 14
    });

    expect(pred.totalCdd).toBe(220);
    expect(pred.elapsedCdd).toBe(28);
    expect(pred.remainingCdd).toBe(192);
    expect(pred.elapsedUnits).toBe(98);
    // Naive linear extrapolates 98 * 30 / 14 = 210 units (underestimates heatwave!)
    expect(pred.naiveLinearUnits).toBe(210);
    const naive = pred.naiveLinearUnits!;
    // Weather-weighted CDD fusion captures the 192 remaining heatwave CDD
    expect(pred.projectedTotalUnits).toBeGreaterThan(naive);
    expect(pred.projectedTotalUnits - naive).toBeGreaterThanOrEqual(30);
    expect(pred.protectedRiskLevel).toBe('DANGER');
  });

  it('Check #9: 6-month Protected-loss cliff computes ~Rs 23,533 (2kW/180u) and Rs 25,409 (2kW/200u) + full S.R.O. 279 totals', () => {
    const cliff180 = computeSixMonthProtectedCliff({
      utility: 'IESCO',
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 180,
      spikeMonthUnits: 201,
      isFiler: true
    });

    expect(cliff180.months).toHaveLength(6);
    expect(Math.round(cliff180.tariffAndGstPenaltyPaisa / 100)).toBe(23_533); // Rs 23,533 (Energy + Fixed + 18% GST)
    expect(cliff180.totalPenaltyPaisa).toBeGreaterThan(cliff180.tariffAndGstPenaltyPaisa);

    const cliff200 = computeSixMonthProtectedCliff({
      utility: 'IESCO',
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 200,
      spikeMonthUnits: 201,
      isFiler: true
    });

    expect(cliff200.months).toHaveLength(6);
    expect(Math.round(cliff200.tariffAndGstPenaltyPaisa / 100)).toBe(25_409); // Rs 25,409 (Energy + Fixed + 18% GST)

    // Higher sanctioned load increases fixed charge penalty across 1-4 kW
    const cliff1kw = computeSixMonthProtectedCliff({
      utility: 'IESCO',
      sanctionedLoadKw: 1,
      typicalMonthlyUnits: 180,
      spikeMonthUnits: 205
    });
    const cliff4kw = computeSixMonthProtectedCliff({
      utility: 'IESCO',
      sanctionedLoadKw: 4,
      typicalMonthlyUnits: 180,
      spikeMonthUnits: 205
    });
    expect(cliff4kw.totalPenaltyPaisa).toBeGreaterThan(cliff1kw.totalPenaltyPaisa);
  });

  it('Check #10: Simulates all 6 Pakistani appliances and generates RFC-5545 Power Smart App .ics reminder', () => {
    expect(NEPRA_DATA.cddDefaults.appliances.map((a) => a.id)).toEqual([
      'inverter_ac_1_5t',
      'electric_iron',
      'water_motor_1hp',
      'air_cooler',
      'ceiling_fan',
      'led_bulb'
    ]);

    const simZero = simulateApplianceCuts({
      projectedUnits: 225,
      cuts: NEPRA_DATA.cddDefaults.appliances.map((a) => ({
        applianceId: a.id,
        cutHoursPerDay: 0,
        daysRemaining: 16
      })),
      utility: 'IESCO',
      sanctionedLoadKw: 2,
      hasSixMonthProtectedHistory: true,
      isFiler: true
    });
    expect(simZero.projectedAfterUnits).toBe(225);
    expect(simZero.savedProtectedCliff).toBe(false);

    // Cut all 6 appliances using their configured defaultCutHoursPerDay over 16 remaining days
    // 1000W*2h + 1000W*0.5h + 750W*0.5h + 150W*4h + 80W*4h + 12W*6h = 3.867 kW * 16d = 61.872 kWh
    const simCut = simulateApplianceCuts({
      projectedUnits: 225,
      cuts: NEPRA_DATA.cddDefaults.appliances.map((a) => ({
        applianceId: a.id,
        cutHoursPerDay: a.defaultCutHoursPerDay,
        daysRemaining: 16
      })),
      utility: 'IESCO',
      sanctionedLoadKw: 2,
      hasSixMonthProtectedHistory: true,
      isFiler: true
    });

    expect(simCut.breakdowns).toHaveLength(6);
    expect(simCut.totalSavedKwh).toBeCloseTo(61.9, 1);
    expect(simCut.projectedAfterUnits).toBe(163);
    expect(simCut.savedProtectedCliff).toBe(true);
    expect(simCut.monthlyDirectSavingsPaisa).toBeGreaterThan(0);
    expect(simCut.sixMonthPenaltyAvoidedPaisa).toBeGreaterThan(2_000_000);

    const ics = generatePowerSmartIcs({
      reminderDateIso: '2026-06-30',
      utility: 'IESCO',
      referenceNumber: '09112233445566'
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260630');
    expect(ics).toContain('Power Smart App');
    expect(ics).toContain('END:VEVENT');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('Check #11: Genuine home event locks complaint gate and calculates net break-even savings vs backup cost', () => {
    const audit = runHaqGuardAudit({
      utility: 'IESCO',
      referenceNumber: '09112233445566',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 245,
      previousReading: 5000,
      billCurrentReading: 5245,
      wallMeterReading: 5245,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: true,
      extractionSource: 'manual'
    });

    expect(audit.complaintGate.complaintLocked).toBe(true);
    expect(audit.canUnlockEscalationPacket).toBe(false);
    expect(
      `${audit.complaintGate.titleEn} ${audit.complaintGate.guidanceEn}`.toLowerCase()
    ).toContain('genuine');

    const firewall = evaluateEventBreakEvenAndSecondMeterRoi({
      utility: 'IESCO',
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 180,
      eventSpikeUnits: 245,
      backupCostPaisa: 400_000,
      secondMeterConnectionCostPaisa: 3_200_000,
      combinedMonthlyUnits: 260,
      isFiler: true
    });

    expect(firewall.backupEventCostPaisa).toBe(400_000);
    expect(firewall.sixMonthCliffPenaltyPaisa).toBeGreaterThan(2_350_000);
    expect(firewall.netBreakEvenSavingsPaisa).toBe(
      firewall.sixMonthCliffPenaltyPaisa - firewall.backupEventCostPaisa
    );
    expect(firewall.backupJustified).toBe(true);
  });

  it('Check #12: 2nd Legal Meter ROI splits 260u -> 130u + 130u with exact savings, payback & June 2025 citation', () => {
    const res = evaluateEventBreakEvenAndSecondMeterRoi({
      utility: 'IESCO',
      sanctionedLoadKw: 1,
      typicalMonthlyUnits: 180,
      eventSpikeUnits: 245,
      combinedMonthlyUnits: 260,
      secondMeterConnectionCostPaisa: 3_200_000,
      isFiler: true
    });

    expect(res.secondMeter.meterAUnits).toBe(130);
    expect(res.secondMeter.meterBUnits).toBe(130);
    expect(res.secondMeter.singleMeterMonthlyPaisa).toBeGreaterThan(res.secondMeter.twoMetersMonthlyPaisa);
    expect(res.secondMeter.monthlySavingsPaisa).toBe(
      res.secondMeter.singleMeterMonthlyPaisa - res.secondMeter.twoMetersMonthlyPaisa
    );
    expect(res.secondMeter.annualSavingsPaisa).toBe(res.secondMeter.monthlySavingsPaisa * 12);
    expect(res.secondMeter.paybackMonths).toBeGreaterThan(0);
    expect(res.secondMeter.paybackMonths).toBeLessThan(12);
    expect(res.secondMeter.viable).toBe(true);
    expect(res.secondMeter.legalBasis).toContain('Power Division Clarification (June 2025)');
    expect(res.secondMeter.legalBasis).toContain('CSM 2.8.2');
  });
});
