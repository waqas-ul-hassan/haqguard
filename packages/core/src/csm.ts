import { NEPRA_DATA } from './data.js';
import { formatPaisaAsPkr } from './parser.js';
import type { BillAuditInput, CsmFinding } from './schemas.js';
import type { BillComparisonResult } from './tariff.js';

export type RolloverDisambiguationKind =
  | 'NONE'
  | 'MCO_VERIFIED'
  | 'MCO_NEEDS_4_READINGS'
  | 'MCO_MISMATCH'
  | 'ROLLOVER_CONFIRMED'
  | 'TYPO_OR_INVERSION';

export interface WallMeterDisambiguationResult {
  wallMeterError: boolean;
  wallMeterExcessUnits: number;
  disambiguationKind: RolloverDisambiguationKind;
  rolloverDigits: number | null;
  computedUnits: number | null;
  rollover5Units: number | null;
  rollover6Units: number | null;
  mcoSumUnits: number | null;
  finding: CsmFinding | null;
}

export interface PaymentCutoffInput {
  paidAtIso: string;
  dueDateIso: string;
  channel: 'bank_branch' | 'nayapay' | 'jazzcash' | 'easypaisa' | 'raast' | '1link';
  lpsChargedPaisa?: number;
  consumerRef?: string;
}

export interface PaymentCutoffResult {
  pktDateString: string;
  pktHour: number;
  dueDatePktString: string;
  afterCutoffOrSettlementLag: boolean;
  doNotDoublePay: boolean;
  slaWaiverHours: number;
  citation: string;
  alertEn: string;
  alertUr: string;
  waiverDraftEn: string;
  waiverDraftUr: string;
}

export interface InstallmentAuditInput {
  principalPaisa: number;
  totalInstallments: number;
  installmentNumber: number;
  daysElapsedInInstallment: number;
  chargedMarkupPaisa: number;
  paidOnTime: boolean;
  computerizedRevisedBillIssued: boolean;
}

export interface InstallmentAuditResult {
  expectedMarkupPaisa: number;
  flatFourteenPercentPaisa: number;
  overchargePaisa: number;
  isFirstInstallmentZeroMarkup: boolean;
  flatOverchargeDetected: boolean;
  requiresComputerizedRevisedBill: boolean;
  citation: string;
  finding: CsmFinding;
}

export interface RcoFeeAuditInput {
  arrearAmountPaisa: number;
  meterRemovedWithEro: boolean;
  chargedRcoFeePaisa: number;
}

export interface RcoFeeAuditResult {
  statutoryFeePaisa: number;
  overchargePaisa: number;
  citation: string;
  finding: CsmFinding;
}

export interface ScamCheckResult {
  verdict: 'SAFE_OFFICIAL' | 'SUSPICIOUS_SCAM' | 'UNVERIFIED_EXTERNAL';
  allowlistedHostMatched: string | null;
  extractedHosts: string[];
  redFlagsEn: string[];
  redFlagsUr: string[];
}

export interface SolarNetBillingInput {
  sanctionedLoadKw: number;
  mdiKw: number;
  peakImportUnits: number;
  offPeakImportUnits: number;
  offPeakExportUnits: number;
  isExistingGrandfatheredSystem: boolean;
  plannedCapacityModification: boolean;
}

export interface SolarNetBillingResult {
  sros: string[];
  chargeableLoadKw: number;
  fixedChargePaisa: number;
  peakImportCostPaisa: number;
  offPeakImportCostPaisa: number;
  netOffPeakUnits: number;
  grandfatheredProtected: boolean;
  guidanceEn: string[];
  guidanceUr: string[];
}

export function auditProRataTrap(
  input: BillAuditInput,
  comparison: BillComparisonResult
): CsmFinding | null {
  const stdDays = NEPRA_DATA.csmRules.standardBillingDays;
  if (input.billingDays <= stdDays) {
    return null;
  }

  const normalized = comparison.expected.normalizedUnits30d;
  const carryForward = comparison.expected.carryForwardUnits;
  const carryNoteEn =
    carryForward > 0 ? ` (${carryForward} carry-forward units beyond 30-day slab)` : '';
  const carryNoteUr =
    carryForward > 0 ? ` (${carryForward} کیری فارورڈ یونٹ 30 دن کی حد سے زائد)` : '';
  const hasFinancialOrSlabImpact =
    comparison.proRataOverchargePaisa > 0 || comparison.protectedStatusLostByDaysTrap;

  return {
    ruleId: 'CSM_6_1_1_1_PRO_RATA',
    citation: 'NEPRA CSM 6.1.1.1',
    severity: hasFinancialOrSlabImpact ? 'violation' : 'warn',
    titleEn: `Pro-Rata >${stdDays}-Day Billing Cycle (${input.billingDays} days)`,
    titleUr: `${stdDays} دن سے زائد بلنگ سائیکل (${input.billingDays} دن)`,
    summaryEn: comparison.protectedStatusLostByDaysTrap
      ? `${input.billedUnits} units over ${input.billingDays} days normalize to ${normalized} units/30d${carryNoteEn}, preserving Protected status and saving ${formatPaisaAsPkr(comparison.proRataOverchargePaisa)}.`
      : `${input.billedUnits} units over ${input.billingDays} days normalize to ${normalized} units/30d${carryNoteEn} under CSM 6.1.1.1 (impact ${formatPaisaAsPkr(comparison.proRataOverchargePaisa)}).`,
    summaryUr: comparison.protectedStatusLostByDaysTrap
      ? `${input.billingDays} دنوں کے ${input.billedUnits} یونٹس 30 دن کے حساب سے ${normalized} یونٹ بنتے ہیں${carryNoteUr} جس سے پروٹیکٹڈ حیثیت برقرار رہتی ہے اور ${formatPaisaAsPkr(comparison.proRataOverchargePaisa)} بچتے ہیں۔`
      : `${input.billingDays} دنوں کے ${input.billedUnits} یونٹس کی 30 دن کے حساب سے پیمائش ${normalized} یونٹ بنتی ہے${carryNoteUr}۔`,
    estimatedImpactPaisa: comparison.proRataOverchargePaisa
  };
}

