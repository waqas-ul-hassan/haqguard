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

export interface EventBreakEvenCalculationInput {
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  typicalMonthlyUnits?: number;
  eventSpikeUnits?: number;
  eventDays?: number;
  dailyBackupCostPaisa?: number;
  backupCostPaisa?: number;
  isFiler?: boolean;
}

export interface EventBreakEvenResult {
  eventDays: number;
  spikeTotalUnits: number;
  backupCostPaisa: number;
  backupCostRs: number;
  sixMonthCliffLossPaisa: number;
  sixMonthCliffLossRs: number;
  netSavingsPaisa: number;
  netSavingsRs: number;
  breakEvenRatio: number;
  backupRecommended: boolean;
  summaryEn: string;
  summaryUr: string;
}

export interface EventFirewallPreset {
  readonly id: string;
  readonly labelEn: string;
  readonly labelUr: string;
  readonly descriptionEn: string;
  readonly descriptionUr: string;
  readonly input: EventBreakEvenCalculationInput;
}

export const EVENT_FIREWALL_PRESETS: readonly EventFirewallPreset[] = Object.freeze([
  Object.freeze({
    id: 'mehndi_walima_2day',
    labelEn: '2-Day Wedding / Mehndi-Walima',
    labelUr: '2 روزہ شادی / مہندی ولیمہ تقریب',
    descriptionEn: 'Extra lighting, sound & iron load (+75 kWh) vs 2-day generator/UPS backup.',
    descriptionUr: 'شادی کی اضافی لائٹس اور استری (+75 یونٹ) بمقابلہ 2 دن کا جنریٹر/یو پی ایس بیک اپ۔',
    input: Object.freeze({
      utility: 'LESCO' as UtilityCode,
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 180,
      eventSpikeUnits: 75,
      eventDays: 2,
      backupCostPaisa: 400_000,
      isFiler: true
    })
  }),
  Object.freeze({
    id: 'eid_guests_2day',
    labelEn: '2-Day Eid Family Gathering',
    labelUr: '2 روزہ عید فیملی اجتماع',
    descriptionEn: 'Guest room AC & water motor spike (+55 kWh) vs 2-day inverter/generator backup.',
    descriptionUr: 'مہمانوں کے کمرے کا اے سی اور موٹر (+55 یونٹ) بمقابلہ 2 دن کا بیک اپ۔',
    input: Object.freeze({
      utility: 'IESCO' as UtilityCode,
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 185,
      eventSpikeUnits: 55,
      eventDays: 2,
      backupCostPaisa: 350_000,
      isFiler: true
    })
  }),
  Object.freeze({
    id: 'khatam_dawat_2day',
    labelEn: '2-Day Khatam / Dawat Event',
    labelUr: '2 روزہ ختم / دعوت تقریب',
    descriptionEn: 'Air coolers, dispenser & kitchen load (+45 kWh) vs 2-day backup.',
    descriptionUr: 'ایئر کولر، ڈسپینسر اور کچن لوڈ (+45 یونٹ) بمقابلہ 2 دن کا بیک اپ۔',
    input: Object.freeze({
      utility: 'MEPCO' as UtilityCode,
      sanctionedLoadKw: 2,
      typicalMonthlyUnits: 175,
      eventSpikeUnits: 45,
      eventDays: 2,
      backupCostPaisa: 300_000,
      isFiler: true
    })
  })
]);

