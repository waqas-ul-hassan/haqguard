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
  type TraceStepStatus,
  type UtilityInfo
} from './schemas.js';
import { buildIntegritySealSvg, createIntegritySealCode } from './seal.js';
import { compareBillWithCsmProRata, type BillComparisonResult } from './tariff.js';

export type TraceLayer = 'NEURAL' | 'SYMBOLIC' | 'HYBRID';
export type { TraceStepStatus };
export type FieldProvenance = 'AI_RAW' | 'USER_EDITED' | 'OFFLINE_PRESET' | 'MANUAL';
export type ExtractionMode = 'WORKER_GEMINI' | 'BYOK_GEMINI' | 'ZERO_AI_OFFLINE';

export interface FieldMetadata<T = unknown> {
  value: T;
  provenance: FieldProvenance;
  confidence?: number;
  originalAiValue?: T;
}

export interface TraceStep extends AgentTraceStep {
  layer: TraceLayer;
  stepOutcome: 'success' | 'fallback' | 'warning' | 'flagged' | 'locked' | 'ready';
  fallbackReason?: string;
  ruleRefs: string[];
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

export interface BillComparisonDiff {
  billedTotalPaisa: number | null;
  expectedTotalPaisa: number;
  variancePaisa: number | null;
  proRataOverchargePaisa: number;
  ptvViolationPaisa: number;
  totalIdentifiedOverchargePaisa: number;
  billedUnits: number;
  normalizedUnits30d: number;
  slabLabel: string;
  expectedSlabLabel: string;
  protectedStatusLostByDaysTrap: boolean;
  sroCode: string;
  isOvercharged: boolean;
}

export interface NeuroSymbolicAuditResult {
  extractionMode: ExtractionMode;
  fallbackReason: string | null;
  fieldProvenance: Partial<Record<keyof BillAuditInput, FieldMetadata<unknown>>>;
  steps: TraceStep[];
  diff: BillComparisonDiff;
  humanApprovalRequired: boolean;
  humanApproved: boolean;
  complaintLocked: boolean;
  checklistEn: string[];
  checklistUr: string[];
  totalDurationMs: number;
  sroCode: string;
}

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
  trace: TraceStep[];
  neuroSymbolic: NeuroSymbolicAuditResult;
  sealCode: string;
  sealSvg: string;
  escalation: EscalationChannels;
  totalIdentifiedOverchargePaisa: number;
  canUnlockEscalationPacket: boolean;
}

export interface RunHaqGuardAuditOptions {
  humanApproved?: boolean;
  highContrast?: boolean;
  extractionFallbackReason?: string;
  fieldProvenance?: Partial<Record<keyof BillAuditInput, FieldMetadata<unknown>>>;
  presetApplied?: boolean;
}