export function auditWallMeterAndRollover(
  input: BillAuditInput
): WallMeterDisambiguationResult {
  const tolerance = NEPRA_DATA.csmRules.wallMeterToleranceKwh;
  const prev = input.previousReading;
  const curr = input.billCurrentReading;
  const wall = input.wallMeterReading;

  const rollover5Units =
    prev !== undefined && curr !== undefined && curr < prev && prev < 10 ** 5
      ? 10 ** 5 - prev + curr
      : null;
  const rollover6Units =
    prev !== undefined && curr !== undefined && curr < prev && prev < 10 ** 6
      ? 10 ** 6 - prev + curr
      : null;
  const mcoSumUnits = input.mcoReadings
    ? input.mcoReadings.oldMeterFinal -
      input.mcoReadings.oldMeterPrev +
      (input.mcoReadings.newMeterCurrent - input.mcoReadings.newMeterInitial)
    : null;

  if (wall !== undefined && curr !== undefined && curr > wall + tolerance) {
    const excess = Number((curr - wall).toFixed(1));
    return {
      wallMeterError: true,
      wallMeterExcessUnits: excess,
      disambiguationKind: 'NONE',
      rolloverDigits: null,
      computedUnits: wall - (prev ?? 0),
      rollover5Units,
      rollover6Units,
      mcoSumUnits,
      finding: {
        ruleId: 'WALL_METER_INFLATION',
        citation: 'NEPRA CSM Ch. 6 Reading Verification',
        severity: 'violation',
        titleEn: `Wall-Meter Over-Reading (+${excess} kWh)`,
        titleUr: `دیوار میٹر سے زائد ریڈنگ (+${excess} یونٹ)`,
        summaryEn: `Bill reading (${curr}) exceeds physical wall meter (${wall}) by ${excess} kWh (tolerance ±${tolerance} kWh).`,
        summaryUr: `بل کی ریڈنگ (${curr}) اصل میٹر (${wall}) سے ${excess} یونٹ زیادہ ہے۔`,
        estimatedImpactPaisa: 0
      }
    };
  }

  if (prev !== undefined && curr !== undefined && curr < prev) {
    if (input.mcoReadings && mcoSumUnits !== null) {
      const matches = Math.abs(mcoSumUnits - input.billedUnits) <= tolerance;
      return {
        wallMeterError: false,
        wallMeterExcessUnits: 0,
        disambiguationKind: matches ? 'MCO_VERIFIED' : 'MCO_MISMATCH',
        rolloverDigits: null,
        computedUnits: mcoSumUnits,
        rollover5Units,
        rollover6Units,
        mcoSumUnits,
        finding: {
          ruleId: 'CSM_MCO_4_READING_SUM',
          citation: 'NEPRA CSM Mid-Month MCO Rule',
          severity: matches ? 'info' : 'violation',
          titleEn: matches ? 'Mid-Month MCO 4-Reading Sum Verified' : 'Mid-Month MCO Reading Mismatch',
          titleUr: matches ? 'درمیانی ماہ ایم سی او 4 ریڈنگ درست ہے' : 'ایم سی او میٹر تبدیلی ریڈنگ میں فرق',
          summaryEn: `4-reading MCO sum equals ${mcoSumUnits} kWh vs billed ${input.billedUnits} kWh.`,
          summaryUr: `پرانے اور نئے میٹر کی چاروں ریڈنگز کا مجموعہ ${mcoSumUnits} یونٹ بمقابلہ بل ${input.billedUnits} یونٹ ہے۔`,
          estimatedImpactPaisa: 0
        }
      };
    }

    if (input.meterStatusCode === 'MCO') {
      return {
        wallMeterError: false,
        wallMeterExcessUnits: 0,
        disambiguationKind: 'MCO_NEEDS_4_READINGS',
        rolloverDigits: null,
        computedUnits: null,
        rollover5Units,
        rollover6Units,
        mcoSumUnits,
        finding: {
          ruleId: 'CSM_MCO_NEEDS_4_READINGS',
          citation: 'NEPRA CSM Mid-Month MCO Rule',
          severity: 'warn',
          titleEn: 'Meter Change Order (MCO) Requires 4 Readings',
          titleUr: 'میٹر تبدیلی (ایم سی او) کے لیے 4 ریڈنگز درکار ہیں',
          summaryEn: 'Current reading is below previous due to MCO. Enter old (prev/final) and new (initial/current) readings to audit.',
          summaryUr: 'میٹر تبدیلی کی وجہ سے موجودہ ریڈنگ کم ہے۔ آڈٹ کے لیے پرانے اور نئے میٹر کی چاروں ریڈنگز درج کریں۔',
          estimatedImpactPaisa: 0
        }
      };
    }

    for (const digits of NEPRA_DATA.csmRules.rolloverDigitLengths) {
      const modulus = 10 ** digits;
      if (prev < modulus) {
        const rolloverUnits = modulus - prev + curr;
        if (Math.abs(rolloverUnits - input.billedUnits) <= tolerance) {
          return {
            wallMeterError: false,
            wallMeterExcessUnits: 0,
            disambiguationKind: 'ROLLOVER_CONFIRMED',
            rolloverDigits: digits,
            computedUnits: rolloverUnits,
            rollover5Units,
            rollover6Units,
            mcoSumUnits,
            finding: {
              ruleId: 'METER_DIAL_ROLLOVER',
              citation: `NEPRA CSM ${digits}-Digit Rollover Math (10^${digits})`,
              severity: 'info',
              titleEn: `${digits}-Digit Meter Rollover Confirmed (${rolloverUnits} kWh)`,
              titleUr: `${digits} ہندسوں والے میٹر کا رول اوور درست ہے (${rolloverUnits} یونٹ)`,
              summaryEn: `Dial wrapped past ${modulus}: (${modulus} - ${prev}) + ${curr} = ${rolloverUnits} kWh matching billed units.`,
              summaryUr: `میٹر ${modulus} سے گھوم کر واپس آیا: کل یونٹ ${rolloverUnits} بل سے مطابقت رکھتے ہیں۔`,
              estimatedImpactPaisa: 0
            }
          };
        }
      }
    }

    return {
      wallMeterError: true,
      wallMeterExcessUnits: 0,
      disambiguationKind: 'TYPO_OR_INVERSION',
      rolloverDigits: null,
      computedUnits: null,
      rollover5Units,
      rollover6Units,
      mcoSumUnits,
      finding: {
        ruleId: 'READING_TYPO_INVERSION',
        citation: 'NEPRA CSM Ch. 6 Reading Audit',
        severity: 'violation',
        titleEn: 'Reading Inversion / Clerk Typo Detected (Curr < Prev)',
        titleUr: 'میٹر ریڈنگ کی غلط اندراج / الٹ ریڈنگ',
        summaryEn: `Current reading (${curr}) is lower than previous (${prev}) without valid 5/6-digit rollover or MCO 4-reading match.`,
        summaryUr: `موجودہ ریڈنگ (${curr}) پچھلی ریڈنگ (${prev}) سے کم ہے اور نہ رول اوور یا ایم سی او ثابت ہوا۔`,
        estimatedImpactPaisa: 0
      }
    };
  }

  return {
    wallMeterError: false,
    wallMeterExcessUnits: 0,
    disambiguationKind: 'NONE',
    rolloverDigits: null,
    computedUnits: null,
    rollover5Units,
    rollover6Units,
    mcoSumUnits,
    finding: null
  };
}

