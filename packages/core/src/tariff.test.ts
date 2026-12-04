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
});
