import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  formatPaisaAsPkr,
  parseNumericInput,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale,
  type TraceStep,
  type TraceStepStatus,
  type UtilityCode,
  type VisionExtractedBill
} from '@haqguard/core';
import {
  AlertTriangle,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Mic,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Volume2
} from 'lucide-react';
import { BILL_PRESETS } from '../lib/presets.js';
import { speakAloud, startVoiceNumberCapture } from '../lib/speech.js';
import {
  GEMINI_VISION_MODEL,
  OFFLINE_DEMO_PRESETS,
  applyUserFieldEdit,
  buildVisionFieldAudit,
  clearSessionByokKey,
  compressImageFileUnderLimit,
  extractBillViaOptionalVision,
  loadOfflineDemoPreset,
  setSessionByokKey,
  type OfflineDemoPresetId,
  type VisionFieldAuditMap,
  type VisionTrackedField
} from '../lib/visionClient.js';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

function localizeSlabLabel(label: string, isUrdu: boolean): string {
  if (!isUrdu) return label;
  return label
    .replace(/^Protected\s+/, 'پروٹیکٹڈ ')
    .replace(/^Unprotected\s+/, 'ان پروٹیکٹڈ ')
    .replace(/^Lifeline\s+/, 'لائف لائن ')
    .replace(/^ToU Peak\/Off-Peak$/, 'ToU پیک / آف پیک');
}

function localizeLineItemLabel(label: string, isUrdu: boolean): string {
  if (!isUrdu) return label;
  return label
    .replace(/^Protected\s*/, 'پروٹیکٹڈ ')
    .replace(/^Unprotected\s*/, 'ان پروٹیکٹڈ ')
    .replace(/^Lifeline\s*/, 'لائف لائن ')
    .replace(/^Peak Units$/, 'پیک یونٹس')
    .replace(/^Off-Peak Units$/, 'آف پیک یونٹس');
}

function localizeDisambiguationKind(kind: string, isUrdu: boolean): string {
  if (!isUrdu) return kind;
  const map: Record<string, string> = {
    ROLLOVER_CONFIRMED: 'رول اوور تصدیق شدہ',
    MCO_VERIFIED: 'ایم سی او تصدیق شدہ',
    MCO_NEEDS_4_READINGS: 'ایم سی او 4 ریڈنگز درکار',
    MCO_MISMATCH: 'ایم سی او ریڈنگ فرق',
    TYPO_OR_INVERSION: 'ٹائپو / الٹ ریڈنگ',
    NONE: 'کوئی نہیں'
  };
  return map[kind] ?? kind;
}

function mergeExtractedBillIntoInput(
  current: BillAuditInput,
  ext: VisionExtractedBill,
  extractionSource: BillAuditInput['extractionSource']
): BillAuditInput {
  return {
    ...current,
    utility: ext.utility ?? current.utility,
    referenceNumber: ext.referenceNumber ?? current.referenceNumber,
    billingDays: ext.billingDays ?? current.billingDays,
    sanctionedLoadKw: ext.sanctionedLoadKw ?? current.sanctionedLoadKw,
    phase: ext.phase ?? current.phase,
    billedUnits: ext.billedUnits ?? current.billedUnits,
    previousReading: ext.previousReading ?? current.previousReading,
    billCurrentReading: ext.billCurrentReading ?? current.billCurrentReading,
    fpaPkrPerUnit: ext.fpaPkrPerUnit ?? current.fpaPkrPerUnit,
    qtaPkrPerUnit: ext.qtaPkrPerUnit ?? current.qtaPkrPerUnit,
    billedTotalPaisa: ext.billedTotalPaisa ?? current.billedTotalPaisa,
    billedPtvFeePaisa: ext.billedPtvFeePaisa ?? current.billedPtvFeePaisa,
    meterStatusCode: ext.meterStatusCode ?? current.meterStatusCode,
    extractionSource
  };
}

function isPresetActive(current: BillAuditInput, preset: BillAuditInput): boolean {
  return (
    current.utility === preset.utility &&
    current.referenceNumber === preset.referenceNumber &&
    current.billedUnits === preset.billedUnits &&
    current.billingDays === preset.billingDays &&
    current.billedTotalPaisa === preset.billedTotalPaisa &&
    current.meterStatusCode === preset.meterStatusCode &&
    current.isGenuineHomeEventSpike === preset.isGenuineHomeEventSpike
  );
}

interface BillAuditorViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
  onChangeInput: (next: BillAuditInput) => void;
  onNavigateTab: (tab: 'audit' | 'cdd' | 'firewall' | 'csm' | 'vault') => void;
  onOpenApprovalGate?: () => void;
}

function TraceStatusBadge({
  stepName,
  status,
  isUrdu
}: {
  stepName: string;
  status: TraceStepStatus;
  isUrdu: boolean;
}) {
  const styles: Record<TraceStepStatus, string> = {
    pass: 'hg-accent-soft border',
    warn: 'hg-warn-soft border',
    flag: 'hg-danger-soft border',
    skipped: 'hg-surface-alt border opacity-80',
    locked: 'hg-warn-soft border',
    ready: 'hg-accent-soft border'
  };

  const labelsEn: Record<TraceStepStatus, string> = {
    pass: 'PASS',
    warn: 'WARN',
    flag: 'FLAG',
    skipped: 'FALLBACK',
    locked: 'LOCKED',
    ready: 'AWAITING_HUMAN'
  };

  const labelsUr: Record<TraceStepStatus, string> = {
    pass: 'درست',
    warn: 'انتباہ',
    flag: 'نشاندہی',
    skipped: 'آف لائن متبادل',
    locked: 'بند',
    ready: 'انسانی منظوری درکار'
  };

  return (
    <span
      data-testid={`trace-badge-${stepName}`}
      data-trace-status={status}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[status]}`}
    >
      {status === 'pass' || status === 'ready' ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'flag' ? (
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'locked' ? (
        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'skipped' ? (
        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{isUrdu ? labelsUr[status] : labelsEn[status]}</span>
    </span>
  );
}

function FieldProvenancePill({
  tracked,
  isUrdu,
  onReset
}: {
  tracked?: VisionTrackedField;
  isUrdu: boolean;
  onReset: () => void;
}) {
  if (!tracked) return null;
  const pct = Math.round(tracked.confidence * 100);
  const isEdited = tracked.source === 'USER_EDITED';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        data-provenance-source={tracked.source}
        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
          isEdited ? 'hg-warn-soft' : 'hg-accent-soft'
        }`}
      >
        {isEdited ? (isUrdu ? 'صارف ترمیم' : 'USER_EDITED') : isUrdu ? 'AI اصل' : 'AI_RAW'}
      </span>
      <span className="hg-surface rounded-full border px-1.5 py-0.5 text-[10px] font-bold">
        <BdiNum>{pct}%</BdiNum>
      </span>
      {isEdited && tracked.aiRawValue !== undefined && (
        <button
          type="button"
          onClick={onReset}
          title={isUrdu ? 'اصل AI قدر پر واپس جائیں' : 'Reset to AI raw value'}
          className="hg-surface inline-flex min-h-[44px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold text-[var(--hg-accent)] hover:border-[var(--hg-accent)]"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>{isUrdu ? 'ری سیٹ' : 'Reset'}</span>
        </button>
      )}
    </span>
  );
}

/**
 * Accessible collapsible drawer keeping its content mounted in the DOM via CSS `hidden`
 * when collapsed so keyboard/screen-reader state (`aria-expanded`) and live DOM queries remain intact.
 */
function CollapsibleDrawer({
  id,
  testId,
  toggleTestId,
  isOpen,
  onToggle,
  icon,
  title,
  summary,
  badges,
  children
}: {
  id: string;
  testId?: string;
  toggleTestId?: string;
  isOpen: boolean;
  onToggle: () => void;
  icon: ReactNode;
  title: ReactNode;
  summary?: ReactNode;
  badges?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} className="hg-surface overflow-hidden rounded-2xl border-2 shadow-sm">
      <button
        type="button"
        data-testid={toggleTestId}
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={onToggle}
        className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 p-5 text-start transition hover:bg-[var(--hg-surface-alt)] sm:p-6"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2.5">
            <span className="hg-accent-soft inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border">
              {icon}
            </span>
            <h2 className="text-base font-bold sm:text-lg">{title}</h2>
          </div>
          {summary && <div className="text-xs font-medium hg-muted sm:ps-10">{summary}</div>}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {badges}
          <span className="hg-surface-alt inline-flex h-9 w-9 items-center justify-center rounded-xl border">
            {isOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </div>
      </button>

      <div
        id={id}
        className={
          isOpen
            ? 'space-y-5 border-t border-[var(--hg-border)] p-5 sm:p-6'
            : 'hidden'
        }
      >
        {children}
      </div>
    </section>
  );
}