export function calculateEventBreakEven(
  input: EventBreakEvenCalculationInput
): EventBreakEvenResult {
  const utility = input.utility ?? 'LESCO';
  const sanctionedLoadKw = input.sanctionedLoadKw ?? 2;
  const typicalMonthlyUnits = Math.max(0, Math.round(input.typicalMonthlyUnits ?? 180));
  const eventSpikeUnits = Math.max(1, Math.round(input.eventSpikeUnits ?? 60));
  const eventDays = Math.max(1, Math.round(input.eventDays ?? 2));
  const isFiler = input.isFiler ?? true;

  const backupCostPaisa =
    input.backupCostPaisa !== undefined
      ? Math.max(0, Math.round(input.backupCostPaisa))
      : input.dailyBackupCostPaisa !== undefined
        ? Math.max(0, Math.round(input.dailyBackupCostPaisa * eventDays))
        : NEPRA_DATA.cddDefaults.defaultBackupEventCostPaisa;

  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const spikeTotalUnits = Math.max(protectedCap + 1, typicalMonthlyUnits + eventSpikeUnits);

  const cliff = computeSixMonthProtectedCliff({
    utility,
    sanctionedLoadKw,
    typicalMonthlyUnits: Math.min(protectedCap, Math.max(100, typicalMonthlyUnits)),
    spikeMonthUnits: spikeTotalUnits,
    isFiler
  });

  const sixMonthCliffLossPaisa = cliff.totalPenaltyPaisa;
  const netSavingsPaisa = sixMonthCliffLossPaisa - backupCostPaisa;
  const backupRecommended = netSavingsPaisa > 0;
  const breakEvenRatio =
    backupCostPaisa > 0
      ? Number((sixMonthCliffLossPaisa / backupCostPaisa).toFixed(2))
      : sixMonthCliffLossPaisa > 0
        ? 999
        : 0;

  return {
    eventDays,
    spikeTotalUnits,
    backupCostPaisa,
    backupCostRs: Number((backupCostPaisa / 100).toFixed(2)),
    sixMonthCliffLossPaisa,
    sixMonthCliffLossRs: Number((sixMonthCliffLossPaisa / 100).toFixed(2)),
    netSavingsPaisa,
    netSavingsRs: Number((netSavingsPaisa / 100).toFixed(2)),
    breakEvenRatio,
    backupRecommended,
    summaryEn: backupRecommended
      ? `${eventDays}-day backup (${formatPaisaAsPkr(backupCostPaisa)}) avoids ${formatPaisaAsPkr(sixMonthCliffLossPaisa)} 6-month Protected cliff loss (net ${formatPaisaAsPkr(netSavingsPaisa)} saved).`
      : `${eventDays}-day backup (${formatPaisaAsPkr(backupCostPaisa)}) exceeds 6-month cliff impact (${formatPaisaAsPkr(sixMonthCliffLossPaisa)}).`,
    summaryUr: backupRecommended
      ? `${eventDays} دن کا بیک اپ (${formatPaisaAsPkr(backupCostPaisa)}) آپ کو 6 ماہ کے ${formatPaisaAsPkr(sixMonthCliffLossPaisa)} نقصان سے بچاتا ہے (خالص بچت ${formatPaisaAsPkr(netSavingsPaisa)})۔`
      : `${eventDays} دن کا بیک اپ (${formatPaisaAsPkr(backupCostPaisa)}) 6 ماہ کے نقصان (${formatPaisaAsPkr(sixMonthCliffLossPaisa)}) سے زیادہ ہے۔`
  };
}

