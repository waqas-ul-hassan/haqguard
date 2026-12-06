import { describe, expect, it } from 'vitest';
import {
  NEPRA_DATA,
  calculateBill,
  compareBillWithCsmProRata,
  type BillAuditInput
} from './index.js';

function makeInput(overrides: Partial<BillAuditInput> = {}): BillAuditInput {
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

describe('NEPRA S.R.O. 279(I)/2026 Regulatory Schedule & Integer-Paisa Math', () => {
  it('loads all 14 Pakistani utilities with HAZECO, KE, AJKED, and WPD_GB metadata', () => {
    expect(NEPRA_DATA.utilities).toHaveLength(14);
    const byCode = new Map(NEPRA_DATA.utilities.map((u) => [u.code, u]));
    expect(byCode.get('HAZECO')?.billPortalRef).toBe('bill.pitc.com.pk/hazecobill');
    expect(byCode.get('KE')?.smsShortcode).toBe('8119');
    expect(byCode.get('KE')?.whatsapp).toBe('923480000118');
    expect(byCode.get('AJKED')?.system).toBe('non-pitc');
    expect(byCode.get('AJKED')?.refLengthMax).toBe(18);
    expect(byCode.get('WPD_GB')?.system).toBe('non-pitc');
  });

  it('computes 200u Protected vs 201u Unprotected cliff accurately', () => {
    const protected200 = calculateBill(
      makeInput({ billedUnits: 200, hasSixMonthProtectedHistory: true, sanctionedLoadKw: 1 })
    );
    expect(protected200.category).toBe('protected');
    expect(protected200.energyCostPaisa).toBe(100 * 1054 + 100 * 1301);
    expect(protected200.fixedChargePaisa).toBe(30000);
    expect(protected200.fcSurchargePaisa).toBe(200 * 43);

    const unprotected201 = calculateBill(
      makeInput({ billedUnits: 201, hasSixMonthProtectedHistory: true, sanctionedLoadKw: 1 })
    );
    expect(unprotected201.category).toBe('unprotected');
    // Non-telescopic: ALL 201 units billed at Rs 33.10/u
    expect(unprotected201.energyCostPaisa).toBe(201 * 3310);
    expect(unprotected201.fixedChargePaisa).toBe(35000);
    expect(unprotected201.fcSurchargePaisa).toBe(201 * 323);
    expect(unprotected201.totalPayablePaisa - protected200.totalPayablePaisa).toBeGreaterThan(500_000);
  });

  it('denies Protected telescopic benefit when 6-month consecutive <=200u history is missing', () => {
    const unprotected180 = calculateBill(
      makeInput({ billedUnits: 180, hasSixMonthProtectedHistory: false, sanctionedLoadKw: 2 })
    );
    expect(unprotected180.category).toBe('unprotected');
    expect(unprotected180.energyCostPaisa).toBe(180 * 2891);
    expect(unprotected180.fixedChargePaisa).toBe(2 * 30000);
    expect(unprotected180.fcSurchargePaisa).toBe(180 * 323);
  });

  it('enforces Lifeline 1 kW 1-phase & 12-month <=100u eligibility and minimum charge', () => {
    const ll40 = calculateBill(
      makeInput({ billedUnits: 40, sanctionedLoadKw: 1, phase: 1, twelveMonthMaxUnits: 85 })
    );
    expect(ll40.category).toBe('lifeline');
    expect(ll40.energyCostPaisa).toBe(40 * 395);
    expect(ll40.fixedChargePaisa).toBe(0);
    expect(ll40.fcSurchargePaisa).toBe(0);

    // 51-100 Lifeline is non-telescopic (all 80u @ Rs 7.74)
    const ll80 = calculateBill(
      makeInput({ billedUnits: 80, sanctionedLoadKw: 1, phase: 1, twelveMonthMaxUnits: 90 })
    );
    expect(ll80.category).toBe('lifeline');
    expect(ll80.energyCostPaisa).toBe(80 * 774);

    // 1 unit Lifeline enforces Rs 75 minimum charge
    const ll1 = calculateBill(
      makeInput({ billedUnits: 1, sanctionedLoadKw: 1, phase: 1, twelveMonthMaxUnits: 50 })
    );
    expect(ll1.minChargeTopUpPaisa).toBe(7500 - 395);

    // 2 kW load disqualifies Lifeline even at 40 units
    const nonLifeline2kw = calculateBill(
      makeInput({ billedUnits: 40, sanctionedLoadKw: 2, phase: 1, twelveMonthMaxUnits: 80 })
    );
    expect(nonLifeline2kw.category).toBe('unprotected');

    // 12m max >100 disqualifies Lifeline
    const nonLifeline12m = calculateBill(
      makeInput({ billedUnits: 40, sanctionedLoadKw: 1, phase: 1, twelveMonthMaxUnits: 115 })
    );
    expect(nonLifeline12m.category).toBe('unprotected');
  });

  it('applies all Unprotected non-telescopic slabs correctly up to >700u', () => {
    const cases: Array<[number, number, number]> = [
      [80, 2244, 27500],
      [150, 2891, 30000],
      [250, 3310, 35000],
      [350, 3646, 40000],
      [450, 3895, 50000],
      [550, 4022, 67500],
      [650, 4185, 67500],
      [750, 4720, 67500]
    ];
    for (const [units, ratePaisa, fixedPerKwPaisa] of cases) {
      const bill = calculateBill(makeInput({ billedUnits: units, sanctionedLoadKw: 1 }));
      expect(bill.energyCostPaisa).toBe(units * ratePaisa);
      expect(bill.fixedChargePaisa).toBe(fixedPerKwPaisa);
    }
  });

  it('computes Time-of-Use (>=5 kW) flat peak/off-peak rates and max(50% load, MDI) fixed charge', () => {
    // 10 kW load, MDI 3 kW -> fixed billed on max(5, 3) = 5 kW
    const touLowMdi = calculateBill(
      makeInput({
        sanctionedLoadKw: 10,
        phase: 3,
        mdiKw: 3,
        billedUnits: 500,
        peakUnits: 120,
        offPeakUnits: 380
      })
    );
    expect(touLowMdi.category).toBe('tou');
    expect(touLowMdi.energyCostPaisa).toBe(120 * 4685 + 380 * 3453);
    expect(touLowMdi.fixedChargePaisa).toBe(5 * 67500);

    // 10 kW load, MDI 8 kW -> fixed billed on max(5, 8) = 8 kW
    const touHighMdi = calculateBill(
      makeInput({
        sanctionedLoadKw: 10,
        phase: 3,
        mdiKw: 8,
        billedUnits: 500,
        peakUnits: 120,
        offPeakUnits: 380
      })
    );
    expect(touHighMdi.fixedChargePaisa).toBe(8 * 67500);
  });

  it('supports negative FPA/QTA credits such as -1.9857 PKR/u without tax floor underflow', () => {
    const baseline = calculateBill(makeInput({ billedUnits: 250 }));
    const withNegativeQta = calculateBill(
      makeInput({ billedUnits: 250, qtaPkrPerUnit: -1.9857 })
    );
    expect(withNegativeQta.qtaPaisa).toBe(Math.round(250 * -1.9857 * 100));
    expect(withNegativeQta.totalPayablePaisa).toBeLessThan(baseline.totalPayablePaisa);
  });

  it('enforces Sec 235 Income Tax 7.5% for Non-Filers >= Rs 25,000 and 0% for Filers', () => {
    const nonFilerHigh = calculateBill(
      makeInput({ billedUnits: 600, sanctionedLoadKw: 3, isFiler: false })
    );
    expect(nonFilerHigh.sec235IncomeTaxPaisa).toBeGreaterThan(0);

    const filerHigh = calculateBill(
      makeInput({ billedUnits: 600, sanctionedLoadKw: 3, isFiler: true })
    );
    expect(filerHigh.sec235IncomeTaxPaisa).toBe(0);

    const nonFilerLow = calculateBill(
      makeInput({ billedUnits: 150, sanctionedLoadKw: 1, isFiler: false })
    );
    expect(nonFilerLow.sec235IncomeTaxPaisa).toBe(0);
  });

  it('checks K-Electric MUCT brackets & Cantonment exemption plus PTV Rs 0 rule', () => {
    expect(calculateBill(makeInput({ utility: 'KE', billedUnits: 100 })).muctPaisa).toBe(0);
    expect(calculateBill(makeInput({ utility: 'KE', billedUnits: 150 })).muctPaisa).toBe(2000);
    expect(calculateBill(makeInput({ utility: 'KE', billedUnits: 250 })).muctPaisa).toBe(4000);
    expect(calculateBill(makeInput({ utility: 'KE', billedUnits: 350 })).muctPaisa).toBe(10000);
    expect(
      calculateBill(makeInput({ utility: 'KE', billedUnits: 350, isCantonment: true })).muctPaisa
    ).toBe(0);

    const ptvAudit = compareBillWithCsmProRata(makeInput({ billedPtvFeePaisa: 3500 }));
    expect(ptvAudit.expected.ptvFeePaisa).toBe(0);
    expect(ptvAudit.ptvViolationPaisa).toBe(3500);
  });

  it('R4.2: defaults includeProvincialED to false, applies variable-only 1.5% ED when enabled, enforces Protected Rs 0.43/u FC surcharge, CSM 6.1.1.1 Math.floor + carryForwardUnits, and 0u fixed/min charges', () => {
    // 1) includeProvincialED defaults to false (0 ED)
    const defaultBill = calculateBill(
      makeInput({ billedUnits: 180, sanctionedLoadKw: 3, fpaPkrPerUnit: 1.5, qtaPkrPerUnit: -0.5 })
    );
    expect(defaultBill.includeProvincialED).toBe(false);
    expect(defaultBill.electricityDutyPaisa).toBe(0);

    // 2) When includeProvincialED: true, ED applies strictly to variable energy + FPA + QTA (never fixed charges)
    const edLowLoad = calculateBill(
      makeInput({
        billedUnits: 180,
        sanctionedLoadKw: 1,
        fpaPkrPerUnit: 1.5,
        qtaPkrPerUnit: -0.5,
        includeProvincialED: true
      })
    );
    const edHighLoad = calculateBill(
      makeInput({
        billedUnits: 180,
        sanctionedLoadKw: 4,
        fpaPkrPerUnit: 1.5,
        qtaPkrPerUnit: -0.5,
        includeProvincialED: true
      })
    );
    const expectedVarBase = edLowLoad.energyCostPaisa + edLowLoad.fpaPaisa + edLowLoad.qtaPaisa;
    const expectedEd = Math.round(
      (expectedVarBase * NEPRA_DATA.taxesAndSurcharges.electricityDutyBps) / 10000
    );
    expect(edLowLoad.includeProvincialED).toBe(true);
    expect(edLowLoad.electricityDutyPaisa).toBe(expectedEd);
    expect(edHighLoad.fixedChargePaisa).toBeGreaterThan(edLowLoad.fixedChargePaisa);
    expect(edHighLoad.electricityDutyPaisa).toBe(edLowLoad.electricityDutyPaisa);

    // 3) Protected Rs 0.43/u FC surcharge from NEPRA_DATA
    const protectedBill = calculateBill(
      makeInput({ billedUnits: 160, hasSixMonthProtectedHistory: true, sanctionedLoadKw: 1 })
    );
    expect(protectedBill.category).toBe('protected');
    expect(protectedBill.fcSurchargePaisa).toBe(
      160 * NEPRA_DATA.tariffs.protected.fcSurchargePaisaPerUnit
    );

    // 4) CSM 6.1.1.1 Math.floor + carryForwardUnits
    // 234u / 35d -> 200.57 -> Math.floor = 200 -> remains Protected, carryForwardUnits = 34
    const edge234 = calculateBill(
      makeInput({ billedUnits: 234, billingDays: 35, hasSixMonthProtectedHistory: true })
    );
    expect(edge234.category).toBe('protected');
    expect(edge234.carryForwardUnits).toBe(34);

    // 218u / 35d -> normalizedUnits30d = 186.9, Math.floor = 186, carryForwardUnits = 32
    const edge218 = calculateBill(
      makeInput({ billedUnits: 218, billingDays: 35, hasSixMonthProtectedHistory: true })
    );
    expect(edge218.category).toBe('protected');
    expect(edge218.normalizedUnits30d).toBe(186.9);
    expect(edge218.carryForwardUnits).toBe(32);

    // Standard 30-day cycle -> carryForwardUnits = 0
    expect(protectedBill.carryForwardUnits).toBe(0);

    // 5) 0u Lifeline (Rs 75 1Ph / Rs 150 3Ph) vs Protected (Rs 200/kW) / Unprotected (Rs 275/kW) with 0 ED
    const zeroLl1Ph = calculateBill(
      makeInput({
        billedUnits: 0,
        sanctionedLoadKw: 1,
        phase: 1,
        twelveMonthMaxUnits: 0,
        includeProvincialED: true
      })
    );
    expect(zeroLl1Ph.category).toBe('lifeline');
    expect(zeroLl1Ph.fixedChargePaisa).toBe(NEPRA_DATA.tariffs.lifeline.fixedChargePerKwPaisa);
    expect(zeroLl1Ph.minChargeTopUpPaisa).toBe(NEPRA_DATA.tariffs.lifeline.minCharge1PhPaisa);
    expect(zeroLl1Ph.electricityDutyPaisa).toBe(0);

    // Note: phase 3 disqualifies Lifeline per requiredPhase=1, so verify 3Ph Lifeline/Unprotected minCharge & Protected/Unprotected 0u fixed charges
    const zeroProtected = calculateBill(
      makeInput({
        billedUnits: 0,
        sanctionedLoadKw: 2,
        phase: 1,
        hasSixMonthProtectedHistory: true,
        includeProvincialED: true
      })
    );
    expect(zeroProtected.category).toBe('protected');
    expect(zeroProtected.fixedChargePaisa).toBe(
      2 * NEPRA_DATA.tariffs.protected.slabs[0]!.fixedChargePerKwPaisa
    );
    expect(zeroProtected.electricityDutyPaisa).toBe(0);

    const zeroUnprotected1Ph = calculateBill(
      makeInput({
        billedUnits: 0,
        sanctionedLoadKw: 2,
        phase: 1,
        hasSixMonthProtectedHistory: false,
        includeProvincialED: true
      })
    );
    expect(zeroUnprotected1Ph.category).toBe('unprotected');
    expect(zeroUnprotected1Ph.fixedChargePaisa).toBe(
      2 * NEPRA_DATA.tariffs.unprotected.slabs[0]!.fixedChargePerKwPaisa
    );
    expect(zeroUnprotected1Ph.electricityDutyPaisa).toBe(0);
  });
});