export function auditVacantSSShield(
  input: BillAuditInput,
  comparison: BillComparisonResult
): CsmFinding | null {
  const isZeroUnitOrSS =
    input.meterStatusCode === 'SS' ||
    input.isVacantPremises ||
    (input.billedUnits === 0 && input.billedDetectionOrAveragePaisa > 0);

  if (!isZeroUnitOrSS) {
    return null;
  }

  const unlawfulArrearsPaisa = Math.max(
    input.billedDetectionOrAveragePaisa,
    input.billedTotalPaisa !== undefined
      ? Math.max(0, input.billedTotalPaisa - comparison.expected.totalPayablePaisa)
      : 0
  );

  if (unlawfulArrearsPaisa <= 0 && input.meterStatusCode !== 'SS' && !input.isVacantPremises) {
    return null;
  }

  return {
    ruleId: 'CSM_4_3_6_VACANT_SS_SHIELD',
    citation: 'NEPRA CSM 4.3.6',
    severity: unlawfulArrearsPaisa > 0 ? 'violation' : 'info',
    titleEn: 'Vacant / "SS" 0-Unit Detection Bill Shield',
    titleUr: 'خالی گھر / صفر یونٹ (SS) ڈیٹیکشن بل تحفظ',
    summaryEn:
      unlawfulArrearsPaisa > 0
        ? `Unoccupied/SS premises cannot be billed arbitrary detection or average arrears (${formatPaisaAsPkr(unlawfulArrearsPaisa)} excess over ${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} minimum charge).`
        : `Premises marked vacant/SS: only statutory minimum charge (${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)}) applies.`,
    summaryUr:
      unlawfulArrearsPaisa > 0
        ? `بند یا خالی گھر پر اوسط یا ڈیٹیکشن بل (${formatPaisaAsPkr(unlawfulArrearsPaisa)} زائد) غیر قانونی ہے؛ صرف کم از کم چارج (${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)}) لاگو ہے۔`
        : `خالی گھر/ایس ایس کی صورت میں صرف قانونی کم از کم چارج لاگو ہے۔`,
    estimatedImpactPaisa: unlawfulArrearsPaisa,
    checklistEn: [
      'Attach zero/minimal SNGPL or SSGC gas bill and water bill proving non-occupancy',
      'Attach dated wall-meter photo showing static 0-consumption reading',
      'Submit written CSM 4.3.6 minimum-charge correction request to SDO'
    ],
    checklistUr: [
      'غیر موجودگی کے ثبوت کے لیے صفر گیس یا پانی کا بل منسلک کریں',
      'تاریخی دیوار میٹر کی تصویر منسلک کریں جس میں یونٹ ساکت ہوں',
      'ایس ڈی او کو CSM 4.3.6 کے تحت درست بل کی تحریری درخواست دیں'
    ]
  };
}

export function auditTenantProtection(input: BillAuditInput): CsmFinding | null {
  if (!input.isTenantWithoutLandlordCnic && !input.hasPendingWrittenComplaint) {
    return null;
  }

  return {
    ruleId: 'CSM_8_2_9_TENANT_DISCONNECTION_SHIELD',
    citation: 'NEPRA CSM 8.2.9',
    severity: 'info',
    titleEn: 'Tenant Protection & Pending-Complaint Disconnection Bar',
    titleUr: 'کرایہ دار تحفظ اور زیر التوا شکایت پر بجلی منقطع نہ کرنے کا قانون',
    summaryEn:
      'Under NEPRA CSM 8.2.9, electricity supply cannot be disconnected while a written billing complaint is pending. Tenants may file directly using tenancy agreement + consumer Ref No. via SDO, CCMS, or Wafaqi Mohtasib without landlord CNIC.',
    summaryUr:
      'نیپرا CSM 8.2.9 کے تحت تحریری بل شکایت زیر التوا ہونے تک بجلی منقطع نہیں کی جا سکتی۔ کرایہ دار مالک مکان کے شناختی کارڈ کے بغیر کرایہ نامہ اور ریفرنس نمبر کے ساتھ ایس ڈی او، سی سی ایم ایس یا وفاقی محتسب سے رجوع کر سکتا ہے۔',
    estimatedImpactPaisa: 0
  };
}

export function auditPtvFeeViolation(input: BillAuditInput): CsmFinding | null {
  const expectedPtv = NEPRA_DATA.taxesAndSurcharges.ptvFeePaisa;
  if (input.billedPtvFeePaisa <= expectedPtv) {
    return null;
  }
  const excess = input.billedPtvFeePaisa - expectedPtv;
  return {
    ruleId: 'PTV_FEE_ABOLISHED',
    citation: `Federal Abolition effective ${NEPRA_DATA.meta.ptvFeeEffectiveZeroDate}`,
    severity: 'violation',
    titleEn: `Unlawful PTV Fee Billed (${formatPaisaAsPkr(excess)})`,
    titleUr: `غیر قانونی پی ٹی وی فیس (${formatPaisaAsPkr(excess)})`,
    summaryEn: `PTV Fee is Rs 0 since ${NEPRA_DATA.meta.ptvFeeEffectiveZeroDate}; remove ${formatPaisaAsPkr(excess)} from payable amount.`,
    summaryUr: `${NEPRA_DATA.meta.ptvFeeEffectiveZeroDate} سے پی ٹی وی فیس صفر ہے؛ ${formatPaisaAsPkr(excess)} منہا کروائیں۔`,
    estimatedImpactPaisa: excess
  };
}

function toPktComponents(isoTimestamp: string): { dateStr: string; hour: number } {
  const parsedMs = Date.parse(isoTimestamp);
  const safeMs = Number.isFinite(parsedMs) ? parsedMs : 0;
  const pktMs = safeMs + NEPRA_DATA.csmRules.pktUtcOffsetMinutes * 60_000;
  const pktDate = new Date(pktMs);
  const yyyy = pktDate.getUTCFullYear();
  const mm = String(pktDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(pktDate.getUTCDate()).padStart(2, '0');
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    hour: pktDate.getUTCHours()
  };
}