function nowHiResMs(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

function elapsedMsSince(startMs: number): number {
  const delta = nowHiResMs() - startMs;
  return Number(Math.max(0.01, delta).toFixed(2));
}

function sanitizeFallbackReason(reason?: string): string | undefined {
  if (!reason) return undefined;
  const cleaned = reason
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .replace(/https?:\/\/\S+/gi, '[URL]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length <= 160 ? cleaned : `${cleaned.slice(0, 157)}...`;
}

function toJsonSafeRecord(record: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(record, (_key, value: unknown) => {
      if (typeof value === 'number' && !Number.isFinite(value)) return null;
      return value === undefined ? null : value;
    })
  ) as Record<string, unknown>;
}

function resolveExtractionMode(source: BillAuditInput['extractionSource']): ExtractionMode {
  if (source === 'worker_vision') return 'WORKER_GEMINI';
  if (source === 'byok_vision') return 'BYOK_GEMINI';
  return 'ZERO_AI_OFFLINE';
}

function buildDefaultFieldProvenance(
  input: BillAuditInput,
  options?: RunHaqGuardAuditOptions
): Partial<Record<keyof BillAuditInput, FieldMetadata<unknown>>> {
  const defaultProvenance: FieldProvenance =
    options?.presetApplied
      ? 'OFFLINE_PRESET'
      : input.extractionSource === 'byok_vision' || input.extractionSource === 'worker_vision'
        ? 'AI_RAW'
        : 'MANUAL';

  const base: Partial<Record<keyof BillAuditInput, FieldMetadata<unknown>>> = {
    utility: { value: input.utility, provenance: defaultProvenance },
    referenceNumber: { value: input.referenceNumber, provenance: defaultProvenance },
    billingDays: { value: input.billingDays, provenance: defaultProvenance },
    billedUnits: { value: input.billedUnits, provenance: defaultProvenance },
    sanctionedLoadKw: { value: input.sanctionedLoadKw, provenance: defaultProvenance }
  };

  if (options?.fieldProvenance) {
    return { ...base, ...options.fieldProvenance };
  }
  return base;
}

export function runHaqGuardAudit(
  rawInput: BillAuditInput,
  options?: RunHaqGuardAuditOptions
): HaqGuardAuditResult {
  const auditStartMs = nowHiResMs();

  // Step 1: Perception / Extraction layer (NEURAL when Vision succeeded, HYBRID on offline/fallback)
  const t0Extract = nowHiResMs();
  const extractionMode = resolveExtractionMode(rawInput.extractionSource);
  const usedVision = extractionMode === 'WORKER_GEMINI' || extractionMode === 'BYOK_GEMINI';
  const sanitizedFallback = sanitizeFallbackReason(options?.extractionFallbackReason);
  const extractOutcome: 'success' | 'fallback' =
    usedVision && !sanitizedFallback ? 'success' : 'fallback';
  const effectiveFallbackReason =
    extractOutcome === 'fallback'
      ? sanitizedFallback ?? 'Zero-AI offline mode active; using local manual/preset/voice input.'
      : undefined;
  const extractLayer: TraceLayer = extractOutcome === 'success' ? 'NEURAL' : 'HYBRID';
  const extractDurationMs = elapsedMsSince(t0Extract);

  // Step 2: Symbolic Urdu/Eastern-Arabic digit & 14-digit PITC reference normalization
  const t0Norm = nowHiResMs();
  const rawRefStr = String(rawInput.referenceNumber ?? '');
  const asciiRef = toAsciiDigits(rawRefStr);
  const sanitizedRef = asciiRef.replace(/[^0-9A-Za-z-]/g, '');
  const input = BillAuditInputSchema.parse({
    ...rawInput,
    referenceNumber: sanitizedRef
  });
  const normDurationMs = elapsedMsSince(t0Norm);

  const utilityInfo = getUtilityInfo(input.utility);

  // Step 3: Symbolic wall-meter & MCO/rollover verification
  const t0Wall = nowHiResMs();
  const wallCheck = auditWallMeterAndRollover(input);
  const wallDurationMs = elapsedMsSince(t0Wall);

  // Step 4 & 5: Symbolic NEPRA S.R.O. 279(I)/2026 math & CSM 6.1.1.1 pro-rata check
  const t0Tariff = nowHiResMs();
  const comparison = compareBillWithCsmProRata(input);
  const vacantFinding = auditVacantSSShield(input, comparison);
  const tenantFinding = auditTenantProtection(input);
  const ptvFinding = auditPtvFeeViolation(input);
  const tariffDurationMs = elapsedMsSince(t0Tariff);

  const t0ProRata = nowHiResMs();
  const findings: CsmFinding[] = [];
  const proRataFinding = auditProRataTrap(input, comparison);
  if (proRataFinding) findings.push(proRataFinding);
  const proRataDurationMs = elapsedMsSince(t0ProRata);

  if (wallCheck.finding) findings.push(wallCheck.finding);
  if (vacantFinding) findings.push(vacantFinding);
  if (tenantFinding) findings.push(tenantFinding);
  if (ptvFinding) findings.push(ptvFinding);

  // Step 6: Symbolic human-approval gate & complaint checklist
  const t0Gate = nowHiResMs();
  const complaintGate = evaluateComplaintGate(input, comparison, wallCheck);
  const humanApproved = Boolean(options?.humanApproved) && !complaintGate.complaintLocked;
  const checklistEn = [
    `Confirm 14-digit Reference No. (${input.referenceNumber || 'Pending'}) and DISCO (${input.utility}).`,
    `Verify wall-meter reading photo (${input.wallMeterReading ?? 'Not provided'}) matches physical meter.`,
    'Confirm no CNIC or OTP was entered and review Copy 1 & Copy 2 SDO Diary Stamp packet.'
  ];
  const checklistUr = [
    `14 ہندسوں کا ریفرنس نمبر (${input.referenceNumber || 'درکار'}) اور ڈسکو (${input.utility}) کی تصدیق کریں۔`,
    `تصدیق کریں کہ دیوار میٹر کی تصویر (${input.wallMeterReading ?? 'درج نہیں'}) اصل میٹر سے مطابقت رکھتی ہے۔`,
    'تصدیق کریں کہ شناختی کارڈ یا او ٹی پی درج نہیں کیا گیا اور کاپی 1 و 2 ڈائری مہر کا جائزہ لیں۔'
  ];
  const gateDurationMs = elapsedMsSince(t0Gate);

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

  const diff: BillComparisonDiff = {
    billedTotalPaisa: input.billedTotalPaisa ?? null,
    expectedTotalPaisa: comparison.expected.totalPayablePaisa,
    variancePaisa: comparison.billedVariancePaisa,
    proRataOverchargePaisa: comparison.proRataOverchargePaisa,
    ptvViolationPaisa: comparison.ptvViolationPaisa,
    totalIdentifiedOverchargePaisa,
    billedUnits: input.billedUnits,
    normalizedUnits30d: comparison.expected.normalizedUnits30d,
    slabLabel: comparison.naiveWithoutProRata.slabLabel,
    expectedSlabLabel: comparison.expected.slabLabel,
    protectedStatusLostByDaysTrap: comparison.protectedStatusLostByDaysTrap,
    sroCode: NEPRA_DATA.meta.sro,
    isOvercharged: totalIdentifiedOverchargePaisa > 0 || hasNepraFlag
  };

  const wallMeterDeltaUnits =
    input.wallMeterReading !== undefined && input.billCurrentReading !== undefined
      ? Number((input.billCurrentReading - input.wallMeterReading).toFixed(2))
      : null;

  const nepaRuleRefs = Array.from(
    new Set([
      NEPRA_DATA.meta.sro,
      ...(vacantFinding ? [vacantFinding.citation] : []),
      ...(tenantFinding ? [tenantFinding.citation] : []),
      ...(ptvFinding ? [ptvFinding.citation] : [])
    ])
  );

  const trace: TraceStep[] = [
    {
      step: 'extract_bill_byok',
      layer: extractLayer,
      status: extractOutcome === 'success' ? 'pass' : 'skipped',
      stepOutcome: extractOutcome,
      ...(effectiveFallbackReason ? { fallbackReason: effectiveFallbackReason } : {}),
      durationMs: extractDurationMs,
      ruleRefs:
        extractOutcome === 'success'
          ? ['GEMINI-VISION-STRUCTURED-EXTRACT', 'ZERO-CNIC-PII-REDACTION']
          : ['ZERO-AI-OFFLINE-CORE'],
      input: toJsonSafeRecord({
        extractionMode,
        extractionSource: rawInput.extractionSource ?? 'manual',
        hasFallbackReason: Boolean(sanitizedFallback)
      }),
      output: toJsonSafeRecord({
        outcome: extractOutcome,
        mode: extractionMode,
        fallbackReason: effectiveFallbackReason ?? null
      }),
      titleEn: 'Extract Bill Perception',
      titleUr: 'بل اسکین / دستی اندراج',
      detailEn:
        extractOutcome === 'success'
          ? `Structured fields extracted via ${input.extractionSource}.`
          : effectiveFallbackReason ??
            'Zero-AI offline mode active — manual/voice structured input used.',
      detailUr:
        extractOutcome === 'success'
          ? 'اختیاری وژن ماڈل سے بل کے اعداد اخذ کیے گئے۔'
          : 'مکمل آف لائن زیرو-اے آئی موڈ — صارف کے درج کردہ اعداد استعمال ہوئے۔'
    },
    {
      step: 'normalize_urdu_digits',
      layer: 'SYMBOLIC',
      status: 'pass',
      stepOutcome: 'success',
      durationMs: normDurationMs,
      ruleRefs: ['UNICODE-BIDI-ASCII', 'PITC-14-DIGIT-REF'],
      input: toJsonSafeRecord({
        rawReferenceNumber: rawRefStr,
        utility: rawInput.utility,
        billedUnits: rawInput.billedUnits
      }),
      output: toJsonSafeRecord({
        normalizedReferenceNumber: input.referenceNumber,
        utilityCode: utilityInfo.code,
        billedUnits: input.billedUnits,
        is14DigitRef: /^\d{14}$/.test(input.referenceNumber)
      }),
      titleEn: 'Normalize Urdu & BiDi Digits',
      titleUr: 'اردو اور انگریزی ہندسوں کی تصدیق',
      detailEn: `Normalized Ref "${input.referenceNumber || 'N/A'}" and ${input.billedUnits} kWh.`,
      detailUr: `ریفرنس نمبر "${input.referenceNumber || 'موجود نہیں'}" اور ${input.billedUnits} یونٹ معیاری بنائے گئے۔`
    },
    {
      step: 'verify_wall_meter',
      layer: 'SYMBOLIC',
      status: wallCheck.wallMeterError
        ? 'flag'
        : wallCheck.disambiguationKind === 'MCO_NEEDS_4_READINGS'
          ? 'warn'
          : 'pass',
      stepOutcome: wallCheck.wallMeterError
        ? 'flagged'
        : wallCheck.disambiguationKind === 'MCO_NEEDS_4_READINGS'
          ? 'warning'
          : 'success',
      durationMs: wallDurationMs,
      ruleRefs: wallCheck.finding
        ? [wallCheck.finding.citation]
        : ['NEPRA CSM 2025 Cl. 6.1 (Meter Reading Verification)'],
      input: toJsonSafeRecord({
        previousReading: input.previousReading ?? null,
        billCurrentReading: input.billCurrentReading ?? null,
        wallMeterReading: input.wallMeterReading ?? null,
        meterStatusCode: input.meterStatusCode,
        hasMcoReadings: Boolean(input.mcoReadings)
      }),
      output: toJsonSafeRecord({
        wallMeterError: wallCheck.wallMeterError,
        disambiguationKind: wallCheck.disambiguationKind,
        wallMeterDeltaUnits,
        findingRuleId: wallCheck.finding?.ruleId ?? null
      }),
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
      layer: 'SYMBOLIC',
      status:
        comparison.proRataOverchargePaisa > 0 || comparison.protectedStatusLostByDaysTrap
          ? 'flag'
          : input.billingDays > NEPRA_DATA.csmRules.standardBillingDays
            ? 'warn'
            : 'pass',
      stepOutcome:
        comparison.proRataOverchargePaisa > 0 || comparison.protectedStatusLostByDaysTrap
          ? 'flagged'
          : input.billingDays > NEPRA_DATA.csmRules.standardBillingDays
            ? 'warning'
            : 'success',
      durationMs: proRataDurationMs,
      ruleRefs: ['NEPRA CSM 2025 Cl. 6.1.1.1'],
      input: toJsonSafeRecord({
        billedUnits: input.billedUnits,
        billingDays: input.billingDays,
        standardBillingDays: NEPRA_DATA.csmRules.standardBillingDays,
        hasSixMonthProtectedHistory: input.hasSixMonthProtectedHistory
      }),
      output: toJsonSafeRecord({
        normalizedUnits30d: comparison.expected.normalizedUnits30d,
        carryForwardUnits: comparison.expected.carryForwardUnits,
        proRataOverchargePaisa: comparison.proRataOverchargePaisa,
        protectedStatusLostByDaysTrap: comparison.protectedStatusLostByDaysTrap
      }),
      titleEn: 'Check CSM 6.1.1.1 Pro-Rata',
      titleUr: 'CSM 6.1.1.1 پرو ریٹا جانچ',
      detailEn: `${input.billedUnits}u / ${input.billingDays}d = ${comparison.expected.normalizedUnits30d}u per 30d.`,
      detailUr: `${input.billingDays} دنوں کے ${input.billedUnits} یونٹ = 30 دن کے ${comparison.expected.normalizedUnits30d} یونٹ۔`,
      citation: 'NEPRA CSM 6.1.1.1'
    },
    {
      step: 'verify_nepra_sro279',
      layer: 'SYMBOLIC',
      status: hasNepraFlag ? 'flag' : 'pass',
      stepOutcome: hasNepraFlag ? 'flagged' : 'success',
      durationMs: tariffDurationMs,
      ruleRefs: nepaRuleRefs,
      input: toJsonSafeRecord({
        utility: input.utility,
        phase: input.phase,
        sanctionedLoadKw: input.sanctionedLoadKw,
        billedUnits: input.billedUnits,
        billedTotalPaisa: input.billedTotalPaisa ?? null,
        isFiler: input.isFiler,
        isCantonment: input.isCantonment,
        includeProvincialED: comparison.expected.includeProvincialED
      }),
      output: toJsonSafeRecord({
        ...diff,
        findingCount: findings.length
      }),
      titleEn: `Verify ${NEPRA_DATA.meta.sro}`,
      titleUr: `${NEPRA_DATA.meta.sro} ریگولیٹری حساب`,
      detailEn: `Expected ${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} (${comparison.expected.slabLabel}).`,
      detailUr: `قانونی متوقع بل ${formatPaisaAsPkr(comparison.expected.totalPayablePaisa)} (${comparison.expected.slabLabel})۔`,
      citation: NEPRA_DATA.meta.sro
    },
    {
      step: 'gate_human_approval',
      layer: 'SYMBOLIC',
      status: complaintGate.complaintLocked
        ? 'locked'
        : humanApproved
          ? 'pass'
          : 'ready',
      stepOutcome: complaintGate.complaintLocked
        ? 'locked'
        : humanApproved
          ? 'success'
          : 'ready',
      durationMs: gateDurationMs,
      ruleRefs: ['NEPRA CSM 6.8.2', 'PECA-2016-NO-AUTO-SUBMIT'],
      input: toJsonSafeRecord({
        requestedHumanApproved: Boolean(options?.humanApproved),
        complaintLocked: complaintGate.complaintLocked,
        totalIdentifiedOverchargePaisa
      }),
      output: toJsonSafeRecord({
        humanApproved,
        complaintLocked: complaintGate.complaintLocked,
        canUnlockEscalationPacket: !complaintGate.complaintLocked && humanApproved,
        checklistCount: checklistEn.length
      }),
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

  const neuroSymbolic: NeuroSymbolicAuditResult = {
    extractionMode,
    fallbackReason: effectiveFallbackReason ?? null,
    fieldProvenance: buildDefaultFieldProvenance(input, options),
    steps: trace,
    diff,
    humanApprovalRequired: !complaintGate.complaintLocked,
    humanApproved,
    complaintLocked: complaintGate.complaintLocked,
    checklistEn,
    checklistUr,
    totalDurationMs: elapsedMsSince(auditStartMs),
    sroCode: NEPRA_DATA.meta.sro
  };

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
    issuedDate: input.billingMonth,
    highContrast: options?.highContrast
  });

  const cleanExpectedPkr = formatPaisaAsPkr(comparison.expected.totalPayablePaisa);
  const cleanRef = input.referenceNumber || 'N/A';
  const smsRaw = `HaqGuard ${input.utility} Ref:${cleanRef} U:${input.billedUnits} Exp:${cleanExpectedPkr} Seal:${sealCode}`
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  const smsBody = smsRaw.length <= 160 ? smsRaw : smsRaw.slice(0, 160);

  const briefText = `HaqGuard ${input.utility} Ref:${cleanRef} Units:${input.billedUnits} Expected:${cleanExpectedPkr} Seal:${sealCode}`;
  const encodedBody = encodeURIComponent(briefText);
  const complaintEmail = utilityInfo.email ?? NEPRA_DATA.csmRules.officialComplaintEmail;
  const ccEmail = NEPRA_DATA.csmRules.officialCcComplaintEmail;
  const mailSubject = encodeURIComponent(
    `${input.utility} Billing Correction Request (${input.referenceNumber || 'Consumer'}) — ${NEPRA_DATA.meta.sro}`
  );

  const escalation: EscalationChannels = {
    utility: utilityInfo,
    smsUri: utilityInfo.smsShortcode
      ? `sms:${utilityInfo.smsShortcode}?body=${encodeURIComponent(smsBody)}`
      : null,
    mailtoUri: `mailto:${complaintEmail}?cc=${ccEmail}&subject=${mailSubject}&body=${encodedBody}`,
    whatsappUri: utilityInfo.whatsapp
      ? `https://wa.me/${utilityInfo.whatsapp}?text=${encodedBody}`
      : `https://wa.me/?text=${encodedBody}`,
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
    neuroSymbolic,
    sealCode,
    sealSvg,
    escalation,
    totalIdentifiedOverchargePaisa,
    canUnlockEscalationPacket: !complaintGate.complaintLocked && humanApproved
  };
}
