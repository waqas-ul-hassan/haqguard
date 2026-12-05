import { computeSixMonthProtectedCliff } from './cdd.js';
import type { WallMeterDisambiguationResult } from './csm.js';
import { NEPRA_DATA } from './data.js';
import { formatPaisaAsPkr } from './parser.js';
import type { BillAuditInput, UtilityCode } from './schemas.js';
import { calculateBill, type BillComparisonResult } from './tariff.js';

export interface ComplaintGateEvaluation {
  complaintLocked: boolean;
  lockReason: 'NONE' | 'GENUINE_USAGE_MATCH';
  readingsMatch: boolean;
  daysWithinStandard: boolean;
  tariffMathValid: boolean;
  titleEn: string;
  titleUr: string;
  guidanceEn: string;
  guidanceUr: string;
}

export interface EventBreakEvenInput {
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  typicalMonthlyUnits: number;
  eventSpikeUnits: number;
  backupCostPaisa?: number;
  secondMeterConnectionCostPaisa?: number;
  combinedMonthlyUnits?: number;
  isFiler?: boolean;
}

export interface EventBreakEvenAndRoiResult {
  sixMonthCliffPenaltyPaisa: number;
  backupEventCostPaisa: number;
  netBreakEvenSavingsPaisa: number;
  backupJustified: boolean;
  powerSmartDay30AdvisoryEn: string;
  powerSmartDay30AdvisoryUr: string;
  secondMeter: {
    legalBasis: string;
    combinedMonthlyUnits: number;
    meterAUnits: number;
    meterBUnits: number;
    singleMeterMonthlyPaisa: number;
    twoMetersMonthlyPaisa: number;
    monthlySavingsPaisa: number;
    annualSavingsPaisa: number;
    connectionCostPaisa: number;
    paybackMonths: number | null;
    viable: boolean;
  };
  summaryEn: string;
  summaryUr: string;
}

export function evaluateComplaintGate(
  input: BillAuditInput,
  comparison: BillComparisonResult,
  wallCheck: WallMeterDisambiguationResult
): ComplaintGateEvaluation {
  const tolerance = NEPRA_DATA.csmRules.wallMeterToleranceKwh;
  const stdDays = NEPRA_DATA.csmRules.standardBillingDays;

  const readingsMatch =
    input.wallMeterReading !== undefined && input.billCurrentReading !== undefined
      ? Math.abs(input.billCurrentReading - input.wallMeterReading) <= tolerance
      : !wallCheck.wallMeterError;

  const daysWithinStandard = input.billingDays <= stdDays;
  const tariffMathValid =
    comparison.billedVariancePaisa === null ||
    Math.abs(comparison.billedVariancePaisa) <= 500;

  const noOtherViolations =
    comparison.ptvViolationPaisa === 0 &&
    !input.isVacantPremises &&
    input.meterStatusCode !== 'SS' &&
    input.billedDetectionOrAveragePaisa === 0;

  const hasVerifiedReadingMatch =
    input.wallMeterReading !== undefined &&
    input.billCurrentReading !== undefined &&
    readingsMatch;

  const shouldLock =
    input.isGenuineHomeEventSpike ||
    (hasVerifiedReadingMatch &&
      daysWithinStandard &&
      tariffMathValid &&
      noOtherViolations);

  if (shouldLock) {
    return {
      complaintLocked: true,
      lockReason: 'GENUINE_USAGE_MATCH',
      readingsMatch,
      daysWithinStandard,
      tariffMathValid,
      titleEn: 'Complaint Locked — Verified Genuine Usage (Anti-Abuse Guard)',
      titleUr: 'شکایت بند ہے — اصل میٹر ریڈنگ اور بل درست ہیں',
      guidanceEn:
        'Your wall meter matches the bill, billing days are <= 30, and NEPRA S.R.O. 279 math is valid. Filing a false SDO/CCMS dispute wastes escalation rights. Use CSM 6.8.2 installments (0% 1st installment), Event Break-Even backup, or 2nd Legal Meter ROI.',
      guidanceUr:
        'آپ کے دیوار میٹر کی ریڈنگ، بل کے دن (30 یا کم) اور نیپرا حساب بالکل درست ہیں۔ غلط شکایت درج کرنے کے بجائے CSM 6.8.2 اقساط (پہلی قسط 0% مارک اپ)، ایونٹ بریک ایون یا دوسرے قانونی میٹر کا فائدہ دیکھیں۔'
    };
  }

  return {
    complaintLocked: false,
    lockReason: 'NONE',
    readingsMatch,
    daysWithinStandard,
    tariffMathValid,
    titleEn: 'Discrepancy Eligible for Citizen Escalation',
    titleUr: 'بل میں فرق پایا گیا — شکایت کے لیے اہل',
    guidanceEn:
      'Billing discrepancy or CSM violation detected. Review evidence and complete the Human Approval Gate to unlock your SDO/CCMS/Wafaqi Mohtasib packet.',
    guidanceUr:
      'بل یا قانون میں خامی پائی گئی ہے۔ ثبوت دیکھ کر انسانی منظوری کے بعد اپنا ایس ڈی او / سی سی ایم ایس / وفاقی محتسب پیکیٹ حاصل کریں۔'
  };
}

