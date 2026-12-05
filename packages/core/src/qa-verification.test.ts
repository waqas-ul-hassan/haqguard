import { describe, expect, it } from 'vitest';
import {
  NEPRA_DATA,
  calculateBill,
  parseNumericInput,
  runHaqGuardAudit,
  type BillAuditInput
} from './index.js';

function makeBaseInput(overrides: Partial<BillAuditInput> = {}): BillAuditInput {
  return {
    utility: 'LESCO',
    referenceNumber: '12345678901234',
    billingMonth: '2026-06',
    billingDays: 30,
    phase: 1,
    sanctionedLoadKw: 1,
    billedUnits: 150,
    hasSixMonthProtectedHistory: false,
    isFiler: true,
    isCantonment: false,
    fpaPkrPerUnit: 0,
    qtaPkrPerUnit: 0,
    adjPaisa: 0,
    billedPtvFeePaisa: 0,
    meterStatusCode: 'NORMAL',
    isVacantPremises: false,
    billedDetectionOrAveragePaisa: 0,
    isTenantWithoutLandlordCnic: false,
    hasPendingWrittenComplaint: false,
    isGenuineHomeEventSpike: false,
    extractionSource: 'manual',
    ...overrides
  };
}

describe('FinTech Verification Checks #1–#6 (@haqguard/core)', () => {
  it('Check #1: 200 vs 201 Non-Telescopic Cliff exact integer-paisa math', () => {
    const u200 = calculateBill(makeBaseInput({ billedUnits: 200, sanctionedLoadKw: 1 }));
    expect(u200.category).toBe('unprotected');
    expect(u200.energyCostPaisa).toBe(200 * 2891);
    expect(u200.fixedChargePaisa).toBe(30000);
    expect(u200.fcSurchargePaisa).toBe(200 * 323);
    expect(u200.electricityDutyPaisa).toBe(9123);
    expect(u200.gstPaisa).toBe(122746);
    expect(u200.totalPayablePaisa).toBe(804669);

    const u201 = calculateBill(makeBaseInput({ billedUnits: 201, sanctionedLoadKw: 1 }));
    expect(u201.category).toBe('unprotected');
    expect(u201.energyCostPaisa).toBe(201 * 3310);
    expect(u201.fixedChargePaisa).toBe(35000);
    expect(u201.fcSurchargePaisa).toBe(201 * 323);
    expect(u201.electricityDutyPaisa).toBe(10505);
    expect(u201.gstPaisa).toBe(139633);
    expect(u201.totalPayablePaisa).toBe(915371);
    expect(u201.totalPayablePaisa - u200.totalPayablePaisa).toBe(110702);
  });

  it('Check #2: Protected 180u telescopic benefit and single 201u month in 6-month lookback flip', () => {
    const p180 = calculateBill(
      makeBaseInput({
        billedUnits: 180,
        sanctionedLoadKw: 1,
        hasSixMonthProtectedHistory: true,
        sixMonthUnitsHistory: [170, 180, 165, 190, 185, 195]
      })
    );
    expect(p180.category).toBe('protected');
    expect(p180.energyCostPaisa).toBe(100 * 1054 + 80 * 1301);
    expect(p180.fixedChargePaisa).toBe(30000);
    expect(p180.fcSurchargePaisa).toBe(180 * 43);
    expect(p180.totalPayablePaisa).toBe(295958);

    const brokenHistory = calculateBill(
      makeBaseInput({
        billedUnits: 180,
        sanctionedLoadKw: 1,
        hasSixMonthProtectedHistory: true,
        sixMonthUnitsHistory: [170, 180, 165, 201, 185, 195]
      })
    );
    expect(brokenHistory.category).toBe('unprotected');
    expect(brokenHistory.energyCostPaisa).toBe(180 * 2891);
    expect(brokenHistory.totalPayablePaisa).toBe(727796);
  });

  it('Check #3: Pro-Rata >30-Day Trap (218u / 35d -> 186.9u Protected) & unlocks complaint gate', () => {
    const audit = runHaqGuardAudit(
      makeBaseInput({
        billedUnits: 218,
        billingDays: 35,
        hasSixMonthProtectedHistory: true
      }),
      { humanApproved: true }
    );
    expect(audit.comparison.expected.normalizedUnits30d).toBe(186.9);
    expect(audit.comparison.expected.category).toBe('protected');
    expect(audit.findings.some((f) => f.ruleId === 'CSM_6_1_1_1_PRO_RATA')).toBe(true);
    expect(audit.complaintGate.complaintLocked).toBe(false);
    expect(audit.canUnlockEscalationPacket).toBe(true);
  });

  it('Check #4: Wall-meter inflation & 3-way disambiguator (5/6-digit rollover, MCO 4-reading sum, typo)', () => {
    const inflation = runHaqGuardAudit(
      makeBaseInput({
        billedUnits: 240,
        previousReading: 5000,
        billCurrentReading: 5240,
        wallMeterReading: 5190
      })
    );
    expect(inflation.wallCheck.wallMeterError).toBe(true);
    expect(inflation.wallCheck.wallMeterExcessUnits).toBe(50);

    const roll5 = runHaqGuardAudit(
      makeBaseInput({ billedUnits: 160, previousReading: 99920, billCurrentReading: 80 })
    );
    expect(roll5.wallCheck.rollover5Units).toBe(160);
    expect(roll5.wallCheck.disambiguationKind).toBe('ROLLOVER_CONFIRMED');

    const roll6 = runHaqGuardAudit(
      makeBaseInput({ billedUnits: 150, previousReading: 999900, billCurrentReading: 50 })
    );
    expect(roll6.wallCheck.rollover6Units).toBe(150);
    expect(roll6.wallCheck.disambiguationKind).toBe('ROLLOVER_CONFIRMED');

    const mco = runHaqGuardAudit(
      makeBaseInput({
        billedUnits: 155,
        previousReading: 4100,
        billCurrentReading: 75,
        mcoReadings: {
          oldMeterPrev: 4100,
          oldMeterFinal: 4180,
          newMeterInitial: 0,
          newMeterCurrent: 75
        }
      })
    );
    expect(mco.wallCheck.mcoSumUnits).toBe(155);
    expect(mco.wallCheck.disambiguationKind).toBe('MCO_VERIFIED');

    const typo = runHaqGuardAudit(
      makeBaseInput({ billedUnits: 80, previousReading: 5400, billCurrentReading: 5320 })
    );
    expect(typo.wallCheck.disambiguationKind).toBe('TYPO_OR_INVERSION');
  });

  it('Check #5: Signed negative FPA/QTA/trailing-minus ADJ, PTV fee flag, and KE MUCT + Cantonment Rs 0', () => {
    expect(parseNumericInput('-1.9857')).toBe(-1.9857);
    expect(parseNumericInput('1450-')).toBe(-1450);
    expect(parseNumericInput('۱۴۵۰-')).toBe(-1450);

    const adjPaisa = Math.round((parseNumericInput('1450-') ?? 0) * 100);
    const base = calculateBill(makeBaseInput({ billedUnits: 250, fpaPkrPerUnit: -1.9857 }));
    const withAdj = calculateBill(
      makeBaseInput({ billedUnits: 250, fpaPkrPerUnit: -1.9857, adjPaisa })
    );
    expect(withAdj.adjPaisa).toBe(-145000);
    expect(base.totalPayablePaisa - withAdj.totalPayablePaisa).toBe(145000);

    const ptvAudit = runHaqGuardAudit(makeBaseInput({ billedPtvFeePaisa: 3500 }));
    expect(ptvAudit.findings.some((f) => f.ruleId === 'PTV_FEE_ABOLISHED')).toBe(true);

    expect(calculateBill(makeBaseInput({ utility: 'KE', billedUnits: 100 })).muctPaisa).toBe(0);
    expect(calculateBill(makeBaseInput({ utility: 'KE', billedUnits: 150 })).muctPaisa).toBe(2000);
    expect(calculateBill(makeBaseInput({ utility: 'KE', billedUnits: 250 })).muctPaisa).toBe(4000);
    expect(calculateBill(makeBaseInput({ utility: 'KE', billedUnits: 350 })).muctPaisa).toBe(10000);
    expect(
      calculateBill(makeBaseInput({ utility: 'KE', billedUnits: 350, isCantonment: true })).muctPaisa
    ).toBe(0);
  });

  it('Check #6: All 14 utilities, HAZECO URL, AJKED 14-18 digits, >=5kW ToU, and Sec 235 ATL tax', () => {
    const expectedCodes = [
      'IESCO',
      'LESCO',
      'PESCO',
      'HAZECO',
      'GEPCO',
      'FESCO',
      'MEPCO',
      'HESCO',
      'SEPCO',
      'QESCO',
      'TESCO',
      'KE',
      'AJKED',
      'WPD_GB'
    ];
    expect(NEPRA_DATA.utilities.map((u) => u.code)).toEqual(expectedCodes);
    const hazeco = NEPRA_DATA.utilities.find((u) => u.code === 'HAZECO');
    expect(hazeco?.billPortalRef).toBe('bill.pitc.com.pk/hazecobill');

    const ajkedAudit = runHaqGuardAudit(
      makeBaseInput({ utility: 'AJKED', referenceNumber: '123456789012345678' })
    );
    expect(ajkedAudit.input.referenceNumber).toHaveLength(18);
    expect(ajkedAudit.utilityInfo.refLengthMin).toBe(14);
    expect(ajkedAudit.utilityInfo.refLengthMax).toBe(18);

    const touNonFiler = calculateBill(
      makeBaseInput({
        sanctionedLoadKw: 10,
        phase: 3,
        mdiKw: 4,
        billedUnits: 700,
        peakUnits: 300,
        offPeakUnits: 400,
        isFiler: false
      })
    );
    expect(touNonFiler.category).toBe('tou');
    expect(touNonFiler.energyCostPaisa).toBe(300 * 4685 + 400 * 3453);
    expect(touNonFiler.fixedChargePaisa).toBe(5 * 67500); // max(50% of 10kW = 5, MDI = 4) = 5kW
    const expectedPreTax =
      touNonFiler.energyCostPaisa +
      touNonFiler.fixedChargePaisa +
      touNonFiler.fcSurchargePaisa +
      touNonFiler.electricityDutyPaisa +
      touNonFiler.gstPaisa;
    expect(expectedPreTax).toBeGreaterThanOrEqual(2_500_000);
    expect(touNonFiler.sec235IncomeTaxPaisa).toBe(Math.round((expectedPreTax * 750) / 10000));

    const touFiler = calculateBill(
      makeBaseInput({
        sanctionedLoadKw: 10,
        phase: 3,
        mdiKw: 4,
        billedUnits: 700,
        peakUnits: 300,
        offPeakUnits: 400,
        isFiler: true
      })
    );
    expect(touFiler.sec235IncomeTaxPaisa).toBe(0);
  });
});