export const SECOND_METER_REGULATION = Object.freeze({
  clarificationRef: NEPRA_DATA.meta.secondMeterClarificationRef,
  clarificationEn: 'Power Division Clarification (June 2025) & NEPRA CSM (Revised Nov 2025) Clause 2.8.2',
  clarificationUr: 'پاور ڈویژن وضاحت (جون 2025) اور نیپرا کنزیومر سروس مینوئل 2025 شق 2.8.2',
  statutoryEligibilityRules: Object.freeze([
    Object.freeze({
      id: 'separate_portion',
      clause: 'CSM 2.8.2(a)(i)',
      titleEn: 'Separate Residential Portion',
      titleUr: 'علیحدہ رہائشی حصہ'
    }),
    Object.freeze({
      id: 'separate_circuit',
      clause: 'CSM 2.8.2(a)(ii)',
      titleEn: 'Separate Internal Electrical Circuit',
      titleUr: 'علیحدہ اندرونی بجلی سرکٹ'
    }),
    Object.freeze({
      id: 'separate_kitchen',
      clause: 'CSM 2.8.2(a)(iii)',
      titleEn: 'Separate Kitchen',
      titleUr: 'علیحدہ باورچی خانہ'
    }),
    Object.freeze({
      id: 'separate_entrance',
      clause: 'CSM 2.8.2(a)(iv)',
      titleEn: 'Separate Entrance',
      titleUr: 'علیحدہ داخلی راستہ'
    }),
    Object.freeze({
      id: 'affidavit_stamp_50',
      clause: 'CSM 2.8.2(a)(v)',
      titleEn: `${formatPaisaAsPkr(NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa)} Stamp Paper Affidavit`,
      titleUr: `${NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa / 100} روپے اسٹامپ پیپر حلف نامہ`
    })
  ]),
  affidavitStampDutyPaisa: NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa,
  affidavitRequirementEn: `${formatPaisaAsPkr(NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa)} non-judicial stamp paper affidavit confirming independent portion & circuit.`,
  affidavitRequirementUr: `علیحدہ حصے اور سرکٹ کی تصدیق کے لیے ${NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa / 100} روپے کا اسٹامپ پیپر حلف نامہ۔`,
  touExceptionClause: 'CSM 2.8.2(b)',
  touExceptionMinKw: NEPRA_DATA.tariffs.tou.minSanctionedLoadKw,
  touExceptionEn: `CSM 2.8.2(b): ToU (>= ${NEPRA_DATA.tariffs.tou.minSanctionedLoadKw} kW) connections follow separate ToU metering exception rules.`,
  touExceptionUr: `شق 2.8.2(b): ${NEPRA_DATA.tariffs.tou.minSanctionedLoadKw} کلو واٹ یا زائد ToU کنکشن پر علیحدہ استثنیٰ لاگو ہوتا ہے۔`,
  urgentFeesPaisa: Object.freeze({
    singlePhase: NEPRA_DATA.csmRules.secondMeter.urgentFeesPaisa.singlePhase,
    threePhase: NEPRA_DATA.csmRules.secondMeter.urgentFeesPaisa.threePhase
  })
});

export interface SecondMeterPaybackInput {
  utility?: UtilityCode;
  combinedMonthlyUnits: number;
  meterAShareRatio?: number;
  sanctionedLoadKw?: number;
  connectionCostPaisa?: number;
  urgentFeeTier?: 'none' | 'single_phase_15k' | 'three_phase_30k';
  isFiler?: boolean;
  months?: number;
}

export interface SecondMeterTimelinePoint {
  month: number;
  cumulativeSavingsPaisa: number;
  netCashflowPaisa: number;
  cumulativeSavingsRs: number;
  netCashflowRs: number;
  breakEvenReached: boolean;
}

export interface SecondMeterPaybackResult {
  regulation: typeof SECOND_METER_REGULATION;
  combinedMonthlyUnits: number;
  meterAUnits: number;
  meterBUnits: number;
  splitProtectedEligible: boolean;
  singleMeterMonthlyPaisa: number;
  twoMetersMonthlyPaisa: number;
  monthlySavingsPaisa: number;
  annualSavingsPaisa: number;
  connectionCostPaisa: number;
  urgentFeePaisa: number;
  totalUpfrontCostPaisa: number;
  paybackMonths: number | null;
  viable: boolean;
  net24MonthSavingsPaisa: number;
  timeline: SecondMeterTimelinePoint[];
}