export function auditPaymentCutoff(input: PaymentCutoffInput): PaymentCutoffResult {
  const { csmRules } = NEPRA_DATA;
  const paidPkt = toPktComponents(input.paidAtIso);
  const duePkt = input.dueDateIso.slice(0, 10);

  const cutoffHour =
    input.channel === 'bank_branch'
      ? csmRules.bankClearingCutoffHourPkt
      : csmRules.walletCutoffHourPkt;

  const paidOnDueDate = paidPkt.dateStr === duePkt;
  const paidBeforeDueDate = paidPkt.dateStr < duePkt;
  const afterCutoffOrSettlementLag =
    paidOnDueDate && paidPkt.hour >= cutoffHour;

  const doNotDoublePay = paidBeforeDueDate || paidOnDueDate;

  const refLabel = input.consumerRef ? `Ref #${input.consumerRef}` : 'consumer account';

  return {
    pktDateString: paidPkt.dateStr,
    pktHour: paidPkt.hour,
    dueDatePktString: duePkt,
    afterCutoffOrSettlementLag,
    doNotDoublePay,
    slaWaiverHours: csmRules.lpsWaiverSlaHours,
    citation: 'NEPRA CSM 10.3.1(d)',
    alertEn: doNotDoublePay
      ? `DO NOT DOUBLE-PAY! Your ${input.channel} receipt (${paidPkt.dateStr} ${String(paidPkt.hour).padStart(2, '0')}:xx PKT) falls on/before due date ${duePkt}. Retain bank scroll/TXN ID and demand ${csmRules.lpsWaiverSlaHours}-hour LPS waiver under CSM 10.3.1(d).`
      : `Payment occurred on ${paidPkt.dateStr} PKT after due date ${duePkt}; confirm next bill reflects credit before paying again.`,
    alertUr: doNotDoublePay
      ? `دوبارہ ادائیگی ہرگز نہ کریں! آپ کی ${input.channel} رسید (${paidPkt.dateStr} پاکستانی وقت) آخری تاریخ ${duePkt} یا اس سے پہلے کی ہے۔ بینک اسکرول/ٹرانزیکشن آئی ڈی محفوظ رکھیں اور CSM 10.3.1(d) کے تحت ${csmRules.lpsWaiverSlaHours} گھنٹے میں سرچارج معافی مانگیں۔`
      : `ادائیگی آخری تاریخ ${duePkt} کے بعد ${paidPkt.dateStr} کو ہوئی؛ دوبارہ ادائیگی سے پہلے کھاتہ چیک کریں۔`,
    waiverDraftEn: `Subject: CSM 10.3.1(d) Payment Posting & LPS Waiver (${refLabel}) — Payment was executed via ${input.channel} on ${paidPkt.dateStr} PKT against due date ${duePkt}. Per NEPRA CSM 10.3.1(d), please reconcile scroll/1LINK settlement within ${csmRules.lpsWaiverSlaHours} hours and waive any Late Payment Surcharge.`,
    waiverDraftUr: `موضوع: CSM 10.3.1(d) کے تحت ادائیگی کی تصدیق اور لیٹ فیس معافی (${refLabel}) — ادائیگی ${input.channel} کے ذریعے ${paidPkt.dateStr} کو آخری تاریخ ${duePkt} کے مطابق کی گئی۔ براہ کرم ${csmRules.lpsWaiverSlaHours} گھنٹوں میں اسکرول درست کر کے لیٹ پیمنٹ سرچارج معاف کریں۔`
  };
}

export function auditInstallmentMarkup(input: InstallmentAuditInput): InstallmentAuditResult {
  const { csmRules } = NEPRA_DATA;
  const isFirstInstallmentZeroMarkup = input.installmentNumber === 1 && input.paidOnTime;
  const expectedMarkupPaisa = isFirstInstallmentZeroMarkup
    ? Math.round(
        (input.principalPaisa * csmRules.installmentFirstOnTimeMarkupBps) / 10000
      )
    : Math.round(
        (input.principalPaisa *
          csmRules.installmentAnnualMarkupBps *
          input.daysElapsedInInstallment) /
          (10000 * csmRules.daysInYear)
      );

  const flatFourteenPercentPaisa = Math.round(
    (input.principalPaisa * csmRules.installmentAnnualMarkupBps) / 10000
  );
  const overchargePaisa = Math.max(0, input.chargedMarkupPaisa - expectedMarkupPaisa);
  const flatOverchargeDetected =
    input.chargedMarkupPaisa > expectedMarkupPaisa + 100 &&
    input.chargedMarkupPaisa >= Math.round(flatFourteenPercentPaisa * 0.9);
  const requiresComputerizedRevisedBill = !input.computerizedRevisedBillIssued;

  return {
    expectedMarkupPaisa,
    flatFourteenPercentPaisa,
    overchargePaisa,
    isFirstInstallmentZeroMarkup,
    flatOverchargeDetected,
    requiresComputerizedRevisedBill,
    citation: 'NEPRA CSM 6.8.2 & 6.8.4',
    finding: {
      ruleId: 'CSM_6_8_2_INSTALLMENT_MARKUP',
      citation: 'NEPRA CSM 6.8.2 & 6.8.4',
      severity: overchargePaisa > 100 || requiresComputerizedRevisedBill ? 'violation' : 'info',
      titleEn: 'Installment Markup & Computerized Revised Bill Audit',
      titleUr: 'اقساط پر مارک اپ اور کمپیوٹرائزڈ نظرثانی شدہ بل کا آڈٹ',
      summaryEn: isFirstInstallmentZeroMarkup
        ? `1st on-time installment carries 0% markup (expected Rs 0; charged ${formatPaisaAsPkr(input.chargedMarkupPaisa)}). ${requiresComputerizedRevisedBill ? 'CSM 6.8.4 requires a computerized revised bill.' : ''}`
        : `Pro-rata 14% p.a. markup for ${input.daysElapsedInInstallment} days is ${formatPaisaAsPkr(expectedMarkupPaisa, true)} vs charged ${formatPaisaAsPkr(input.chargedMarkupPaisa, true)}${flatOverchargeDetected ? ' (flat 14% clerk overcharge detected!)' : ''}.`,
      summaryUr: isFirstInstallmentZeroMarkup
        ? `وقت پر پہلی قسط پر 0% مارک اپ ہے (متوقع Rs 0؛ وصول شدہ ${formatPaisaAsPkr(input.chargedMarkupPaisa)})۔`
        : `${input.daysElapsedInInstallment} دنوں کا 14% سالانہ متناسب مارک اپ ${formatPaisaAsPkr(expectedMarkupPaisa, true)} بنتا ہے بمقابلہ وصول شدہ ${formatPaisaAsPkr(input.chargedMarkupPaisa, true)}۔`,
      estimatedImpactPaisa: overchargePaisa
    }
  };
}