export function evaluateEventBreakEvenAndSecondMeterRoi(
  input: EventBreakEvenInput
): EventBreakEvenAndRoiResult {
  const utility = input.utility ?? 'LESCO';
  const sanctionedLoadKw = input.sanctionedLoadKw ?? 1;
  const isFiler = input.isFiler ?? true;
  const backupEventCostPaisa =
    input.backupCostPaisa ?? NEPRA_DATA.cddDefaults.defaultBackupEventCostPaisa;
  const connectionCostPaisa =
    input.secondMeterConnectionCostPaisa ??
    NEPRA_DATA.cddDefaults.defaultSecondMeterConnectionCostPaisa;

  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const spikeTotalUnits = Math.max(
    protectedCap + 1,
    input.typicalMonthlyUnits + input.eventSpikeUnits
  );

  const cliff = computeSixMonthProtectedCliff({
    utility,
    sanctionedLoadKw,
    typicalMonthlyUnits: input.typicalMonthlyUnits,
    spikeMonthUnits: spikeTotalUnits,
    isFiler
  });

  const netBreakEvenSavingsPaisa = cliff.totalPenaltyPaisa - backupEventCostPaisa;
  const backupJustified = netBreakEvenSavingsPaisa > 0;

  const combinedUnits =
    input.combinedMonthlyUnits ??
    Math.max(protectedCap + 40, input.typicalMonthlyUnits + Math.round(input.eventSpikeUnits));

  const baseBillInput: BillAuditInput = {
    utility,
    referenceNumber: '',
    billingMonth: '2026-06',
    billingDays: NEPRA_DATA.csmRules.standardBillingDays,
    phase: 1,
    sanctionedLoadKw,
    billedUnits: combinedUnits,
    hasSixMonthProtectedHistory: false,
    isFiler,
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
    extractionSource: 'manual'
  };

  const singleMeterBill = calculateBill({
    ...baseBillInput,
    billedUnits: combinedUnits,
    hasSixMonthProtectedHistory: false
  });

  const meterAUnits = Math.floor(combinedUnits / 2);
  const meterBUnits = Math.ceil(combinedUnits / 2);
  const splitProtectedEligible = meterBUnits <= protectedCap;

  const meterABill = calculateBill({
    ...baseBillInput,
    billedUnits: meterAUnits,
    hasSixMonthProtectedHistory: splitProtectedEligible
  });
  const meterBBill = calculateBill({
    ...baseBillInput,
    billedUnits: meterBUnits,
    hasSixMonthProtectedHistory: splitProtectedEligible
  });

  const twoMetersMonthlyPaisa = meterABill.totalPayablePaisa + meterBBill.totalPayablePaisa;
  const monthlySavingsPaisa = Math.max(
    0,
    singleMeterBill.totalPayablePaisa - twoMetersMonthlyPaisa
  );
  const annualSavingsPaisa = monthlySavingsPaisa * 12;
  const paybackMonths =
    monthlySavingsPaisa > 0 ? Math.ceil(connectionCostPaisa / monthlySavingsPaisa) : null;

  return {
    sixMonthCliffPenaltyPaisa: cliff.totalPenaltyPaisa,
    backupEventCostPaisa,
    netBreakEvenSavingsPaisa,
    backupJustified,
    powerSmartDay30AdvisoryEn:
      'Submit your wall-meter reading on Day 30 in the Power Smart App to stop CSM 6.1.1.1 >30-day cycle inflation from pushing borderline usage above 200 units.',
    powerSmartDay30AdvisoryUr:
      '30ویں دن پاور اسمارٹ ایپ پر میٹر ریڈنگ جمع کروائیں تاکہ 30 دن سے زائد بلنگ سائیکل آپ کے یونٹس 200 سے اوپر نہ دھکیلے۔',
    secondMeter: {
      legalBasis: NEPRA_DATA.meta.secondMeterClarificationRef,
      combinedMonthlyUnits: combinedUnits,
      meterAUnits,
      meterBUnits,
      singleMeterMonthlyPaisa: singleMeterBill.totalPayablePaisa,
      twoMetersMonthlyPaisa,
      monthlySavingsPaisa,
      annualSavingsPaisa,
      connectionCostPaisa,
      paybackMonths,
      viable: monthlySavingsPaisa > 0 && splitProtectedEligible
    },
    summaryEn: `Event 2-day backup (${formatPaisaAsPkr(backupEventCostPaisa)}) avoids ${formatPaisaAsPkr(cliff.totalPenaltyPaisa)} 6-month Protected loss (net ${formatPaisaAsPkr(netBreakEvenSavingsPaisa)} saved). Splitting ${combinedUnits}u across 2 legal meters saves ${formatPaisaAsPkr(monthlySavingsPaisa)}/mo.`,
    summaryUr: `تقریب کے دوران ${formatPaisaAsPkr(backupEventCostPaisa)} کا متبادل بیک اپ 6 ماہ کے ${formatPaisaAsPkr(cliff.totalPenaltyPaisa)} نقصان سے بچاتا ہے۔ ${combinedUnits} یونٹ دو قانونی میٹروں پر تقسیم کرنے سے ماہانہ ${formatPaisaAsPkr(monthlySavingsPaisa)} بچت ہوتی ہے۔`
  };
}