export function calculateSecondMeterPayback(
  input: SecondMeterPaybackInput
): SecondMeterPaybackResult {
  const utility = input.utility ?? 'LESCO';
  const sanctionedLoadKw = input.sanctionedLoadKw ?? 2;
  const isFiler = input.isFiler ?? true;
  const combinedMonthlyUnits = Math.max(0, Math.round(input.combinedMonthlyUnits));
  const ratio = Math.min(0.9, Math.max(0.1, input.meterAShareRatio ?? 0.5));
  const months = Math.max(1, Math.min(60, Math.round(input.months ?? 24)));

  const connectionCostPaisa = Math.max(
    0,
    Math.round(
      input.connectionCostPaisa ??
        NEPRA_DATA.cddDefaults.defaultSecondMeterConnectionCostPaisa
    )
  );
  const urgentFeePaisa =
    input.urgentFeeTier === 'single_phase_15k'
      ? SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase
      : input.urgentFeeTier === 'three_phase_30k'
        ? SECOND_METER_REGULATION.urgentFeesPaisa.threePhase
        : 0;
  const totalUpfrontCostPaisa = connectionCostPaisa + urgentFeePaisa;

  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const baseBillInput: BillAuditInput = {
    utility,
    referenceNumber: '',
    billingMonth: '2026-06',
    billingDays: NEPRA_DATA.csmRules.standardBillingDays,
    phase: 1,
    sanctionedLoadKw,
    billedUnits: combinedMonthlyUnits,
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
    billedUnits: combinedMonthlyUnits,
    hasSixMonthProtectedHistory: combinedMonthlyUnits <= protectedCap
  });

  const meterAUnits = Math.round(combinedMonthlyUnits * ratio);
  const meterBUnits = Math.max(0, combinedMonthlyUnits - meterAUnits);
  const splitProtectedEligible =
    meterAUnits <= protectedCap && meterBUnits <= protectedCap;

  const meterABill = calculateBill({
    ...baseBillInput,
    billedUnits: meterAUnits,
    hasSixMonthProtectedHistory: meterAUnits <= protectedCap
  });
  const meterBBill = calculateBill({
    ...baseBillInput,
    billedUnits: meterBUnits,
    hasSixMonthProtectedHistory: meterBUnits <= protectedCap
  });

  const twoMetersMonthlyPaisa =
    meterABill.totalPayablePaisa + meterBBill.totalPayablePaisa;
  const monthlySavingsPaisa = Math.max(
    0,
    singleMeterBill.totalPayablePaisa - twoMetersMonthlyPaisa
  );
  const annualSavingsPaisa = monthlySavingsPaisa * 12;
  const paybackMonths =
    monthlySavingsPaisa > 0
      ? Math.ceil(totalUpfrontCostPaisa / monthlySavingsPaisa)
      : null;

  const timeline: SecondMeterTimelinePoint[] = [];
  for (let m = 1; m <= months; m += 1) {
    const cumulativeSavingsPaisa = monthlySavingsPaisa * m;
    const netCashflowPaisa = cumulativeSavingsPaisa - totalUpfrontCostPaisa;
    timeline.push({
      month: m,
      cumulativeSavingsPaisa,
      netCashflowPaisa,
      cumulativeSavingsRs: Number((cumulativeSavingsPaisa / 100).toFixed(2)),
      netCashflowRs: Number((netCashflowPaisa / 100).toFixed(2)),
      breakEvenReached: netCashflowPaisa >= 0
    });
  }

  const net24MonthSavingsPaisa =
    timeline.at(-1)?.netCashflowPaisa ?? -totalUpfrontCostPaisa;

  return {
    regulation: SECOND_METER_REGULATION,
    combinedMonthlyUnits,
    meterAUnits,
    meterBUnits,
    splitProtectedEligible,
    singleMeterMonthlyPaisa: singleMeterBill.totalPayablePaisa,
    twoMetersMonthlyPaisa,
    monthlySavingsPaisa,
    annualSavingsPaisa,
    connectionCostPaisa,
    urgentFeePaisa,
    totalUpfrontCostPaisa,
    paybackMonths,
    viable: monthlySavingsPaisa > 0 && splitProtectedEligible,
    net24MonthSavingsPaisa,
    timeline
  };
}