export function auditRcoFee(input: RcoFeeAuditInput): RcoFeeAuditResult {
  const { rcoFeeSlabs } = NEPRA_DATA.csmRules;
  let statutoryFeePaisa = 0;

  if (input.meterRemovedWithEro) {
    const matched = rcoFeeSlabs.find(
      (slab) => slab.maxArrearPaisa === null || input.arrearAmountPaisa <= slab.maxArrearPaisa
    );
    statutoryFeePaisa = matched ? matched.feePaisa : 0;
  }

  const overchargePaisa = Math.max(0, input.chargedRcoFeePaisa - statutoryFeePaisa);

  return {
    statutoryFeePaisa,
    overchargePaisa,
    citation: 'NEPRA CSM 8.5.3',
    finding: {
      ruleId: 'CSM_8_5_3_RCO_FEE',
      citation: 'NEPRA CSM 8.5.3',
      severity: overchargePaisa > 0 ? 'violation' : 'info',
      titleEn: 'Statutory Reconnection Order (RCO) Fee Audit',
      titleUr: 'قانونی آر سی او (بجلی بحالی) فیس کا آڈٹ',
      summaryEn: !input.meterRemovedWithEro
        ? `Meter was not physically removed under an ERO: statutory RCO fee is Rs 0 (overcharge ${formatPaisaAsPkr(overchargePaisa)}).`
        : `Statutory RCO fee for ${formatPaisaAsPkr(input.arrearAmountPaisa)} arrears is ${formatPaisaAsPkr(statutoryFeePaisa)} (charged ${formatPaisaAsPkr(input.chargedRcoFeePaisa)}).`,
      summaryUr: !input.meterRemovedWithEro
        ? `ای آر او کے تحت میٹر نہ اترنے کی صورت میں آر سی او فیس صفر ہے (زائد وصولی ${formatPaisaAsPkr(overchargePaisa)})۔`
        : `${formatPaisaAsPkr(input.arrearAmountPaisa)} بقایاجات پر قانونی آر سی او فیس ${formatPaisaAsPkr(statutoryFeePaisa)} ہے۔`,
      estimatedImpactPaisa: overchargePaisa
    }
  };
}

function stripTrailingUrlPunctuation(rawUrl: string): string {
  let cleaned = rawUrl.trim().replace(/[.,;!?]+$/g, '');
  while (cleaned.endsWith(')')) {
    const openCount = (cleaned.match(/\(/g) ?? []).length;
    const closeCount = (cleaned.match(/\)/g) ?? []).length;
    if (closeCount <= openCount) break;
    cleaned = cleaned.slice(0, -1).replace(/[.,;!?]+$/g, '');
  }
  return cleaned;
}

function parseHttpUrlParts(
  rawUrl: string
): { protocol: string; hostname: string } | null {
  try {
    const URLCtor = (
      globalThis as unknown as {
        URL: new (url: string) => {
          protocol: string;
          hostname: string;
          username: string;
          password: string;
        };
      }
    ).URL;
    const parsed = new URLCtor(stripTrailingUrlPunctuation(rawUrl));
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || !hostname.includes('.')) {
      return null;
    }
    return { protocol: parsed.protocol, hostname };
  } catch {
    return null;
  }
}

export const OFFICIAL_QR_URL_ALLOWLIST: readonly string[] = Object.freeze([
  ...NEPRA_DATA.csmRules.officialAllowlistedHosts
]);