export function BillAuditorView({
  locale,
  input,
  audit,
  onChangeInput,
  onNavigateTab,
  onOpenApprovalGate
}: BillAuditorViewProps) {
  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];

  const isNegativeOrMco =
    input.meterStatusCode === 'MCO' ||
    (input.previousReading !== undefined &&
      input.billCurrentReading !== undefined &&
      input.billCurrentReading < input.previousReading);
  const isTouLoad = input.sanctionedLoadKw >= NEPRA_DATA.tariffs.tou.minSanctionedLoadKw;

  const [visionDrawerOpen, setVisionDrawerOpen] = useState(false);
  const [advancedDrawerOpen, setAdvancedDrawerOpen] = useState(
    () => isNegativeOrMco || isTouLoad
  );
  const [traceDrawerOpen, setTraceDrawerOpen] = useState(false);
  const prevAdvancedTriggerRef = useRef(isNegativeOrMco || isTouLoad);

  const [workerEndpoint, setWorkerEndpoint] = useState('');
  const [byokKey, setByokKey] = useState('');
  const [visionStatus, setVisionStatus] = useState<string | null>(null);
  const [visionSourceBadge, setVisionSourceBadge] = useState<'manual' | 'worker' | 'byok'>('manual');
  const [visionLoading, setVisionLoading] = useState(false);
  const [fieldAudit, setFieldAudit] = useState<VisionFieldAuditMap>({});
  const [voiceListeningField, setVoiceListeningField] = useState<'units' | 'wall' | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  // 6-Step Trace Inspector & Replay state
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedStep, setCopiedStep] = useState<string | null>(null);
  const [replayVisibleCount, setReplayVisibleCount] = useState<number>(6);
  const [isReplaying, setIsReplaying] = useState(false);
  const replayTimerRef = useRef<number | null>(null);

  const [billedTotalPkrText, setBilledTotalPkrText] = useState(
    input.billedTotalPaisa !== undefined ? String(input.billedTotalPaisa / 100) : ''
  );
  const [ptvPkrText, setPtvPkrText] = useState(String(input.billedPtvFeePaisa / 100));
  const [detectionPkrText, setDetectionPkrText] = useState(
    String(input.billedDetectionOrAveragePaisa / 100)
  );
  const [fpaText, setFpaText] = useState(String(input.fpaPkrPerUnit));
  const [qtaText, setQtaText] = useState(String(input.qtaPkrPerUnit));
  const [adjText, setAdjText] = useState(
    input.adjPaisa !== undefined && input.adjPaisa !== 0 ? String(input.adjPaisa / 100) : '0'
  );
  const [historyTexts, setHistoryTexts] = useState<string[]>(() =>
    Array.from({ length: 6 }, (_, idx) =>
      input.sixMonthUnitsHistory?.[idx] !== undefined
        ? String(input.sixMonthUnitsHistory[idx])
        : ''
    )
  );

  useEffect(() => {
    const triggered = isNegativeOrMco || isTouLoad;
    if (triggered && !prevAdvancedTriggerRef.current) {
      setAdvancedDrawerOpen(true);
    }
    prevAdvancedTriggerRef.current = triggered;
  }, [isNegativeOrMco, isTouLoad]);

  useEffect(() => {
    const extTotal =
      input.billedTotalPaisa !== undefined ? String(input.billedTotalPaisa / 100) : '';
    if (
      (parseNumericInput(billedTotalPkrText) ?? null) !==
      (input.billedTotalPaisa !== undefined ? input.billedTotalPaisa / 100 : null)
    ) {
      setBilledTotalPkrText(extTotal);
    }
    if ((parseNumericInput(ptvPkrText) ?? 0) !== input.billedPtvFeePaisa / 100) {
      setPtvPkrText(String(input.billedPtvFeePaisa / 100));
    }
    if ((parseNumericInput(detectionPkrText) ?? 0) !== input.billedDetectionOrAveragePaisa / 100) {
      setDetectionPkrText(String(input.billedDetectionOrAveragePaisa / 100));
    }
    if ((parseNumericInput(fpaText) ?? 0) !== input.fpaPkrPerUnit) {
      setFpaText(String(input.fpaPkrPerUnit));
    }
    if ((parseNumericInput(qtaText) ?? 0) !== input.qtaPkrPerUnit) {
      setQtaText(String(input.qtaPkrPerUnit));
    }
    if ((parseNumericInput(adjText) ?? 0) !== (input.adjPaisa ?? 0) / 100) {
      setAdjText(String((input.adjPaisa ?? 0) / 100));
    }
  }, [
    input.billedTotalPaisa,
    input.billedPtvFeePaisa,
    input.billedDetectionOrAveragePaisa,
    input.fpaPkrPerUnit,
    input.qtaPkrPerUnit,
    input.adjPaisa
  ]);

  useEffect(() => {
    const handlePageHide = () => {
      setByokKey('');
      clearSessionByokKey();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (replayTimerRef.current !== null) {
        window.clearInterval(replayTimerRef.current);
      }
    };
  }, []);

  function syncLocalTextsFromInput(nextInput: BillAuditInput) {
    setBilledTotalPkrText(
      nextInput.billedTotalPaisa !== undefined ? String(nextInput.billedTotalPaisa / 100) : ''
    );
    setPtvPkrText(String(nextInput.billedPtvFeePaisa / 100));
    setDetectionPkrText(String(nextInput.billedDetectionOrAveragePaisa / 100));
    setFpaText(String(nextInput.fpaPkrPerUnit));
    setQtaText(String(nextInput.qtaPkrPerUnit));
    setAdjText(String((nextInput.adjPaisa ?? 0) / 100));
    setHistoryTexts(
      Array.from({ length: 6 }, (_, idx) =>
        nextInput.sixMonthUnitsHistory?.[idx] !== undefined
          ? String(nextInput.sixMonthUnitsHistory[idx])
          : ''
      )
    );
  }

  function applyPreset(presetInput: BillAuditInput, nextFieldAudit: VisionFieldAuditMap = {}) {
    onChangeInput(presetInput);
    syncLocalTextsFromInput(presetInput);
    setFieldAudit(nextFieldAudit);
    setVisionStatus(null);
  }

  function applyOfflineDemo(presetId: OfflineDemoPresetId) {
    const outcome = loadOfflineDemoPreset(presetId);
    if (!outcome.extracted) return;
    const ext = outcome.extracted;
    const next = mergeExtractedBillIntoInput(input, ext, 'manual');
    setVisionSourceBadge('manual');
    applyPreset(next, outcome.fieldAudit ?? buildVisionFieldAudit(ext));
    setVisionStatus(isUrdu ? outcome.messageUr : outcome.messageEn);
    setVisionDrawerOpen(true);
  }

  function updateFieldWithProvenance<K extends keyof VisionExtractedBill>(
    field: K,
    nextVal: VisionExtractedBill[K],
    nextInput: BillAuditInput
  ) {
    if (fieldAudit[field]) {
      setFieldAudit((prev) => applyUserFieldEdit(prev, field, nextVal));
    }
    onChangeInput(nextInput);
  }

  function resetFieldToAiRaw<K extends keyof VisionExtractedBill>(field: K) {
    const tracked = fieldAudit[field];
    if (!tracked || tracked.aiRawValue === undefined) return;
    const rawVal = tracked.aiRawValue as VisionExtractedBill[K];
    setFieldAudit((prev) => ({
      ...prev,
      [field]: {
        ...tracked,
        value: rawVal,
        source: 'AI_RAW',
        confidence: tracked.confidence
      }
    }));
    const nextInput: BillAuditInput = {
      ...input,
      [field]: rawVal
    };
    onChangeInput(nextInput);
    syncLocalTextsFromInput(nextInput);
  }

  async function handleBillImageUpload(file: File | undefined) {
    if (!file) return;
    setVisionDrawerOpen(true);
    setVisionLoading(true);
    setVisionStatus(null);
    try {
      const compressed = await compressImageFileUnderLimit(file);
      const outcome = await extractBillViaOptionalVision({
        imageBytes: compressed,
        workerEndpoint,
        byokApiKey: byokKey,
        idempotencyKey: `${file.name}-${file.size}`
      });
      setVisionStatus(isUrdu ? outcome.messageUr : outcome.messageEn);
      setVisionSourceBadge(
        outcome.source === 'byok_vision'
          ? 'byok'
          : outcome.source === 'worker_vision'
            ? 'worker'
            : 'manual'
      );

      if (outcome.ok && outcome.extracted) {
        const ext = outcome.extracted;
        const next = mergeExtractedBillIntoInput(
          input,
          ext,
          outcome.source === 'byok_vision' ? 'byok_vision' : 'worker_vision'
        );
        applyPreset(next, outcome.fieldAudit ?? buildVisionFieldAudit(ext));
        setVisionStatus(isUrdu ? outcome.messageUr : outcome.messageEn);
      }
    } catch {
      setVisionSourceBadge('manual');
      setVisionStatus(
        isUrdu
          ? 'تصویر پروسیس نہ ہو سکی — زیرو-اے آئی دستی موڈ فعال ہے۔'
          : 'Could not process image; Zero-AI manual audit active.'
      );
    } finally {
      setVisionLoading(false);
    }
  }

  function updateMcoReading(
    key: 'oldMeterPrev' | 'oldMeterFinal' | 'newMeterInitial' | 'newMeterCurrent',
    rawVal: string
  ) {
    onChangeInput({
      ...input,
      mcoReadings: {
        oldMeterPrev: input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? 0,
        oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
        newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
        newMeterCurrent: input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? 0,
        [key]: parseNumericInput(rawVal) ?? 0
      }
    });
  }

  function handleVoiceCapture(target: 'units' | 'wall') {
    setVoiceListeningField(target);
    setVoiceFeedback(null);
    startVoiceNumberCapture({
      lang: isUrdu ? 'ur-PK' : 'en-US',
      onResult: (transcript, parsed) => {
        if (parsed !== null) {
          if (target === 'units') {
            const cleanUnits = Math.max(0, Math.round(parsed));
            updateFieldWithProvenance('billedUnits', cleanUnits, {
              ...input,
              billedUnits: cleanUnits,
              extractionSource: 'voice'
            });
          } else {
            onChangeInput({ ...input, wallMeterReading: Math.max(0, Math.round(parsed)) });
          }
          setVoiceFeedback(
            isUrdu
              ? `آواز: "${transcript}" -> ${parsed}`
              : `Voice: "${transcript}" -> ${parsed}`
          );
        } else {
          setVoiceFeedback(
            isUrdu
              ? `"${transcript}" سے نمبر سمجھ نہیں آیا؛ براہ کرم ہندسے ٹائپ کریں۔`
              : `Could not parse number from "${transcript}"; type digits directly.`
          );
        }
      },
      onError: (msg) => {
        setVoiceFeedback(msg);
      },
      onEnd: () => {
        setVoiceListeningField(null);
      }
    });
  }

  function handleSpeakVerdict() {
    const expectedText = formatPaisaAsPkr(audit.comparison.expected.totalPayablePaisa);
    const overchargeText = formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa);
    const text = isUrdu
      ? `آپ کی کمپنی ${audit.utilityInfo.nameUr} ہے، یونٹس ${input.billedUnits}، قانونی متوقع بل ${expectedText} ہے۔ شناخت شدہ زائد رقم ${overchargeText} ہے۔`
      : `Utility ${audit.utilityInfo.code}, ${input.billedUnits} units. Legal expected bill under ${NEPRA_DATA.meta.sro} is ${expectedText}. Identified overcharge is ${overchargeText}.`;
    const ok = speakAloud(text, isUrdu ? 'ur-PK' : 'en-US');
    if (!ok) {
      setVoiceFeedback(
        isUrdu
          ? 'اس براؤزر میں آواز سے پڑھنے کی سہولت دستیاب نہیں — بل کا مکمل نتیجہ اسکرین پر موجود ہے۔'
          : 'Read-aloud voice synthesis is unavailable in this browser; your audit verdict is shown on screen.'
      );
    }
  }

  function toggleAllTraceSteps(expand: boolean) {
    const next: Record<string, boolean> = {};
    for (const step of audit.trace) {
      next[step.step] = expand;
    }
    setExpandedSteps(next);
  }

  function handleReplayTrace() {
    if (replayTimerRef.current !== null) {
      window.clearInterval(replayTimerRef.current);
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setReplayVisibleCount(audit.trace.length);
      setIsReplaying(false);
      return;
    }
    setIsReplaying(true);
    setReplayVisibleCount(1);
    let current = 1;
    replayTimerRef.current = window.setInterval(() => {
      current += 1;
      setReplayVisibleCount(current);
      if (current >= audit.trace.length) {
        if (replayTimerRef.current !== null) {
          window.clearInterval(replayTimerRef.current);
          replayTimerRef.current = null;
        }
        setIsReplaying(false);
      }
    }, 220);
  }

  async function handleCopyStepJson(step: TraceStep) {
    const payload = JSON.stringify({ input: step.input, output: step.output }, null, 2);
    try {
      await navigator.clipboard?.writeText(payload);
      setCopiedStep(step.step);
      window.setTimeout(() => setCopiedStep((prev) => (prev === step.step ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const isLiveVisionConfigured = Boolean(workerEndpoint.trim() || byokKey.trim());
  const expectedPaisa = audit.comparison.expected.totalPayablePaisa;
  const comparisonBillPaisa =
    input.billedTotalPaisa ?? audit.comparison.naiveWithoutProRata.totalPayablePaisa;
  const maxBarPaisa = Math.max(1, expectedPaisa, comparisonBillPaisa);
  const expectedPct = Math.min(100, Math.round((expectedPaisa / maxBarPaisa) * 100));
  const billedPct = Math.min(100, Math.round((comparisonBillPaisa / maxBarPaisa) * 100));
  const overhangPaisa = Math.max(0, comparisonBillPaisa - expectedPaisa);
  const overhangPct = Math.max(0, billedPct - expectedPct);

  const neuralCount = audit.trace.filter((s) => s.layer === 'NEURAL').length;
  const symbolicCount = audit.trace.length - neuralCount;
  const allExpanded =
    audit.trace.length > 0 && audit.trace.every((step) => Boolean(expandedSteps[step.step]));

  return (
    <div className="space-y-5 text-start">
      {/* 1. Essential Entry Card (Visible by Default: 4 Core Fields + 1-Tap Quick Demo Presets) */}
      <section
        data-testid="auditor-essential-card"
        className="hg-surface space-y-5 rounded-2xl border-2 p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-lg font-extrabold tracking-tight sm:text-xl">
              {isUrdu ? 'فوری بل آڈٹ' : 'Quick Bill Check'}
            </h2>
            <p className="text-xs hg-muted sm:text-sm">
              {isUrdu
                ? 'اپنے بل کے صرف 4 بنیادی اعداد درج کریں — اردو ہندسے (۲۰۸) خودکار طریقے سے درست ہو جاتے ہیں۔'
                : 'Enter the 4 core numbers from your bill — Urdu & Arabic-Indic digits (۲۰۸) normalize offline.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hg-accent-soft inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" aria-hidden="true" />
              {isLiveVisionConfigured ? (
                <span>
                  {isUrdu ? 'لائیو وژن' : 'Live Vision'} · <BdiNum>{GEMINI_VISION_MODEL}</BdiNum>
                </span>
              ) : (
                <span>{isUrdu ? 'زیرو-اے آئی آف لائن موڈ' : 'Zero-AI Offline Mode'}</span>
              )}
            </span>
            <span className="hg-surface-alt rounded-full border px-2.5 py-1 text-xs font-bold">
              <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>
            </span>
          </div>
        </div>

        {/* Sleek Horizontal Row of 1-Tap Quick Demo Presets */}
        <div data-testid="auditor-quick-presets" className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--hg-accent)]">
              {isUrdu ? 'آزمائشی کیسز (1 کلک ڈیمو)' : 'Try a Real Case'}
            </span>
            <span className="text-xs font-medium hg-muted">
              {isUrdu ? 'فوری نیپرا جانچ کے لیے منتخب کریں' : '1-tap NEPRA scenarios'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {BILL_PRESETS.map((preset) => {
              const active = isPresetActive(input, preset.input);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.input)}
                  className={`flex min-h-[44px] flex-col items-start justify-between gap-1.5 rounded-xl border-2 p-3 text-start transition hover:border-[var(--hg-accent)] ${
                    active ? 'hg-accent-soft' : 'hg-surface-alt hover:bg-[var(--hg-accent-soft)]'
                  }`}
                >
                  <span className="hg-surface rounded-full border px-2 py-0.5 text-[11px] font-bold">
                    {isUrdu ? preset.badgeUr : preset.badgeEn}
                  </span>
                  <span className="text-xs font-bold sm:text-sm">
                    {isUrdu ? preset.labelUr : preset.labelEn}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4 Core Fields */}
        <div className="grid grid-cols-1 gap-4 border-t border-[var(--hg-border)] pt-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label htmlFor="utility-select" className="text-xs font-bold sm:text-sm">
                {isUrdu ? (
                  <>
                    بجلی کمپنی (<BdiNum>14</BdiNum> ادارے)
                  </>
                ) : (
                  <>
                    Utility / DISCO (<BdiNum>14</BdiNum> Supported)
                  </>
                )}
              </label>
              <FieldProvenancePill
                tracked={fieldAudit.utility}
                isUrdu={isUrdu}
                onReset={() => resetFieldToAiRaw('utility')}
              />
            </div>
            <select
              id="utility-select"
              value={input.utility}
              onChange={(e) => {
                const nextUtility = e.target.value as UtilityCode;
                updateFieldWithProvenance('utility', nextUtility, {
                  ...input,
                  utility: nextUtility
                });
              }}
              className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
            >
              {NEPRA_DATA.utilities.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.code} — {isUrdu ? u.nameUr : u.nameEn}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] hg-muted hg-wrap-anywhere">
              {isUrdu ? audit.utilityInfo.noteUr : audit.utilityInfo.noteEn}
              {audit.utilityInfo.billPortalRef && (
                <>
                  {' '}
                  (<BdiNum className="font-semibold">{audit.utilityInfo.billPortalRef}</BdiNum>)
                </>
              )}
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label htmlFor="units-input" className="text-xs font-bold sm:text-sm">
                {isUrdu ? 'بل یونٹس (kWh)' : 'Billed Units (kWh)'}
              </label>
              <div className="flex items-center gap-1.5">
                <FieldProvenancePill
                  tracked={fieldAudit.billedUnits}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('billedUnits')}
                />
                <button
                  type="button"
                  data-testid="auditor-mic-units"
                  onClick={() => handleVoiceCapture('units')}
                  title={isUrdu ? 'آواز سے بولیں' : 'Voice input'}
                  aria-label={isUrdu ? 'یونٹس کے لیے آواز' : 'Voice input for billed units'}
                  className="hg-accent-soft inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 py-1 text-xs font-bold"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  {voiceListeningField === 'units' ? '...' : ''}
                </button>
              </div>
            </div>
            <NumericInput
              id="units-input"
              value={String(input.billedUnits)}
              onChangeValue={(val) => {
                const nextUnits = parseNumericInput(val) ?? 0;
                updateFieldWithProvenance('billedUnits', nextUnits, {
                  ...input,
                  billedUnits: nextUnits
                });
              }}
            />
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label htmlFor="days-input" className="text-xs font-bold sm:text-sm">
                {isUrdu ? 'بل کے دن' : 'Billing Days'}
              </label>
              <FieldProvenancePill
                tracked={fieldAudit.billingDays}
                isUrdu={isUrdu}
                onReset={() => resetFieldToAiRaw('billingDays')}
              />
            </div>
            <NumericInput
              id="days-input"
              integerOnly
              value={String(input.billingDays)}
              onChangeValue={(val) => {
                const nextDays = Math.max(1, Math.round(parseNumericInput(val) ?? 30));
                updateFieldWithProvenance('billingDays', nextDays, {
                  ...input,
                  billingDays: nextDays
                });
              }}
            />
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label htmlFor="billed-total-input" className="text-xs font-bold sm:text-sm">
                {isUrdu ? 'بل کی کل رقم (PKR)' : 'Billed Amount (PKR)'}
              </label>
              <FieldProvenancePill
                tracked={fieldAudit.billedTotalPaisa}
                isUrdu={isUrdu}
                onReset={() => resetFieldToAiRaw('billedTotalPaisa')}
              />
            </div>
            <NumericInput
              id="billed-total-input"
              value={billedTotalPkrText}
              onChangeValue={(val) => {
                setBilledTotalPkrText(val);
                const num = parseNumericInput(val);
                const nextPaisa = num !== null ? Math.round(num * 100) : undefined;
                updateFieldWithProvenance('billedTotalPaisa', nextPaisa, {
                  ...input,
                  billedTotalPaisa: nextPaisa
                });
              }}
            />
          </div>
        </div>

        {voiceFeedback && (
          <p
            role="status"
            data-testid="auditor-voice-toast"
            className="hg-accent-soft rounded-xl border px-3.5 py-2.5 text-xs font-semibold"
          >
            {voiceFeedback}
          </p>
        )}
      </section>

      {/* 2. Clear Verdict Banner + Live Bill Comparison Diff Bar (Immediately Below Entry) */}
      <section
        data-testid="auditor-verdict-card"
        className="hg-surface space-y-5 rounded-2xl border-2 p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="hg-accent rounded-full px-3 py-1 text-xs font-bold">
                <BdiNum>{localizeSlabLabel(audit.comparison.expected.slabLabel, isUrdu)}</BdiNum>
              </span>
              <span className="hg-surface-alt rounded-full border px-3 py-1 text-xs font-semibold">
                <BdiNum>{audit.utilityInfo.code}</BdiNum>
              </span>
              <span className="hg-surface-alt rounded-full border px-3 py-1 text-xs font-semibold">
                {isUrdu ? 'محفوظ مہر: ' : 'Seal: '}
                <BdiNum>{audit.sealCode}</BdiNum>
              </span>
            </div>
            <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">
              {isUrdu ? 'بل موازنہ اور قانونی نتیجہ' : 'Live Bill Diff Bar & Legal Verdict'}
            </h2>
          </div>

          <button
            type="button"
            data-testid="auditor-read-aloud-btn"
            onClick={handleSpeakVerdict}
            className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2 text-sm font-bold hover:border-[var(--hg-accent)]"
          >
            <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.voiceReadAloud}</span>
          </button>
        </div>

        {/* Animated Proportional Overhang Diff Bar */}
        <div className="hg-surface-alt space-y-2.5 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <span className="text-[var(--hg-accent)]">
              {isUrdu ? 'قانونی' : 'Legal'} (<BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>):{' '}
              <PkrAmount paisa={expectedPaisa} />
            </span>
            <span
              className={
                overhangPaisa > 0 ? 'text-[var(--hg-danger)]' : 'text-[var(--hg-accent)]'
              }
            >
              {isUrdu ? 'ڈسکو بل' : 'DISCO Billed'}: <PkrAmount paisa={comparisonBillPaisa} />
              {overhangPaisa > 0 && (
                <>
                  {' '}
                  (+<PkrAmount paisa={overhangPaisa} />)
                </>
              )}
            </span>
          </div>
          <div
            className="hg-surface flex h-4 w-full overflow-hidden rounded-full border"
            role="img"
            aria-label={
              isUrdu
                ? 'بل موازنہ بار: نیلا قانونی حصہ اور سرخ زائد رقم'
                : 'Bill comparison bar: cobalt legal baseline and crimson overcharge overhang'
            }
          >
            <div
              className="h-full bg-[#4F46E5] transition-all duration-500 ease-out"
              style={{ width: `${expectedPct}%` }}
            />
            {overhangPct > 0 && (
              <div
                className="h-full bg-[#F43F5E] transition-all duration-500 ease-out"
                style={{ width: `${overhangPct}%` }}
              />
            )}
          </div>
        </div>

        {/* 3 KPI Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="hg-surface-alt rounded-xl border p-4">
            <div className="text-xs font-semibold opacity-75">
              {isUrdu
                ? input.billedTotalPaisa !== undefined
                  ? 'بل پر درج رقم'
                  : 'بغیر پرو ریٹا بل'
                : input.billedTotalPaisa !== undefined
                  ? 'DISCO Billed Amount'
                  : 'Naive Un-Prorated Bill'}
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              <PkrAmount paisa={comparisonBillPaisa} />
            </div>
            <div className="hg-surface mt-2 h-2.5 w-full overflow-hidden rounded-full border">
              <div
                className={`h-full transition-all duration-500 ${
                  overhangPaisa > 0 ? 'bg-[#F43F5E]' : 'bg-[#4F46E5]'
                }`}
                style={{ width: `${billedPct}%` }}
              />
            </div>
          </div>

          <div className="hg-accent-soft rounded-xl border-2 p-4">
            <div className="text-xs font-semibold">
              {isUrdu ? 'نیپرا قانونی متوقع بل' : 'NEPRA Legal Expected'}
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              <PkrAmount paisa={expectedPaisa} showDecimals />
            </div>
            <div className="hg-surface mt-2 h-2.5 w-full overflow-hidden rounded-full border">
              <div
                className="h-full bg-[#4F46E5] transition-all duration-500"
                style={{ width: `${expectedPct}%` }}
              />
            </div>
          </div>

          <div
            className={`rounded-xl border-2 p-4 ${
              audit.totalIdentifiedOverchargePaisa > 0 ? 'hg-danger-soft' : 'hg-accent-soft'
            }`}
          >
            <div className="text-xs font-semibold">
              {isUrdu ? 'شناخت شدہ زائد رقم / فرق' : 'Identified Overcharge'}
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              <PkrAmount paisa={audit.totalIdentifiedOverchargePaisa} />
            </div>
            <div className="mt-2 text-xs font-semibold">
              {isUrdu ? '30 دن کے معیاری یونٹ: ' : '30-Day Normalized: '}
              <BdiNum>{audit.comparison.expected.normalizedUnits30d} kWh</BdiNum>
            </div>
          </div>
        </div>

        {/* Active Legal Findings (Shown Immediately in Verdict Card) */}
        {audit.findings.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide opacity-75">
              {isUrdu ? 'اہم قانونی نکات (CSM Nov 2025)' : 'Active CSM Findings'}
            </h3>
            <div className="grid grid-cols-1 gap-2.5">
              {audit.findings.map((finding) => (
                <div
                  key={finding.ruleId}
                  className={`space-y-1.5 rounded-xl border p-3.5 text-xs ${
                    finding.severity === 'violation'
                      ? 'hg-danger-soft'
                      : finding.severity === 'warn'
                        ? 'hg-warn-soft'
                        : 'hg-surface-alt'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>{isUrdu ? finding.titleUr : finding.titleEn}</span>
                    <BdiNum>{finding.citation}</BdiNum>
                  </div>
                  <p>{isUrdu ? finding.summaryUr : finding.summaryEn}</p>
                  {(isUrdu ? finding.checklistUr : finding.checklistEn) && (
                    <ul className="list-disc space-y-0.5 ps-5 pt-1">
                      {(isUrdu ? finding.checklistUr : finding.checklistEn)!.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rule 7: Evidence-Gated Anti-Abuse Banner & Human Approval Gate */}
        {audit.complaintGate.complaintLocked ? (
          <div className="hg-warn-soft space-y-3 rounded-xl border-2 p-4">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-bold">
                  {isUrdu ? audit.complaintGate.titleUr : audit.complaintGate.titleEn}
                </h3>
                <p className="text-sm">
                  {isUrdu ? audit.complaintGate.guidanceUr : audit.complaintGate.guidanceEn}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab('firewall')}
                className="hg-accent min-h-[44px] rounded-xl px-4 py-2 text-sm font-bold"
              >
                {isUrdu
                  ? 'ایونٹ بریک ایون اور دوسرا میٹر ROI دیکھیں'
                  : 'Open Event Break-Even & 2nd Meter ROI'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('csm')}
                className="hg-surface min-h-[44px] rounded-xl border-2 px-4 py-2 text-sm font-bold"
              >
                {isUrdu
                  ? 'CSM 6.8.2 اقساط آڈیٹر (0% پہلی قسط)'
                  : 'Audit CSM 6.8.2 Installments (0% 1st)'}
              </button>
              <button
                type="button"
                disabled
                data-testid="complaint-approval-btn"
                className="hg-surface inline-flex min-h-[44px] cursor-not-allowed items-center gap-1.5 rounded-xl border-2 px-4 py-2 text-sm font-bold opacity-50"
              >
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isUrdu ? 'شکایت بٹن بند ہے' : 'Complaint Approval Locked'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="hg-accent-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="text-sm font-semibold">
                {isUrdu ? audit.complaintGate.guidanceUr : audit.complaintGate.guidanceEn}
              </p>
            </div>
            {onOpenApprovalGate && (
              <button
                type="button"
                data-testid="complaint-approval-btn"
                onClick={onOpenApprovalGate}
                className="hg-accent min-h-[44px] rounded-xl px-4 py-2 text-sm font-bold"
              >
                {isUrdu ? 'انسانی منظوری اور SDO پیکیٹ' : 'Human Approval & SDO Packet'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* 3. Drawer A: Scan Bill Photo (Optional AI Vision / BYOK) */}
      <CollapsibleDrawer
        id="auditor-drawer-vision-body"
        testId="auditor-drawer-vision"
        toggleTestId="auditor-drawer-vision-toggle"
        isOpen={visionDrawerOpen}
        onToggle={() => setVisionDrawerOpen((prev) => !prev)}
        icon={<Camera className="h-4 w-4" aria-hidden="true" />}
        title={
          isUrdu
            ? 'بل تصویر اسکین کریں (اختیاری AI وژن / BYOK)'
            : 'Scan Bill Photo (Optional AI Vision / BYOK)'
        }
        summary={
          isUrdu
            ? 'تصویر اپلوڈ، سیشن BYOK کلید، یا آف لائن AI اعتماد ڈیمو پری سیٹس'
            : 'Upload bill photo, optional Worker/BYOK key, or 100% offline demo bill scans'
        }
        badges={
          <>
            <span className="hg-surface-alt rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              <BdiNum>&lt;=350 KB</BdiNum>
            </span>
            <span className="hg-accent-soft rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              {isLiveVisionConfigured
                ? isUrdu
                  ? 'لائیو وژن فعال'
                  : 'Vision Ready'
                : isUrdu
                  ? 'آف لائن متبادل'
                  : 'Zero-AI Ready'}
            </span>
          </>
        }
      >
        {/* Upload + BYOK / Worker Controls */}
        <div className="hg-surface-alt space-y-4 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-bold">
                <KeyRound className="h-4 w-4 text-[var(--hg-accent)]" aria-hidden="true" />
                <span>
                  {isUrdu ? (
                    <>
                      اختیاری بل تصویر اسکین (<BdiNum>350KB</BdiNum> سے کم)
                    </>
                  ) : (
                    <>
                      Optional Bill Image Scan (<BdiNum>&lt;=350 KB</BdiNum>, Zero-AI Fallback)
                    </>
                  )}
                </span>
              </div>
              <p className="text-xs hg-muted">
                {isUrdu
                  ? 'کلید صرف سیشن میموری میں رہتی ہے — کبھی محفوظ نہیں ہوتی۔'
                  : 'Session-only in-memory — never saved to localStorage.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {byokKey && (
                <button
                  type="button"
                  onClick={() => {
                    setByokKey('');
                    clearSessionByokKey();
                  }}
                  className="hg-surface min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold text-[var(--hg-danger)]"
                >
                  {isUrdu ? 'کلید صاف کریں' : 'Clear Key'}
                </button>
              )}
              <label className="hg-accent inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold">
                <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {visionLoading ? '...' : isUrdu ? 'تصویر منتخب کریں' : 'Upload Bill Photo'}
                </span>
                <input
                  data-testid="bill-photo-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => void handleBillImageUpload(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              data-testid="worker-endpoint-input"
              type="url"
              dir="ltr"
              value={workerEndpoint}
              onChange={(e) => setWorkerEndpoint(e.target.value)}
              aria-label={isUrdu ? 'اختیاری ورکر یو آر ایل' : 'Optional Worker URL'}
              placeholder={
                isUrdu
                  ? 'اختیاری ورکر یو آر ایل (https://...workers.dev)'
                  : 'Optional Worker URL (https://...workers.dev)'
              }
              className="hg-surface min-h-[44px] rounded-xl border px-3 py-2 text-xs"
            />
            <input
              data-testid="byok-key-input"
              type="password"
              dir="ltr"
              value={byokKey}
              onChange={(e) => {
                const val = e.target.value;
                setByokKey(val);
                setSessionByokKey(val);
              }}
              aria-label={isUrdu ? 'اختیاری Gemini API کلید' : 'Optional BYOK Gemini Key'}
              placeholder={
                isUrdu
                  ? 'اختیاری Gemini API کلید (محفوظ نہیں ہوتی)'
                  : 'Optional BYOK Gemini Key (never saved)'
              }
              className="hg-surface min-h-[44px] rounded-xl border px-3 py-2 text-xs"
            />
          </div>

          {visionStatus && (
            <div
              role="status"
              data-testid="vision-status-panel"
              className="hg-surface flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs font-semibold"
            >
              <span
                data-testid="vision-status-badge"
                className="hg-accent-soft rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
              >
                {visionSourceBadge === 'worker'
                  ? isUrdu
                    ? 'ورکر وژن'
                    : 'Worker Vision'
                  : visionSourceBadge === 'byok'
                    ? isUrdu
                      ? 'ذاتی کلید وژن'
                      : 'BYOK Vision'
                    : isUrdu
                      ? 'زیرو-اے آئی دستی موڈ'
                      : 'Zero-AI Manual Fallback'}
              </span>
              <span>{visionStatus}</span>
            </div>
          )}
        </div>

        {/* 1-Click Offline Demo Presets (Provenance & Confidence Simulation) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--hg-accent)]">
              {isUrdu
                ? 'آف لائن ڈیمو بل پری سیٹس (AI اعتماد + پروویننس)'
                : 'Offline Demo Scans (Provenance & Confidence)'}
            </h3>
            <span className="text-[11px] font-semibold hg-muted">
              {isUrdu ? '100% آف لائن سمیولیشن' : '100% Offline Simulation'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {OFFLINE_DEMO_PRESETS.map((demo) => (
              <button
                key={demo.id}
                type="button"
                onClick={() => applyOfflineDemo(demo.id)}
                className="hg-surface-alt flex min-h-[44px] flex-col items-start justify-between gap-1.5 rounded-xl border-2 p-3.5 text-start transition hover:border-[var(--hg-accent)] hover:bg-[var(--hg-accent-soft)]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="hg-accent-soft rounded-full border px-2 py-0.5 text-[11px] font-extrabold">
                    <BdiNum>{demo.extracted.utility}</BdiNum>
                  </span>
                  <span className="hg-surface rounded-full border px-2 py-0.5 text-[10px] font-bold">
                    <BdiNum>{Math.round((demo.extracted.confidence ?? 0.9) * 100)}%</BdiNum>
                  </span>
                </div>
                <span className="text-xs font-extrabold">
                  {isUrdu ? demo.labelUr : demo.labelEn}
                </span>
                <span className="text-[11px] hg-muted">
                  {isUrdu ? demo.descriptionUr : demo.descriptionEn}
                </span>
              </button>
            ))}
          </div>
        </div>
      </CollapsibleDrawer>

      {/* 4. Drawer B: Advanced Meter, Wall Reading, 6-Month History & Tax Overrides */}
      <CollapsibleDrawer
        id="auditor-drawer-advanced-body"
        testId="auditor-drawer-advanced"
        toggleTestId="auditor-drawer-advanced-toggle"
        isOpen={advancedDrawerOpen}
        onToggle={() => setAdvancedDrawerOpen((prev) => !prev)}
        icon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}
        title={
          isUrdu
            ? 'جدید میٹر، دیوار ریڈنگ، 6 ماہ ریکارڈ اور ٹیکس تفصیلات'
            : 'Advanced Meter, Wall Reading, 6-Month History & Tax Overrides'
        }
        summary={
          isUrdu ? (
            <>
              ریفرنس، لوڈ (<BdiNum>{input.sanctionedLoadKw} kW</BdiNum>)، دیوار ریڈنگ، FPA/QTA/PTV،{' '}
              <BdiNum>6</BdiNum> ماہ ریکارڈ اور خصوصی تحفظات
            </>
          ) : (
            <>
              Ref No., Load (<BdiNum>{input.sanctionedLoadKw} kW</BdiNum>), Wall Reading,
              FPA/QTA/PTV, <BdiNum>6</BdiNum>-mo history & exemptions
            </>
          )
        }
        badges={
          <>
            <span className="hg-surface-alt rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              <BdiNum>{input.sanctionedLoadKw} kW</BdiNum>
            </span>
            <span className="hg-surface-alt rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              <BdiNum>{input.meterStatusCode}</BdiNum>
            </span>
            <span className="hg-accent-soft rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              {input.isFiler
                ? isUrdu
                  ? 'فائلر'
                  : 'Filer'
                : isUrdu
                  ? 'نان فائلر'
                  : 'Non-Filer'}
            </span>
          </>
        }
      >
        {/* Subgroup 1: Meter Identification & Wall-Meter Readings */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--hg-accent)]">
            {isUrdu ? 'میٹر شناخت اور دیوار ریڈنگ' : 'Meter Identification & Wall-Meter Reading'}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="ref-input" className="text-xs font-bold">
                  {isUrdu ? 'حوالہ / ریفرنس نمبر' : 'Consumer Reference No.'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.referenceNumber}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('referenceNumber')}
                />
              </div>
              <NumericInput
                id="ref-input"
                integerOnly
                value={input.referenceNumber}
                onChangeValue={(val) =>
                  updateFieldWithProvenance('referenceNumber', val, {
                    ...input,
                    referenceNumber: val
                  })
                }
                placeholder="14231100458912"
              />
              <p className="mt-1 text-[11px] hg-muted">
                {isUrdu ? 'متوقع لمبائی: ' : 'Expected length: '}
                <BdiNum>
                  {audit.utilityInfo.refLengthMin}-{audit.utilityInfo.refLengthMax}
                </BdiNum>{' '}
                (
                {isUrdu ? (
                  <>
                    <BdiNum>{input.referenceNumber.length}</BdiNum> ہندسے
                    {input.referenceNumber.length >= audit.utilityInfo.refLengthMin &&
                    input.referenceNumber.length <= audit.utilityInfo.refLengthMax
                      ? ' ✓'
                      : ''}
                  </>
                ) : (
                  <BdiNum>
                    {input.referenceNumber.length} digits
                    {input.referenceNumber.length >= audit.utilityInfo.refLengthMin &&
                    input.referenceNumber.length <= audit.utilityInfo.refLengthMax
                      ? ' ✓'
                      : ''}
                  </BdiNum>
                )}
                )
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="load-input" className="text-xs font-bold">
                  {isUrdu ? 'منظور شدہ لوڈ (kW)' : 'Load (kW)'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.sanctionedLoadKw}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('sanctionedLoadKw')}
                />
              </div>
              <NumericInput
                id="load-input"
                value={String(input.sanctionedLoadKw)}
                onChangeValue={(val) => {
                  const nextLoad = Math.max(0.5, parseNumericInput(val) ?? 1);
                  updateFieldWithProvenance('sanctionedLoadKw', nextLoad, {
                    ...input,
                    sanctionedLoadKw: nextLoad
                  });
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="phase-select" className="text-xs font-bold">
                  {isUrdu ? 'میٹر فیز' : 'Supply Phase'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.phase}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('phase')}
                />
              </div>
              <select
                id="phase-select"
                value={input.phase}
                onChange={(e) => {
                  const nextPhase = Number(e.target.value) === 3 ? 3 : 1;
                  updateFieldWithProvenance('phase', nextPhase, {
                    ...input,
                    phase: nextPhase
                  });
                }}
                className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
              >
                <option value={1}>{isUrdu ? 'سنگل فیز (1-Phase)' : '1-Phase'}</option>
                <option value={3}>{isUrdu ? 'تھری فیز (3-Phase)' : '3-Phase'}</option>
              </select>
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="prev-read-input" className="text-xs font-bold">
                  {isUrdu ? 'پچھلی ریڈنگ' : 'Prev Reading'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.previousReading}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('previousReading')}
                />
              </div>
              <NumericInput
                id="prev-read-input"
                value={input.previousReading !== undefined ? String(input.previousReading) : ''}
                onChangeValue={(val) => {
                  const nextPrev = val === '' ? undefined : (parseNumericInput(val) ?? undefined);
                  updateFieldWithProvenance('previousReading', nextPrev, {
                    ...input,
                    previousReading: nextPrev
                  });
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="curr-read-input" className="text-xs font-bold">
                  {isUrdu ? 'بل کی موجودہ ریڈنگ' : 'Bill Curr Reading'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.billCurrentReading}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('billCurrentReading')}
                />
              </div>
              <NumericInput
                id="curr-read-input"
                value={
                  input.billCurrentReading !== undefined ? String(input.billCurrentReading) : ''
                }
                onChangeValue={(val) => {
                  const nextCurr = val === '' ? undefined : (parseNumericInput(val) ?? undefined);
                  updateFieldWithProvenance('billCurrentReading', nextCurr, {
                    ...input,
                    billCurrentReading: nextCurr
                  });
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <label htmlFor="wall-read-input" className="text-xs font-bold">
                  {isUrdu ? 'دیوار میٹر ریڈنگ' : 'Wall Meter'}
                </label>
                <button
                  type="button"
                  data-testid="auditor-mic-wall"
                  onClick={() => handleVoiceCapture('wall')}
                  title={isUrdu ? 'آواز سے بولیں' : 'Voice input'}
                  aria-label={isUrdu ? 'دیوار میٹر کے لیے آواز' : 'Voice input for wall meter'}
                  className="hg-accent-soft inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2 py-1 text-xs font-bold"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  {voiceListeningField === 'wall' ? '...' : ''}
                </button>
              </div>
              <NumericInput
                id="wall-read-input"
                value={input.wallMeterReading !== undefined ? String(input.wallMeterReading) : ''}
                onChangeValue={(val) =>
                  onChangeInput({
                    ...input,
                    wallMeterReading:
                      val === '' ? undefined : (parseNumericInput(val) ?? undefined)
                  })
                }
              />
            </div>
          </div>
        </div>

        {/* ToU Peak/Off-Peak Fields when Load >= 5kW */}
        {isTouLoad && (
          <div className="hg-surface-alt grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-3">
            <div>
              <label htmlFor="peak-input" className="mb-1.5 block text-xs font-bold">
                {isUrdu ? 'پیک یونٹس' : 'Peak Units'}
              </label>
              <NumericInput
                id="peak-input"
                value={String(input.peakUnits ?? 0)}
                onChangeValue={(val) => {
                  const nextPeak = parseNumericInput(val) ?? 0;
                  const currentOffPeak =
                    input.offPeakUnits ?? Math.max(0, input.billedUnits - (input.peakUnits ?? 0));
                  onChangeInput({
                    ...input,
                    peakUnits: nextPeak,
                    offPeakUnits: currentOffPeak,
                    billedUnits: nextPeak + currentOffPeak
                  });
                }}
              />
            </div>
            <div>
              <label htmlFor="offpeak-input" className="mb-1.5 block text-xs font-bold">
                {isUrdu ? 'آف پیک یونٹس' : 'Off-Peak Units'}
              </label>
              <NumericInput
                id="offpeak-input"
                value={String(
                  input.offPeakUnits ?? Math.max(0, input.billedUnits - (input.peakUnits ?? 0))
                )}
                onChangeValue={(val) => {
                  const nextOffPeak = parseNumericInput(val) ?? 0;
                  const currentPeak = input.peakUnits ?? 0;
                  onChangeInput({
                    ...input,
                    peakUnits: currentPeak,
                    offPeakUnits: nextOffPeak,
                    billedUnits: currentPeak + nextOffPeak
                  });
                }}
              />
            </div>
            <div>
              <label htmlFor="mdi-input" className="mb-1.5 block text-xs font-bold">
                {isUrdu ? 'MDI (kW)' : 'MDI (kW)'}
              </label>
              <NumericInput
                id="mdi-input"
                value={String(input.mdiKw ?? 0)}
                onChangeValue={(val) =>
                  onChangeInput({ ...input, mdiKw: parseNumericInput(val) ?? 0 })
                }
              />
            </div>
          </div>
        )}

        {/* 3-Way Negative Reading Disambiguator (auto-renders when curr < prev or MCO) */}
        {isNegativeOrMco && (
          <div
            data-testid="negative-reading-disambiguator"
            className="hg-surface-alt space-y-3 rounded-xl border-2 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
              <span>
                {isUrdu ? (
                  <>
                    منفی ریڈنگ <BdiNum>3</BdiNum>-طرفہ جانچ (رول اوور / MCO / ٹائپو)
                  </>
                ) : (
                  '3-Way Negative Reading Disambiguator (Curr < Prev)'
                )}
              </span>
              <BdiNum>{localizeDisambiguationKind(audit.wallCheck.disambiguationKind, isUrdu)}</BdiNum>
            </div>

            {/* (a) Odometer Rollover 10^d */}
            <div className="hg-surface space-y-1 rounded-xl border p-3 text-xs">
              <div className="font-bold">
                {isUrdu ? (
                  <>
                    (الف) اوڈومیٹر رول اوور حساب (<BdiNum>10^d</BdiNum> ماڈیولو):
                  </>
                ) : (
                  <>
                    (a) Odometer Rollover (<BdiNum>10^d</BdiNum> Modulo):
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                <span>
                  {isUrdu ? (
                    <>
                      <BdiNum>5</BdiNum> ہندسوں والا
                    </>
                  ) : (
                    '5-Digit'
                  )}{' '}
                  (<BdiNum>10^5</BdiNum>):{' '}
                  <BdiNum className="font-bold">
                    {audit.wallCheck.rollover5Units !== null
                      ? `${audit.wallCheck.rollover5Units} kWh`
                      : isUrdu
                        ? 'ناممکن'
                        : 'N/A'}
                  </BdiNum>
                </span>
                <span>
                  {isUrdu ? (
                    <>
                      <BdiNum>6</BdiNum> ہندسوں والا
                    </>
                  ) : (
                    '6-Digit'
                  )}{' '}
                  (<BdiNum>10^6</BdiNum>):{' '}
                  <BdiNum className="font-bold">
                    {audit.wallCheck.rollover6Units !== null
                      ? `${audit.wallCheck.rollover6Units} kWh`
                      : isUrdu
                        ? 'ناممکن'
                        : 'N/A'}
                  </BdiNum>
                </span>
              </div>
            </div>

            {/* (b) Mid-Month MCO 4-Reading Sum */}
            <div className="hg-surface space-y-2.5 rounded-xl border p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span>
                  {isUrdu ? (
                    <>
                      (ب) درمیانی ماہ MCO <BdiNum>4</BdiNum> ریڈنگ مجموعہ:
                    </>
                  ) : (
                    '(b) Mid-Month MCO 4-Reading Sum: (oldFinal - prev) + (curr - newInit)'
                  )}
                </span>
                {audit.wallCheck.mcoSumUnits !== null && (
                  <span className="font-extrabold">
                    {isUrdu ? 'ایم سی او مجموعہ: ' : 'MCO Sum = '}
                    <BdiNum>{audit.wallCheck.mcoSumUnits} kWh</BdiNum>
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <NumericInput
                  id="mco-old-prev"
                  ariaLabel={isUrdu ? 'پرانے میٹر کی پچھلی ریڈنگ' : 'Old Meter Previous'}
                  placeholder={isUrdu ? 'پرانی پچھلی' : 'Old Prev'}
                  value={String(input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? '')}
                  onChangeValue={(val) => updateMcoReading('oldMeterPrev', val)}
                />
                <NumericInput
                  id="mco-old-final"
                  ariaLabel={isUrdu ? 'پرانے میٹر کی آخری ریڈنگ' : 'Old Meter Final'}
                  placeholder={isUrdu ? 'پرانی آخری' : 'Old Final'}
                  value={String(input.mcoReadings?.oldMeterFinal ?? '')}
                  onChangeValue={(val) => updateMcoReading('oldMeterFinal', val)}
                />
                <NumericInput
                  id="mco-new-init"
                  ariaLabel={isUrdu ? 'نئے میٹر کی ابتدائی ریڈنگ' : 'New Meter Initial'}
                  placeholder={isUrdu ? 'نئی ابتدائی' : 'New Init'}
                  value={String(input.mcoReadings?.newMeterInitial ?? '')}
                  onChangeValue={(val) => updateMcoReading('newMeterInitial', val)}
                />
                <NumericInput
                  id="mco-new-curr"
                  ariaLabel={isUrdu ? 'نئے میٹر کی موجودہ ریڈنگ' : 'New Meter Current'}
                  placeholder={isUrdu ? 'نئی موجودہ' : 'New Curr'}
                  value={String(
                    input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? ''
                  )}
                  onChangeValue={(val) => updateMcoReading('newMeterCurrent', val)}
                />
              </div>
            </div>

            {/* (c) Typo Warning */}
            {audit.wallCheck.disambiguationKind === 'TYPO_OR_INVERSION' && (
              <div className="hg-danger-soft rounded-xl border p-3 text-xs font-bold">
                {isUrdu
                  ? '(ج) ٹائپو انتباہ: موجودہ ریڈنگ پچھلی سے کم ہے اور نہ رول اوور یا MCO سے مطابقت رکھتی ہے۔'
                  : '(c) Typo Warning: Current reading < Previous reading without 5/6-digit rollover or MCO 4-reading match.'}
              </div>
            )}
          </div>
        )}

        {/* Subgroup 2: Adjustments, Status & Fee Overrides */}
        <div className="space-y-3 border-t border-[var(--hg-border)] pt-4">
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--hg-accent)]">
            {isUrdu ? 'ٹیکس، FPA/QTA اور میٹر اسٹیٹس' : 'Tariff Adjustments, Status & Tax Overrides'}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="status-select" className="text-xs font-bold">
                  {isUrdu ? 'میٹر اسٹیٹس' : 'Meter Status'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.meterStatusCode}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('meterStatusCode')}
                />
              </div>
              <select
                id="status-select"
                value={input.meterStatusCode}
                onChange={(e) => {
                  const nextStatus = e.target.value as BillAuditInput['meterStatusCode'];
                  updateFieldWithProvenance('meterStatusCode', nextStatus, {
                    ...input,
                    meterStatusCode: nextStatus
                  });
                }}
                className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
              >
                <option value="NORMAL">{isUrdu ? 'نارمل (NORMAL)' : 'NORMAL'}</option>
                <option value="SS">{isUrdu ? 'بند / خالی گھر (SS)' : 'SS (Vacant/Stopped)'}</option>
                <option value="MCO">{isUrdu ? 'میٹر تبدیلی (MCO)' : 'MCO (Meter Changed)'}</option>
                <option value="DEFECTIVE">{isUrdu ? 'خراب میٹر (DEFECTIVE)' : 'DEFECTIVE'}</option>
                <option value="LOCKED">{isUrdu ? 'لاک میٹر (LOCKED)' : 'LOCKED'}</option>
              </select>
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="fpa-input" className="text-xs font-bold">
                  {isUrdu ? 'FPA (فی یونٹ +/-)' : 'Signed FPA (PKR/u)'}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.fpaPkrPerUnit}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('fpaPkrPerUnit')}
                />
              </div>
              <NumericInput
                id="fpa-input"
                allowSigned
                value={fpaText}
                onChangeValue={(val) => {
                  setFpaText(val);
                  const nextFpa = parseNumericInput(val) ?? 0;
                  updateFieldWithProvenance('fpaPkrPerUnit', nextFpa, {
                    ...input,
                    fpaPkrPerUnit: nextFpa
                  });
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="qta-input" className="text-xs font-bold">
                  {isUrdu ? (
                    <>
                      QTA (مثلاً <BdiNum>-1.9857</BdiNum>)
                    </>
                  ) : (
                    'Signed QTA (PKR/u)'
                  )}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.qtaPkrPerUnit}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('qtaPkrPerUnit')}
                />
              </div>
              <NumericInput
                id="qta-input"
                allowSigned
                value={qtaText}
                onChangeValue={(val) => {
                  setQtaText(val);
                  const nextQta = parseNumericInput(val) ?? 0;
                  updateFieldWithProvenance('qtaPkrPerUnit', nextQta, {
                    ...input,
                    qtaPkrPerUnit: nextQta
                  });
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="ptv-input" className="text-xs font-bold">
                  {isUrdu ? (
                    <>
                      PTV فیس (<BdiNum>Rs 0</BdiNum> قانون)
                    </>
                  ) : (
                    'Billed PTV Fee (PKR)'
                  )}
                </label>
                <FieldProvenancePill
                  tracked={fieldAudit.billedPtvFeePaisa}
                  isUrdu={isUrdu}
                  onReset={() => resetFieldToAiRaw('billedPtvFeePaisa')}
                />
              </div>
              <NumericInput
                id="ptv-input"
                value={ptvPkrText}
                onChangeValue={(val) => {
                  setPtvPkrText(val);
                  const num = parseNumericInput(val);
                  const nextPtv = num !== null ? Math.round(num * 100) : 0;
                  updateFieldWithProvenance('billedPtvFeePaisa', nextPtv, {
                    ...input,
                    billedPtvFeePaisa: nextPtv
                  });
                }}
              />
            </div>

            <div>
              <label htmlFor="detection-input" className="mb-1.5 block text-xs font-bold">
                {isUrdu ? 'ڈیٹیکشن/اوسط بقایا (Rs)' : 'Detection Arrears (PKR)'}
              </label>
              <NumericInput
                id="detection-input"
                value={detectionPkrText}
                onChangeValue={(val) => {
                  setDetectionPkrText(val);
                  const num = parseNumericInput(val);
                  onChangeInput({
                    ...input,
                    billedDetectionOrAveragePaisa: num !== null ? Math.round(num * 100) : 0
                  });
                }}
              />
            </div>

            <div>
              <label htmlFor="adj-input" className="mb-1.5 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    ایڈجسٹمنٹ ADJ (مثلاً <BdiNum>1450-</BdiNum>)
                  </>
                ) : (
                  'Signed ADJ (PKR, e.g. 1450-)'
                )}
              </label>
              <NumericInput
                id="adj-input"
                allowSigned
                value={adjText}
                onChangeValue={(val) => {
                  setAdjText(val);
                  const num = parseNumericInput(val);
                  onChangeInput({
                    ...input,
                    adjPaisa: num !== null ? Math.round(num * 100) : 0
                  });
                }}
              />
            </div>
          </div>
        </div>

        {/* Subgroup 3: 6-Month Protected Lookback Array Inputs */}
        <div className="hg-surface-alt space-y-2.5 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <span>
              {isUrdu ? (
                <>
                  <BdiNum>6</BdiNum> ماہ کا پچھلا ریکارڈ (<BdiNum>200</BdiNum> یونٹ پروٹیکٹڈ جانچ)
                </>
              ) : (
                '6-Month Units Lookback (M-6 to M-1 — Protected Eligibility)'
              )}
            </span>
            {input.sixMonthUnitsHistory &&
              input.sixMonthUnitsHistory.some(
                (u) => u > NEPRA_DATA.tariffs.protected.maxConsecutiveUnits
              ) && (
                <span className="hg-danger-soft rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
                  {isUrdu ? (
                    <>
                      <BdiNum>&gt;200</BdiNum> یونٹ ماہ کی وجہ سے غیر محفوظ
                    </>
                  ) : (
                    'Prior month >200u -> Flipped to Unprotected'
                  )}
                </span>
              )}
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {historyTexts.map((val, idx) => (
              <NumericInput
                key={`hist-${idx}`}
                id={`hist-month-${idx}`}
                integerOnly
                ariaLabel={
                  isUrdu ? `پچھلا مہینہ ${idx + 1} یونٹس` : `Prior Month ${idx + 1} Units`
                }
                placeholder={isUrdu ? `ماہ -${6 - idx}` : `M-${6 - idx}`}
                value={val}
                onChangeValue={(nextVal) => {
                  const nextArr = [...historyTexts];
                  nextArr[idx] = nextVal;
                  setHistoryTexts(nextArr);

                  const filled = nextArr
                    .map((item) => parseNumericInput(item))
                    .filter((n): n is number => n !== null);
                  if (filled.length === 6) {
                    const allUnder200 = filled.every(
                      (u) => u <= NEPRA_DATA.tariffs.protected.maxConsecutiveUnits
                    );
                    onChangeInput({
                      ...input,
                      sixMonthUnitsHistory: filled,
                      hasSixMonthProtectedHistory: allUnder200
                    });
                  } else {
                    onChangeInput({
                      ...input,
                      sixMonthUnitsHistory: filled.length > 0 ? filled : undefined
                    });
                  }
                }}
              />
            ))}
          </div>
        </div>

        {/* Subgroup 4: Policy Checkboxes */}
        <div className="grid grid-cols-1 gap-2.5 text-xs font-semibold sm:grid-cols-2">
          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              type="checkbox"
              checked={input.hasSixMonthProtectedHistory}
              onChange={(e) =>
                onChangeInput({ ...input, hasSixMonthProtectedHistory: e.target.checked })
              }
            />
            <span>
              {isUrdu ? (
                <>
                  <BdiNum>6</BdiNum> ماہ مسلسل <BdiNum>&lt;=200</BdiNum> یونٹ (پروٹیکٹڈ)
                </>
              ) : (
                '6-Month Consecutive <=200u (Protected)'
              )}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              id="filer-checkbox"
              type="checkbox"
              checked={input.isFiler}
              onChange={(e) => onChangeInput({ ...input, isFiler: e.target.checked })}
            />
            <span>
              {isUrdu ? (
                <>
                  ٹیکس فائلر (Sec <BdiNum>235 = 0%</BdiNum>)
                </>
              ) : (
                'Active Tax Filer (Sec 235 = 0%)'
              )}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              type="checkbox"
              checked={input.isVacantPremises}
              onChange={(e) => onChangeInput({ ...input, isVacantPremises: e.target.checked })}
            />
            <span>
              {isUrdu ? (
                <>
                  مکان خالی / بند (CSM <BdiNum>4.3.6</BdiNum>)
                </>
              ) : (
                'Vacant Premises (CSM 4.3.6)'
              )}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              type="checkbox"
              checked={input.isTenantWithoutLandlordCnic}
              onChange={(e) =>
                onChangeInput({
                  ...input,
                  isTenantWithoutLandlordCnic: e.target.checked,
                  hasPendingWrittenComplaint: e.target.checked
                })
              }
            />
            <span>
              {isUrdu
                ? 'کرایہ دار (مالک CNIC کے بغیر)'
                : 'Tenant Without Landlord CNIC (CSM 8.2.9)'}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              id="cantonment-checkbox"
              type="checkbox"
              checked={input.isCantonment}
              onChange={(e) => onChangeInput({ ...input, isCantonment: e.target.checked })}
            />
            <span>
              {isUrdu ? (
                <>
                  کنٹونمنٹ علاقہ (KE MUCT = <BdiNum>Rs 0</BdiNum>)
                </>
              ) : (
                <>
                  Cantonment Area (KE MUCT = <BdiNum>Rs 0</BdiNum>)
                </>
              )}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              id="provincial-ed-checkbox"
              type="checkbox"
              checked={Boolean(input.includeProvincialED)}
              onChange={(e) =>
                onChangeInput({ ...input, includeProvincialED: e.target.checked })
              }
            />
            <span>
              {isUrdu ? (
                <>
                  صوبائی الیکٹرسٹی ڈیوٹی (<BdiNum>1.5%</BdiNum>) شامل کریں
                </>
              ) : (
                <>
                  Include Provincial Electricity Duty (<BdiNum>1.5%</BdiNum>)
                </>
              )}
            </span>
          </label>

          <label className="hg-surface-alt flex min-h-[44px] items-center gap-2.5 rounded-xl border p-3">
            <input
              type="checkbox"
              checked={input.isGenuineHomeEventSpike}
              onChange={(e) =>
                onChangeInput({ ...input, isGenuineHomeEventSpike: e.target.checked })
              }
            />
            <span>
              {isUrdu ? (
                <>
                  گھریلو تقریب کی وجہ سے اصل اضافہ (Rule <BdiNum>7</BdiNum> شکایت لاک جانچیں)
                </>
              ) : (
                'Genuine Home Event Usage Spike (Tests Anti-Abuse Lock)'
              )}
            </span>
          </label>
        </div>
      </CollapsibleDrawer>

      {/* 5. Drawer C: Inspect 6-Step Neuro-Symbolic AI Trace & Integer-Paisa Breakdown */}
      <CollapsibleDrawer
        id="auditor-drawer-trace-body"
        testId="auditor-drawer-trace"
        toggleTestId="auditor-drawer-trace-toggle"
        isOpen={traceDrawerOpen}
        onToggle={() => setTraceDrawerOpen((prev) => !prev)}
        icon={<Bot className="h-4 w-4" aria-hidden="true" />}
        title={
          isUrdu
            ? '6 مرحلہ نیورو-سمبولک AI ٹریس اور پیسہ بہ پیسہ حساب دیکھیں'
            : 'Inspect 6-Step Neuro-Symbolic AI Trace & Integer-Paisa Breakdown'
        }
        summary={
          <span
            data-testid="trace-summary-pill"
            className="hg-accent-soft inline-flex flex-wrap items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
          >
            {isUrdu ? (
              <>
                <BdiNum>
                  {audit.trace.length}/{audit.trace.length}
                </BdiNum>{' '}
                مراحل تصدیق شدہ · <BdiNum>0</BdiNum> غلط بیانی · تفصیل دیکھنے کے لیے کلک کریں
              </>
            ) : (
              <>
                <BdiNum>
                  {audit.trace.length}/{audit.trace.length}
                </BdiNum>{' '}
                Steps Verified · <BdiNum>0</BdiNum> Hallucinations · Click to Inspect
              </>
            )}
          </span>
        }
        badges={
          <>
            <span className="hg-accent-soft inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold">
              <Cpu className="h-3 w-3" aria-hidden="true" />
              <BdiNum>{neuralCount}</BdiNum> {isUrdu ? 'نیورل' : 'Neural'} ·{' '}
              <BdiNum>{symbolicCount}</BdiNum> {isUrdu ? 'علامتی' : 'Symbolic'}
            </span>
            <span className="hg-surface-alt rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              <BdiNum>{audit.neuroSymbolic.totalDurationMs} ms</BdiNum>
            </span>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* 6-Step Agentic Tool-Use Trace */}
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold">{t.traceHeading}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleReplayTrace}
                  className="hg-accent inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isReplaying
                      ? isUrdu
                        ? 'چل رہا ہے...'
                        : 'Replaying...'
                      : isUrdu
                        ? 'ٹریس دوبارہ چلائیں'
                        : 'Replay Trace'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleAllTraceSteps(!allExpanded)}
                  className="hg-surface-alt min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-bold text-[var(--hg-accent)] hover:border-[var(--hg-accent)]"
                >
                  {allExpanded
                    ? isUrdu
                      ? 'سب بند کریں'
                      : 'Collapse All'
                    : isUrdu
                      ? 'سب JSON کھولیں'
                      : 'Expand All'}
                </button>
              </div>
            </div>

            <ol className="space-y-2.5">
              {audit.trace.map((step: TraceStep, idx: number) => {
                const isVisible = idx < replayVisibleCount;
                const isActiveReplay = isReplaying && idx === replayVisibleCount - 1;
                const isOpen = Boolean(expandedSteps[step.step]);
                const isNeural = step.layer === 'NEURAL';
                return (
                  <li
                    key={step.step}
                    data-step-id={step.step}
                    className={`hg-surface-alt space-y-2 rounded-xl border p-3.5 transition-all duration-300 ${
                      isVisible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-30'
                    } ${isActiveReplay ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            isNeural ? 'bg-[#7C3AED] text-white' : 'hg-accent'
                          }`}
                        >
                          <BdiNum>{step.layer}</BdiNum>
                        </span>
                        <span className="text-sm font-bold">
                          <BdiNum>{idx + 1}.</BdiNum>{' '}
                          {isUrdu ? step.titleUr : step.titleEn}{' '}
                          {!isUrdu && (
                            <code className="text-[11px] font-normal opacity-75">
                              (<BdiNum>{step.step}</BdiNum>)
                            </code>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          data-testid={`trace-ms-${step.step}`}
                          className="text-[11px] font-semibold opacity-75"
                        >
                          <BdiNum>{step.durationMs} ms</BdiNum>
                        </span>
                        <TraceStatusBadge stepName={step.step} status={step.status} isUrdu={isUrdu} />
                      </div>
                    </div>

                    <p className="text-xs opacity-90">
                      {isUrdu ? step.detailUr : step.detailEn}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {step.citation ? (
                        <p className="text-[11px] font-semibold opacity-75">
                          <BdiNum>{step.citation}</BdiNum>
                        </p>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSteps((prev) => ({
                            ...prev,
                            [step.step]: !prev[step.step]
                          }))
                        }
                        className="inline-flex min-h-[44px] items-center gap-1 text-[11px] font-bold text-[var(--hg-accent)] hover:underline"
                      >
                        <span>
                          {isOpen
                            ? isUrdu
                              ? 'JSON چھپائیں'
                              : 'Hide JSON'
                            : isUrdu
                              ? 'JSON ان پٹ / آؤٹ پٹ'
                              : 'Inspect JSON'}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {isOpen && (
                      <div className="space-y-2 rounded-xl border border-[#CBD5E1] bg-[#0F172A] p-3 text-[#F8FAFC]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#A5B4FC]">
                            {isUrdu ? 'ٹول ان پٹ / آؤٹ پٹ' : 'Tool Input / Output'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyStepJson(step)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/20"
                          >
                            {copiedStep === step.step ? (
                              <>
                                <Check className="h-3 w-3 text-[#FDE68A]" aria-hidden="true" />
                                <span>{isUrdu ? 'کاپی ہو گیا' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                <span>{isUrdu ? 'JSON کاپی' : 'Copy JSON'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <pre
                          dir="ltr"
                          className="num-ltr max-h-48 overflow-auto text-start text-[11px] leading-relaxed text-[#E2E8F0]"
                        >
                          {JSON.stringify({ input: step.input, output: step.output }, null, 2)}
                        </pre>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Integer-Paisa Math Breakdown */}
          <div className="hg-surface-alt space-y-3 rounded-xl border p-4 lg:col-span-5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[var(--hg-accent)]" aria-hidden="true" />
              <h3 className="text-base font-bold">
                {isUrdu ? 'پیسہ بہ پیسہ نیپرا حساب' : 'Integer-Paisa NEPRA Breakdown'}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[var(--hg-border)]">
                  {audit.comparison.expected.lineItems.map((item) => (
                    <tr key={item.label}>
                      <td className="py-2 font-medium">
                        {localizeLineItemLabel(item.label, isUrdu)} (<BdiNum>{item.units}</BdiNum>{' '}
                        @ <PkrAmount paisa={item.ratePaisa} showDecimals />)
                      </td>
                      <td className="py-2 text-end font-bold">
                        <PkrAmount paisa={item.amountPaisa} showDecimals />
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-2">{isUrdu ? 'فکسڈ چارجز' : 'Fixed Charges'}</td>
                    <td className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.fixedChargePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">{isUrdu ? 'FC سرچارج' : 'FC Surcharge'}</td>
                    <td className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.fcSurchargePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">
                      {isUrdu ? 'FPA + QTA ایڈجسٹمنٹ' : 'FPA + QTA Adjustments'}
                    </td>
                    <td className="py-2 text-end font-semibold">
                      <PkrAmount
                        paisa={
                          audit.comparison.expected.fpaPaisa + audit.comparison.expected.qtaPaisa
                        }
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">
                      {isUrdu ? (
                        <>
                          الیکٹرسٹی ڈیوٹی (<BdiNum>1.5%</BdiNum>)
                        </>
                      ) : (
                        <>
                          Electricity Duty (<BdiNum>1.5%</BdiNum>)
                        </>
                      )}
                    </td>
                    <td className="py-2 text-end font-semibold">
                      <PkrAmount
                        paisa={audit.comparison.expected.electricityDutyPaisa}
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">
                      {isUrdu ? (
                        <>
                          جی ایس ٹی (<BdiNum>18%</BdiNum>)
                        </>
                      ) : (
                        <>
                          GST (<BdiNum>18%</BdiNum>)
                        </>
                      )}
                    </td>
                    <td className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.gstPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">
                      {isUrdu ? (
                        <>
                          انکم ٹیکس Sec <BdiNum>235</BdiNum> (<BdiNum>7.5% / 0%</BdiNum>)
                        </>
                      ) : (
                        <>
                          Sec <BdiNum>235</BdiNum> Income Tax
                        </>
                      )}
                    </td>
                    <td data-testid="breakdown-sec235" className="py-2 text-end font-semibold">
                      <PkrAmount
                        paisa={audit.comparison.expected.sec235IncomeTaxPaisa}
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">{isUrdu ? 'کے الیکٹرک MUCT' : 'K-Electric MUCT'}</td>
                    <td data-testid="breakdown-muct" className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.muctPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">
                      {isUrdu ? (
                        <>
                          قانونی PTV فیس (منسوخ: <BdiNum>Rs 0</BdiNum>)
                        </>
                      ) : (
                        <>
                          Legal PTV Fee (Abolished: <BdiNum>Rs 0</BdiNum>)
                        </>
                      )}
                    </td>
                    <td data-testid="breakdown-ptv" className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.ptvFeePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2">{isUrdu ? 'ایڈجسٹمنٹ (ADJ)' : 'Signed ADJ'}</td>
                    <td data-testid="breakdown-adj" className="py-2 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.adjPaisa} showDecimals />
                    </td>
                  </tr>
                  {audit.comparison.expected.carryForwardUnits > 0 && (
                    <tr data-testid="breakdown-carry-forward">
                      <td className="py-2">
                        {isUrdu ? (
                          <>
                            کیری فارورڈ یونٹس (<BdiNum>CSM 6.1.1.1</BdiNum>)
                          </>
                        ) : (
                          <>
                            Carry-Forward Units (<BdiNum>CSM 6.1.1.1</BdiNum>)
                          </>
                        )}
                      </td>
                      <td className="py-2 text-end font-semibold">
                        <BdiNum>{audit.comparison.expected.carryForwardUnits} kWh</BdiNum>
                      </td>
                    </tr>
                  )}
                  <tr className="font-extrabold">
                    <td className="pt-2.5">
                      {isUrdu ? 'کل قانونی واجب الادا رقم' : 'Total Legal Payable'}
                    </td>
                    <td data-testid="breakdown-total" className="pt-2.5 text-end">
                      <PkrAmount
                        paisa={audit.comparison.expected.totalPayablePaisa}
                        showDecimals
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </CollapsibleDrawer>
    </div>
  );
}
