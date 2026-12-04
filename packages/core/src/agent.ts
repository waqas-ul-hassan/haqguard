import {
  auditProRataTrap,
  auditPtvFeeViolation,
  auditTenantProtection,
  auditVacantSSShield,
  auditWallMeterAndRollover,
  type WallMeterDisambiguationResult
} from './csm.js';
import { NEPRA_DATA, getUtilityInfo } from './data.js';
import { evaluateComplaintGate, type ComplaintGateEvaluation } from './firewall.js';
import { formatPaisaAsPkr, toAsciiDigits } from './parser.js';
import {
  BillAuditInputSchema,
  type AgentTraceStep,
  type BillAuditInput,
  type CsmFinding,
  type UtilityInfo
} from './schemas.js';
import { buildIntegritySealSvg, createIntegritySealCode } from './seal.js';
import { compareBillWithCsmProRata, type BillComparisonResult } from './tariff.js';

export interface EscalationChannels {
  utility: UtilityInfo;
  smsUri: string | null;
  mailtoUri: string;
  whatsappUri: string | null;
  wafaqiMohtasib: {
    escalationDayThreshold: number;
    regionalOfficesCount: number;
    implementationRatePercent: number;
    feePaisa: number;
  };
}

export interface HaqGuardAuditResult {
  input: BillAuditInput;
  utilityInfo: UtilityInfo;
  comparison: BillComparisonResult;
  wallCheck: WallMeterDisambiguationResult;
  findings: CsmFinding[];
  complaintGate: ComplaintGateEvaluation;
  trace: AgentTraceStep[];
  sealCode: string;
  sealSvg: string;
  escalation: EscalationChannels;
  totalIdentifiedOverchargePaisa: number;
  canUnlockEscalationPacket: boolean;
}