export function verifySubsidyUrlOrMessage(input: string): ScamCheckResult {
  const { officialAllowlistedHosts, shortenerHosts } = NEPRA_DATA.csmRules;
  const redFlagsEn: string[] = [];
  const redFlagsUr: string[] = [];
  const extractedHosts: string[] = [];
  let allowlistedHostMatched: string | null = null;

  const urlMatches = input.match(/https?:\/\/[^\s<>()]+/gi) ?? [];
  const bareUrlInput = input.replace(/https?:\/\/[^\s<>()]+/gi, ' ');
  const bareDomainMatches =
    bareUrlInput.match(/(?:^|[\s,(])([a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s<>()]*)/gi) ?? [];
  const normalizedCandidates = [
    ...urlMatches.map((raw) => stripTrailingUrlPunctuation(raw)),
    ...bareDomainMatches.map((raw) =>
      stripTrailingUrlPunctuation(`https://${raw.replace(/^[\s,(]+/, '')}`)
    )
  ];

  for (const rawUrl of normalizedCandidates) {
    const parsed = parseHttpUrlParts(rawUrl);
    if (!parsed) {
      redFlagsEn.push(`Malformed URL or embedded credentials detected (${rawUrl}).`);
      redFlagsUr.push(`ناقص یا مشکوک لنک (${rawUrl})۔`);
      continue;
    }

    const host = parsed.hostname;
    extractedHosts.push(host);

    if (officialAllowlistedHosts.includes(host)) {
      if (parsed.protocol !== 'https:') {
        redFlagsEn.push(`Non-HTTPS official link detected (${rawUrl}).`);
        redFlagsUr.push(`غیر محفوظ لنک (${rawUrl})۔`);
      } else {
        allowlistedHostMatched = host;
      }
    } else if (shortenerHosts.includes(host)) {
      redFlagsEn.push(`URL shortener detected (${host}) — never enter bill/personal details.`);
      redFlagsUr.push(`مختصر لنک (${host}) مشکوک ہے — ذاتی معلومات ہرگز نہ دیں۔`);
    } else {
      redFlagsEn.push(
        `Non-official domain (${host}). Only ${officialAllowlistedHosts.join(' and ')} are allowlisted.`
      );
      redFlagsUr.push(
        `غیر سرکاری ویب سائٹ (${host})۔ صرف ${officialAllowlistedHosts.join(' اور ')} مستند ہیں۔`
      );
    }
  }

  if (/\b\d{5}-\d{7}-\d\b|\bcnic\b|شناختی\s*کارڈ/i.test(input)) {
    redFlagsEn.push('Requests CNIC number — HaqGuard and official subsidy checks never demand CNIC via random SMS/QR.');
    redFlagsUr.push('شناختی کارڈ نمبر طلب کیا جا رہا ہے — مشکوک پیغام سے بچیں۔');
  }

  if (/\b(otp|pin|verification code)\b|کوڈ|او\s*ٹی\s*پی/i.test(input)) {
    redFlagsEn.push('Requests OTP/PIN — high-risk phishing indicator.');
    redFlagsUr.push('او ٹی پی یا پن کوڈ مانگا جا رہا ہے — یہ فراڈ کی علامت ہے۔');
  }

  if (/\b(jazzcash|easypaisa|nayapay|sadapay)\b|03\d{2}[-\s]?\d{7}/i.test(input)) {
    redFlagsEn.push('Personal wallet/mobile payment demand detected — DISCO fees are paid only via 1LINK bill ID, never personal accounts.');
    redFlagsUr.push('ذاتی موبائل اکاؤنٹ (جاز کیش/ایزی پیسہ) پر رقم طلب کی جا رہی ہے — سرکاری بل صرف 1LINK سے ادا ہوتے ہیں۔');
  }

  if (redFlagsEn.length > 0) {
    return {
      verdict: 'SUSPICIOUS_SCAM',
      allowlistedHostMatched,
      extractedHosts,
      redFlagsEn,
      redFlagsUr
    };
  }

  if (allowlistedHostMatched) {
    return {
      verdict: 'SAFE_OFFICIAL',
      allowlistedHostMatched,
      extractedHosts,
      redFlagsEn,
      redFlagsUr
    };
  }

  return {
    verdict: 'UNVERIFIED_EXTERNAL',
    allowlistedHostMatched: null,
    extractedHosts,
    redFlagsEn: [
      `No allowlisted official domain (${officialAllowlistedHosts.join(' / ')}) found.`
    ],
    redFlagsUr: [
      `کوئی مستند سرکاری ڈومین (${officialAllowlistedHosts.join(' یا ')}) موجود نہیں۔`
    ]
  };
}

export function evaluateSolarNetBilling(
  input: SolarNetBillingInput
): SolarNetBillingResult {
  const { tou } = NEPRA_DATA.tariffs;
  const sros = NEPRA_DATA.meta.solarNetBillingSros;
  const chargeableLoadKw = Math.max(
    input.sanctionedLoadKw * tou.fixedChargeLoadRatio,
    input.mdiKw
  );
  const fixedChargePaisa = Math.round(chargeableLoadKw * tou.fixedChargePerKwPaisa);
  const peakImportCostPaisa = Math.round(input.peakImportUnits * tou.peakRatePaisa);
  const netOffPeakUnits = Math.max(0, input.offPeakImportUnits - input.offPeakExportUnits);
  const offPeakImportCostPaisa = Math.round(netOffPeakUnits * tou.offPeakRatePaisa);
  const grandfatheredProtected =
    input.isExistingGrandfatheredSystem && !input.plannedCapacityModification;

  return {
    sros,
    chargeableLoadKw: Number(chargeableLoadKw.toFixed(2)),
    fixedChargePaisa,
    peakImportCostPaisa,
    offPeakImportCostPaisa,
    netOffPeakUnits,
    grandfatheredProtected,
    guidanceEn: [
      `3-Phase ToU Fixed Charge: ${formatPaisaAsPkr(tou.fixedChargePerKwPaisa)}/kW on max(50% load, MDI) = ${chargeableLoadKw} kW (${formatPaisaAsPkr(fixedChargePaisa)}).`,
      `Evening Peak import (${formatPaisaAsPkr(tou.peakRatePaisa, true)}/u) cannot be offset 1:1 by daytime Off-Peak export (${formatPaisaAsPkr(tou.offPeakRatePaisa, true)}/u benchmark).`,
      grandfatheredProtected
        ? `Grandfathered under ${sros.join(' & ')}: keep existing inverter/sanctioned capacity unchanged to retain legacy terms.`
        : `Modifying sanctioned/solar capacity forfeits grandfathering under ${sros.join(' & ')}.`
    ],
    guidanceUr: [
      `تھری فیز ToU فکسڈ چارج: ${formatPaisaAsPkr(tou.fixedChargePerKwPaisa)} فی کلو واٹ، max(50% لوڈ، MDI) = ${chargeableLoadKw} kW (${formatPaisaAsPkr(fixedChargePaisa)})۔`,
      `شام کے پیک اوقات (${formatPaisaAsPkr(tou.peakRatePaisa, true)}/یونٹ) کی برآمد سے براہ راست 1:1 کٹوتی نہیں ہوتی۔`,
      grandfatheredProtected
        ? `${sros.join(' اور ')} کے تحت پرانا معاہدہ برقرار رکھنے کے لیے سولر کی گنجائش میں تبدیلی نہ کریں۔`
        : `سولر کی گنجائش تبدیل کرنے سے پرانے نرخ کا تحفظ ختم ہو جاتا ہے۔`
    ]
  };
}

export interface SolarRegimeComparisonInput {
  sanctionedLoadKw: number;
  proposedSolarKw?: number;
  mdiKw: number;
  peakImportUnits: number;
  offPeakImportUnits: number;
  offPeakExportUnits: number;
  naeppBuybackRatePkrPerUnit?: number;
  installedBeforeFeb9_2026?: boolean;
  plannedCapacityModification?: boolean;
}

export interface SolarRegimeComparisonResult {
  chargeableLoadKw: number;
  fixedChargePaisa: number;
  exceedsSanctionedLoadCap: boolean;
  netBilling2026: {
    sro: string;
    contractTermYears: number;
    naeppBuybackRatePaisa: number;
    grossImportPaisa: number;
    exportCreditPaisa: number;
    netPayablePaisa: number;
    exportCarryoverCreditPaisa: number;
  };
  legacyNetMetering: {
    sros: readonly string[];
    contractTermYears: number;
    napppBuybackRatePaisa: number;
    grandfatheredPreFeb9_2026: boolean;
    reg21ExpansionTrapTriggered: boolean;
    grandfatheredProtected: boolean;
    netOffPeakUnits: number;
    peakImportCostPaisa: number;
    offPeakImportCostPaisa: number;
    surplusExportCreditPaisa: number;
    netPayablePaisa: number;
  };
  monthlyDifferencePaisa: number;
  annualDifferencePaisa: number;
  warningsEn: string[];
  warningsUr: string[];
}

export const NET_BILLING_NAEPP_RATE =
  NEPRA_DATA.tariffs.solar.netBillingNaeppRatePaisa / 100;
export const LEGACY_NET_METERING_NAPPP_RATE =
  NEPRA_DATA.tariffs.solar.legacyNetMeteringNapppRatePaisa / 100;

export function compareSolarRegimes(
  input: SolarRegimeComparisonInput
): SolarRegimeComparisonResult {
  const { tou, solar } = NEPRA_DATA.tariffs;
  const sanctionedLoadKw = Math.max(0.1, input.sanctionedLoadKw);
  const proposedSolarKw = Math.max(0, input.proposedSolarKw ?? sanctionedLoadKw);
  const exceedsSanctionedLoadCap = proposedSolarKw > sanctionedLoadKw;

  const chargeableLoadKw = Number(
    Math.max(sanctionedLoadKw * tou.fixedChargeLoadRatio, Math.max(0, input.mdiKw)).toFixed(2)
  );
  const fixedChargePaisa = Math.round(chargeableLoadKw * tou.fixedChargePerKwPaisa);

  const naeppPkr =
    input.naeppBuybackRatePkrPerUnit !== undefined &&
    Number.isFinite(input.naeppBuybackRatePkrPerUnit)
      ? Math.max(0, input.naeppBuybackRatePkrPerUnit)
      : NET_BILLING_NAEPP_RATE;
  const naeppBuybackRatePaisa = Math.round(naeppPkr * 100);
  const legacyNapppRatePaisa = solar.legacyNetMeteringNapppRatePaisa;

  const peakUnits = Math.max(0, input.peakImportUnits);
  const offPeakIn = Math.max(0, input.offPeakImportUnits);
  const offPeakOut = Math.max(0, input.offPeakExportUnits);

  const peakImportCostPaisa = Math.round(peakUnits * tou.peakRatePaisa);
  const grossOffPeakImportPaisa = Math.round(offPeakIn * tou.offPeakRatePaisa);
  const grossImportPaisa = peakImportCostPaisa + grossOffPeakImportPaisa;
  const exportCreditPaisa = Math.round(offPeakOut * naeppBuybackRatePaisa);

  const netBillingTotalBeforeCredit = fixedChargePaisa + grossImportPaisa;
  const netBillingPayablePaisa = Math.max(0, netBillingTotalBeforeCredit - exportCreditPaisa);
  const exportCarryoverCreditPaisa = Math.max(0, exportCreditPaisa - netBillingTotalBeforeCredit);

  const grandfatheredPreFeb9_2026 = Boolean(input.installedBeforeFeb9_2026);
  const reg21ExpansionTrapTriggered = Boolean(
    grandfatheredPreFeb9_2026 && input.plannedCapacityModification
  );
  const grandfatheredProtected = grandfatheredPreFeb9_2026 && !reg21ExpansionTrapTriggered;

  const netOffPeakUnits = Math.max(0, offPeakIn - offPeakOut);
  const surplusOffPeakExportUnits = Math.max(0, offPeakOut - offPeakIn);
  const offPeakImportCostPaisa = Math.round(netOffPeakUnits * tou.offPeakRatePaisa);
  const surplusExportCreditPaisa = Math.round(surplusOffPeakExportUnits * legacyNapppRatePaisa);
  const legacyPayablePaisa = Math.max(
    0,
    fixedChargePaisa + peakImportCostPaisa + offPeakImportCostPaisa - surplusExportCreditPaisa
  );

  const monthlyDifferencePaisa = netBillingPayablePaisa - legacyPayablePaisa;
  const annualDifferencePaisa = monthlyDifferencePaisa * 12;

  const warningsEn: string[] = [];
  const warningsUr: string[] = [];

  if (exceedsSanctionedLoadCap) {
    warningsEn.push(
      `100% Sanctioned-Load Cap exceeded: proposed ${proposedSolarKw} kW solar exceeds ${sanctionedLoadKw} kW sanctioned load under ${solar.netBillingSro}.`
    );
    warningsUr.push(
      `منظور شدہ لوڈ کی 100% حد سے تجاوز: ${proposedSolarKw} کلو واٹ سولر آپ کے ${sanctionedLoadKw} کلو واٹ منظور شدہ لوڈ سے زیادہ ہے۔`
    );
  }

  if (reg21ExpansionTrapTriggered) {
    warningsEn.push(
      `Reg. 21(2) Expansion-Void Trap: modifying capacity voids pre-9 Feb 2026 ${solar.legacySros.join(' + ')} grandfathering and drops ${solar.legacyContractYears}-yr term to ${solar.netBillingContractYears}-yr Net-Billing.`
    );
    warningsUr.push(
      `ریگولیشن 21(2) توسیع کا جال: سولر گنجائش بڑھانے سے 9 فروری 2026 سے پہلے کا ${solar.legacyContractYears} سالہ پرانا تحفظ ختم ہو کر ${solar.netBillingContractYears} سالہ نیٹ بلنگ لاگو ہو جائے گی۔`
    );
  }

  return {
    chargeableLoadKw,
    fixedChargePaisa,
    exceedsSanctionedLoadCap,
    netBilling2026: {
      sro: solar.netBillingSro,
      contractTermYears: solar.netBillingContractYears,
      naeppBuybackRatePaisa,
      grossImportPaisa,
      exportCreditPaisa,
      netPayablePaisa: netBillingPayablePaisa,
      exportCarryoverCreditPaisa
    },
    legacyNetMetering: {
      sros: Object.freeze([...solar.legacySros]),
      contractTermYears: solar.legacyContractYears,
      napppBuybackRatePaisa: legacyNapppRatePaisa,
      grandfatheredPreFeb9_2026,
      reg21ExpansionTrapTriggered,
      grandfatheredProtected,
      netOffPeakUnits,
      peakImportCostPaisa,
      offPeakImportCostPaisa,
      surplusExportCreditPaisa,
      netPayablePaisa: legacyPayablePaisa
    },
    monthlyDifferencePaisa,
    annualDifferencePaisa,
    warningsEn,
    warningsUr
  };
}

export const PHYSICAL_BILL_QR_ALLOWLIST = Object.freeze(['css.pitc.com.pk'] as const);

export interface QrScamPreset {
  readonly id: string;
  readonly labelEn: string;
  readonly labelUr: string;
  readonly payload: string;
  readonly expectedVerdict: ScamCheckResult['verdict'];
}

export const QR_SCAM_PRESETS: readonly QrScamPreset[] = Object.freeze([
  Object.freeze({
    id: 'official_css_pitc_qr',
    labelEn: 'Official Physical Bill QR (css.pitc.com.pk)',
    labelUr: 'اصل بجلی بل کیو آر کوڈ (css.pitc.com.pk)',
    payload: 'https://css.pitc.com.pk/bill?ref=14112233445566',
    expectedVerdict: 'SAFE_OFFICIAL'
  }),
  Object.freeze({
    id: 'shortener_cnic_otp_phish',
    labelEn: 'Fake Subsidy SMS (bit.ly + CNIC/OTP)',
    labelUr: 'جعلی سبسڈی پیغام (مختصر لنک + شناختی کارڈ/او ٹی پی)',
    payload: 'Free Bijli Relief: bit.ly/pitc-relief Enter CNIC 35202-1234567-1 and OTP code',
    expectedVerdict: 'SUSPICIOUS_SCAM'
  }),
  Object.freeze({
    id: 'fake_jazzcash_disconnection',
    labelEn: 'Fake Disconnection Wallet Demand',
    labelUr: 'جعلی بجلی بندش اور جاز کیش رقم کا مطالبہ',
    payload: 'Urgent RCO fee: http://pitc-bill-verify.xyz/pay send Rs 2,500 to JazzCash 0300-1234567',
    expectedVerdict: 'SUSPICIOUS_SCAM'
  })
]);

export interface Csm682InstallmentPreset {
  readonly id: string;
  readonly labelEn: string;
  readonly labelUr: string;
  readonly input: InstallmentAuditInput;
}

export const CSM_682_INSTALLMENT_PRESETS: readonly Csm682InstallmentPreset[] = Object.freeze([
  Object.freeze({
    id: 'first_installment_timely_zero_markup',
    labelEn: '1st Installment On-Time (0% Statutory Markup)',
    labelUr: 'پہلی قسط وقت پر (0% قانونی مارک اپ)',
    input: Object.freeze({
      principalPaisa: 3_000_000,
      totalInstallments: 3,
      installmentNumber: 1,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 0,
      paidOnTime: true,
      computerizedRevisedBillIssued: true
    })
  }),
  Object.freeze({
    id: 'first_installment_illegal_14pct',
    labelEn: '1st Installment Clerk Overcharge (14% Charged)',
    labelUr: 'پہلی قسط پر کلرک کی غیر قانونی 14% وصولی',
    input: Object.freeze({
      principalPaisa: 3_000_000,
      totalInstallments: 3,
      installmentNumber: 1,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 420_000,
      paidOnTime: true,
      computerizedRevisedBillIssued: false
    })
  }),
  Object.freeze({
    id: 'second_installment_pro_rata_30d',
    labelEn: '2nd Installment 30-Day Pro-Rata (14% p.a.)',
    labelUr: 'دوسری قسط 30 دن متناسب حساب (14% سالانہ)',
    input: Object.freeze({
      principalPaisa: 3_000_000,
      totalInstallments: 3,
      installmentNumber: 2,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 34_521,
      paidOnTime: true,
      computerizedRevisedBillIssued: true
    })
  }),
  Object.freeze({
    id: 'second_installment_flat_14pct_trap',
    labelEn: '2nd Installment Flat 14% Trap vs Pro-Rata',
    labelUr: 'دوسری قسط پر مکمل سالانہ 14% وصولی کا جال',
    input: Object.freeze({
      principalPaisa: 3_000_000,
      totalInstallments: 3,
      installmentNumber: 2,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 420_000,
      paidOnTime: true,
      computerizedRevisedBillIssued: false
    })
  })
]);

export interface Csm853RcoPreset {
  readonly id: string;
  readonly labelEn: string;
  readonly labelUr: string;
  readonly expectedStatutoryFeePaisa: number;
  readonly input: RcoFeeAuditInput;
}

export const CSM_853_RCO_PRESETS: readonly Csm853RcoPreset[] = Object.freeze([
  Object.freeze({
    id: 'tier_1_up_to_5k',
    labelEn: 'Tier 1: Arrears <= Rs 5,000 (Fee Rs 500)',
    labelUr: 'درجہ 1: بقایا 5,000 روپے تک (فیس 500 روپے)',
    expectedStatutoryFeePaisa: 50_000,
    input: Object.freeze({
      arrearAmountPaisa: 400_000,
      meterRemovedWithEro: true,
      chargedRcoFeePaisa: 50_000
    })
  }),
  Object.freeze({
    id: 'tier_2_up_to_20k',
    labelEn: 'Tier 2: Arrears <= Rs 20,000 (Fee Rs 800)',
    labelUr: 'درجہ 2: بقایا 20,000 روپے تک (فیس 800 روپے)',
    expectedStatutoryFeePaisa: 80_000,
    input: Object.freeze({
      arrearAmountPaisa: 1_500_000,
      meterRemovedWithEro: true,
      chargedRcoFeePaisa: 80_000
    })
  }),
  Object.freeze({
    id: 'tier_3_up_to_100k',
    labelEn: 'Tier 3: Arrears <= Rs 100,000 (Fee Rs 2,000)',
    labelUr: 'درجہ 3: بقایا 100,000 روپے تک (فیس 2,000 روپے)',
    expectedStatutoryFeePaisa: 200_000,
    input: Object.freeze({
      arrearAmountPaisa: 5_000_000,
      meterRemovedWithEro: true,
      chargedRcoFeePaisa: 200_000
    })
  }),
  Object.freeze({
    id: 'tier_4_up_to_1m',
    labelEn: 'Tier 4: Arrears <= Rs 1,000,000 (Fee Rs 4,000)',
    labelUr: 'درجہ 4: بقایا 10 لاکھ روپے تک (فیس 4,000 روپے)',
    expectedStatutoryFeePaisa: 400_000,
    input: Object.freeze({
      arrearAmountPaisa: 25_000_000,
      meterRemovedWithEro: true,
      chargedRcoFeePaisa: 400_000
    })
  }),
  Object.freeze({
    id: 'tier_5_above_1m',
    labelEn: 'Tier 5: Arrears > Rs 1,000,000 (Fee Rs 10,000)',
    labelUr: 'درجہ 5: بقایا 10 لاکھ روپے سے زائد (فیس 10,000 روپے)',
    expectedStatutoryFeePaisa: 1_000_000,
    input: Object.freeze({
      arrearAmountPaisa: 150_000_000,
      meterRemovedWithEro: true,
      chargedRcoFeePaisa: 1_000_000
    })
  }),
  Object.freeze({
    id: 'no_ero_zero_fee',
    labelEn: 'No Physical Removal / No ERO (Fee Rs 0)',
    labelUr: 'ای آر او کے بغیر میٹر نہ اترنے پر فیس صفر (Rs 0)',
    expectedStatutoryFeePaisa: 0,
    input: Object.freeze({
      arrearAmountPaisa: 1_500_000,
      meterRemovedWithEro: false,
      chargedRcoFeePaisa: 200_000
    })
  })
]);