export function runHaqGuardAudit(
  rawInput: BillAuditInput,
  options?: { humanApproved?: boolean }
): HaqGuardAuditResult {
  const sanitizedRef = toAsciiDigits(rawInput.referenceNumber).replace(/[^0-9A-Za-z-]/g, '');
  const input = BillAuditInputSchema.parse({
    ...rawInput,
    referenceNumber: sanitizedRef
  });

  const utilityInfo = getUtilityInfo(input.utility);
  const comparison = compareBillWithCsmProRata(input);
  const wallCheck = auditWallMeterAndRollover(input);

  const findings: CsmFinding[] = [];
  const proRataFinding = auditProRataTrap(input, comparison);
  if (proRataFinding) findings.push(proRataFinding);
  if (wallCheck.finding) findings.push(wallCheck.finding);

  const vacantFinding = auditVacantSSShield(input, comparison);
  if (vacantFinding) findings.push(vacantFinding);

  const tenantFinding = auditTenantProtection(input);
  if (tenantFinding) findings.push(tenantFinding);

  const ptvFinding = auditPtvFeeViolation(input);
  if (ptvFinding) findings.push(ptvFinding);

  const complaintGate = evaluateComplaintGate(input, comparison, wallCheck);
  const humanApproved = Boolean(options?.humanApproved) && !complaintGate.complaintLocked;

  const billedGapPaisa =
    comparison.billedVariancePaisa !== null && comparison.billedVariancePaisa > 500
      ? comparison.billedVariancePaisa
      : 0;

  const totalIdentifiedOverchargePaisa = Math.max(
    billedGapPaisa,
    comparison.proRataOverchargePaisa +
      comparison.ptvViolationPaisa +
      (vacantFinding?.estimatedImpactPaisa ?? 0)
  );

  const hasNepraFlag =
    totalIdentifiedOverchargePaisa > 0 ||
    comparison.protectedStatusLostByDaysTrap ||
    comparison.ptvViolationPaisa > 0 ||
    findings.some((f) => f.severity === 'violation');

  const usedVision =
    input.extractionSource === 'byok_vision' || input.extractionSource === 'worker_vision';

  const trace: AgentTraceStep[] = [
    {
      step: 'extract_bill_byok',
      status: usedVision ? 'pass' : 'skipped',
      titleEn: 'Extract Bill Perception',
      titleUr: 'بل اسکین / دستی اندراج',
      detailEn: usedVision
        ? `Structured fields extracted via ${input.extractionSource}.`
        : 'Zero-AI offline mode active — manual/voice structured input used.',
      detailUr: usedVision
        ? `اختیاری وژن ماڈل سے بل کے اعداد اخذ کیے گئے۔`
        : 'مکمل آف لائن زیرو-اے آئی موڈ — صارف کے درج کردہ اعداد استعمال ہوئے۔'
    },
    {
      step: 'normalize_urdu_digits',
      status: 'pass',
      titleEn: 'Normalize Urdu & BiDi Digits',
      titleUr: 'اردو اور انگریزی ہندسوں کی تصدیق',
      detailEn: `Normalized Ref "${input.referenceNumber || 'N/A'}" and ${input.billedUnits} kWh.`,
      detailUr: `ریفرنس نمبر "${input.referenceNumber || 'موجود نہیں'}" اور ${input.billedUnits} یونٹ معیاری بنائے گئے۔`
    },
    {
      step: 'verify_wall_meter',
      status: wallCheck.wallMeterError
        ? 'flag'
        : wallCheck.disambiguationKind === 'MCO_NEEDS_4_READINGS'
          ? 'warn'
          : 'pass',
      titleEn: 'Verify Wall Meter & MCO/Rollover',
      titleUr: 'دیوار میٹر اور رول اوور جانچ',
      detailEn: wallCheck.finding
        ? wallCheck.finding.summaryEn
        : 'Wall-meter reading and dial progression verified.',
      detailUr: wallCheck.finding
        ? wallCheck.finding.summaryUr
        : 'دیوار میٹر کی ریڈنگ اور تسلسل درست ہے۔',
      citation: wallCheck.finding?.citation
    },
    {
      step: 'check_csm_prorata',
      status:
        comparison.proRataOverchargePaisa > 0 || comparison.protectedStatusLostByDaysTrap
          ? 'flag'
          : input.billingDays > NEPRA_DATA.csmRules.standardBillingDays
            ? 'warn'
            : 'pass',
      titleEn: 'Check CSM 6.1.1.1 Pro-Rata',
      titleUr: 'CSM 6.1.1.1 پرو ریٹا جانچ',
      detailEn: `${input.billedUnits}u / ${input.billingDays}d = ${comparison.expected.normalizedUnits30d}u per 30d.`,
      detailUr: `${input.billingDays} دنوں کے ${input.billedUnits} یونٹ = 30 دن کے ${comparison.expected.normalizedUnits30d} یونٹ۔`,
      citation: 'NEPRA CSM 6.1.1.1'
    },
    {
      step: 'verify_nepra_sro279',
      status: hasNepraFlag ? 'flag' : 'pass',
      titleEn: `Verify ${NEPRA_DATA.meta.sro}`,
      titleUr: `${NEPRA_DATA.meta.sro} ریگولیٹری حساب`,
      detailEn: `Expected ${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} (${comparison.expected.slabLabel}).`,
      detailUr: `قانونی متوقع بل ${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} (${comparison.expected.slabLabel})۔`,
      citation: NEPRA_DATA.meta.sro
    },
    {
      step: 'gate_human_approval',
      status: complaintGate.complaintLocked
        ? 'locked'
        : humanApproved
          ? 'pass'
          : 'ready',
      titleEn: 'Human Approval Gate',
      titleUr: 'انسانی منظوری کا مرحلہ',
      detailEn: complaintGate.complaintLocked
        ? complaintGate.titleEn
        : humanApproved
          ? 'Citizen approved evidence packet for SDO/CCMS/Mohtasib export.'
          : 'Awaiting explicit citizen confirmation before unlocking official drafts.',
      detailUr: complaintGate.complaintLocked
        ? complaintGate.titleUr
        : humanApproved
          ? 'شہری نے سرکاری شکایت پیکیٹ کی منظوری دے دی ہے۔'
          : 'پیکیٹ کھولنے سے پہلے صارف کی واضح منظوری درکار ہے۔'
    }
  ];

  const sealCode = createIntegritySealCode({
    utility: input.utility,
    referenceNumber: input.referenceNumber,
    billedUnits: input.billedUnits,
    expectedPayablePaisa: comparison.expected.totalPayablePaisa,
    billingMonth: input.billingMonth
  });

  const sealSvg = buildIntegritySealSvg({
    sealCode,
    sroCode: NEPRA_DATA.meta.sro,
    issuedDate: input.billingMonth
  });

  const briefText = `HaqGuard ${input.utility} Ref:${input.referenceNumber || 'N/A'} Units:${input.billedUnits} Expected:${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} Seal:${sealCode}`;
  const encodedBody = encodeURIComponent(briefText);
  const complaintEmail = utilityInfo.email ?? NEPRA_DATA.csmRules.officialComplaintEmail;
  const ccEmail = NEPRA_DATA.csmRules.officialCcComplaintEmail;
  const mailSubject = encodeURIComponent(
    `${input.utility} Billing Correction Request (${input.referenceNumber || 'Consumer'}) — ${NEPRA_DATA.meta.sro}`
  );

  const escalation: EscalationChannels = {
    utility: utilityInfo,
    smsUri: utilityInfo.smsShortcode
      ? `sms:${utilityInfo.smsShortcode}?body=${encodedBody}`
      : null,
    mailtoUri: `mailto:${complaintEmail}?cc=${ccEmail}&subject=${mailSubject}&body=${encodedBody}`,
    whatsappUri: utilityInfo.whatsapp
      ? `https://wa.me/${utilityInfo.whatsapp}?text=${encodedBody}`
      : null,
    wafaqiMohtasib: NEPRA_DATA.meta.wafaqiMohtasib
  };

  return {
    input,
    utilityInfo,
    comparison,
    wallCheck,
    findings,
    complaintGate,
    trace,
    sealCode,
    sealSvg,
    escalation,
    totalIdentifiedOverchargePaisa,
    canUnlockEscalationPacket: !complaintGate.complaintLocked && humanApproved
  };
}
