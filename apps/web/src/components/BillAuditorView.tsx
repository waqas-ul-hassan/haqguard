import { useEffect, useState } from 'react';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  formatPaisaAsPkr,
  parseNumericInput,
  type AgentTraceStep,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale,
  type TraceStepStatus,
  type UtilityCode
} from '@haqguard/core';
import {
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  Lock,
  Mic,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Volume2
} from 'lucide-react';
import { BILL_PRESETS } from '../lib/presets.js';
import { speakAloud, startVoiceNumberCapture } from '../lib/speech.js';
import {
  compressImageFileUnderLimit,
  extractBillViaOptionalVision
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

  const [workerEndpoint, setWorkerEndpoint] = useState('');
  const [byokKey, setByokKey] = useState('');
  const [visionStatus, setVisionStatus] = useState<string | null>(null);
  const [visionSourceBadge, setVisionSourceBadge] = useState<'manual' | 'worker' | 'byok'>('manual');
  const [visionLoading, setVisionLoading] = useState(false);
  const [voiceListeningField, setVoiceListeningField] = useState<'units' | 'wall' | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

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
    const extTotal =
      input.billedTotalPaisa !== undefined ? String(input.billedTotalPaisa / 100) : '';
    if ((parseNumericInput(billedTotalPkrText) ?? null) !== (input.billedTotalPaisa !== undefined ? input.billedTotalPaisa / 100 : null)) {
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

  function applyPreset(presetInput: BillAuditInput) {
    onChangeInput(presetInput);
    setBilledTotalPkrText(
      presetInput.billedTotalPaisa !== undefined ? String(presetInput.billedTotalPaisa / 100) : ''
    );
    setPtvPkrText(String(presetInput.billedPtvFeePaisa / 100));
    setDetectionPkrText(String(presetInput.billedDetectionOrAveragePaisa / 100));
    setFpaText(String(presetInput.fpaPkrPerUnit));
    setQtaText(String(presetInput.qtaPkrPerUnit));
    setAdjText(String((presetInput.adjPaisa ?? 0) / 100));
    setHistoryTexts(
      Array.from({ length: 6 }, (_, idx) =>
        presetInput.sixMonthUnitsHistory?.[idx] !== undefined
          ? String(presetInput.sixMonthUnitsHistory[idx])
          : ''
      )
    );
    setVisionStatus(null);
  }

  async function handleBillImageUpload(file: File | undefined) {
    if (!file) return;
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
        const next: BillAuditInput = {
          ...input,
          utility: ext.utility ?? input.utility,
          referenceNumber: ext.referenceNumber ?? input.referenceNumber,
          billingDays: ext.billingDays ?? input.billingDays,
          sanctionedLoadKw: ext.sanctionedLoadKw ?? input.sanctionedLoadKw,
          phase: ext.phase ?? input.phase,
          billedUnits: ext.billedUnits ?? input.billedUnits,
          previousReading: ext.previousReading ?? input.previousReading,
          billCurrentReading: ext.billCurrentReading ?? input.billCurrentReading,
          fpaPkrPerUnit: ext.fpaPkrPerUnit ?? input.fpaPkrPerUnit,
          qtaPkrPerUnit: ext.qtaPkrPerUnit ?? input.qtaPkrPerUnit,
          billedTotalPaisa: ext.billedTotalPaisa ?? input.billedTotalPaisa,
          billedPtvFeePaisa: ext.billedPtvFeePaisa ?? input.billedPtvFeePaisa,
          meterStatusCode: ext.meterStatusCode ?? input.meterStatusCode,
          extractionSource: outcome.source === 'byok_vision' ? 'byok_vision' : 'worker_vision'
        };
        applyPreset(next);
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

  function handleVoiceCapture(target: 'units' | 'wall') {
    setVoiceListeningField(target);
    setVoiceFeedback(null);
    startVoiceNumberCapture({
      lang: isUrdu ? 'ur-PK' : 'en-US',
      onResult: (transcript, parsed) => {
        if (parsed !== null) {
          if (target === 'units') {
            onChangeInput({ ...input, billedUnits: Math.max(0, Math.round(parsed)), extractionSource: 'voice' });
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

  const expectedPaisa = audit.comparison.expected.totalPayablePaisa;
  const comparisonBillPaisa =
    input.billedTotalPaisa ?? audit.comparison.naiveWithoutProRata.totalPayablePaisa;
  const maxBarPaisa = Math.max(1, expectedPaisa, comparisonBillPaisa);
  const expectedPct = Math.min(100, Math.round((expectedPaisa / maxBarPaisa) * 100));
  const billedPct = Math.min(100, Math.round((comparisonBillPaisa / maxBarPaisa) * 100));

  return (
    <div className="space-y-6 text-start">
      {/* Quick Presets */}
      <section className="hg-surface rounded-2xl border-2 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide opacity-80">
            {isUrdu ? 'فوری ڈیمو کیسز (1 کلک جانچ)' : 'Quick Regulatory Scenarios (1-Click Audit)'}
          </h2>
          <span className="text-xs opacity-75">
            <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {BILL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.input)}
              className="hg-surface-alt flex min-h-[44px] flex-col items-start justify-between gap-1 rounded-xl border-2 p-3 text-start transition hover:border-emerald-700"
            >
              <span className="hg-accent-soft rounded-full px-2 py-0.5 text-[11px] font-bold">
                {isUrdu ? preset.badgeUr : preset.badgeEn}
              </span>
              <span className="text-sm font-semibold">
                {isUrdu ? preset.labelUr : preset.labelEn}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Live Bill Diff Bar */}
      <section className="hg-surface rounded-2xl border-2 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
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
            <h2 className="text-xl font-bold">
              {isUrdu ? 'بل موازنہ اور قانونی نتیجہ' : 'Live Bill Diff Bar & Legal Verdict'}
            </h2>
          </div>

          <button
            type="button"
            data-testid="auditor-read-aloud-btn"
            onClick={handleSpeakVerdict}
            className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2 text-sm font-bold"
          >
            <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.voiceReadAloud}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="hg-surface-alt rounded-xl border p-4">
            <div className="text-xs font-semibold opacity-75">
              {isUrdu
                ? input.billedTotalPaisa !== undefined
                  ? 'بل پر درج رقم'
                  : 'بغیر پرو ریٹا بل'
                : input.billedTotalPaisa !== undefined
                  ? 'Billed Amount'
                  : 'Naive Un-Prorated Bill'}
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              <PkrAmount paisa={comparisonBillPaisa} />
            </div>
            <div className="mt-2 h-3 w-full overflow-hidden rounded-full border hg-surface">
              <div
                className="hg-accent h-full transition-all"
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
            <div className="mt-2 h-3 w-full overflow-hidden rounded-full border hg-surface">
              <div
                className="hg-accent h-full transition-all"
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

        {/* Rule 7: Evidence-Gated Anti-Abuse Banner */}
        {audit.complaintGate.complaintLocked ? (
          <div className="hg-warn-soft rounded-xl border-2 p-4 space-y-3">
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
            <div className="flex flex-wrap gap-2">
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
                className="hg-surface min-h-[44px] rounded-xl border-2 px-4 py-2 text-sm font-bold opacity-50 cursor-not-allowed inline-flex items-center gap-1.5"
              >
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isUrdu ? 'شکایت بٹن بند ہے' : 'Complaint Approval Locked'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="hg-accent-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4">
            <div className="flex items-start gap-2">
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

      {/* Main Split: Form + Breakdown/Trace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Input Form & Optional Vision */}
        <section className="hg-surface space-y-5 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="space-y-1">
            <h2 className="text-lg font-bold">
              {isUrdu ? 'بل کی تفصیلات درج کریں' : 'Bill & Wall-Meter Inputs'}
            </h2>
            <p className="text-xs hg-muted">
              {isUrdu
                ? 'اردو یا انگریزی ہندسے (مثلاً ۲۰۸) خودکار طریقے سے درست ہو جاتے ہیں۔'
                : 'Urdu & Arabic-Indic digits (e.g. ۲۰۸) normalize offline automatically.'}
            </p>
          </div>

          {/* Optional Vision Upload Card */}
          <div className="hg-surface-alt rounded-xl border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-bold">
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isUrdu
                    ? 'اختیاری بل تصویر اسکین (350KB سے کم)'
                    : 'Optional Bill Image Scan (<=350 KB, Zero-AI Fallback)'}
                </span>
              </span>
              <label className="hg-accent inline-flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 py-2 text-xs font-bold">
                <span>{visionLoading ? '...' : isUrdu ? 'تصویر منتخب کریں' : 'Upload Bill Photo'}</span>
                <input
                  data-testid="bill-photo-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => void handleBillImageUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                data-testid="worker-endpoint-input"
                type="url"
                dir="ltr"
                value={workerEndpoint}
                onChange={(e) => setWorkerEndpoint(e.target.value)}
                placeholder={
                  isUrdu
                    ? 'اختیاری ورکر یو آر ایل (https://...workers.dev)'
                    : 'Optional Worker URL (https://...workers.dev)'
                }
                className="hg-surface min-h-[44px] rounded-lg border px-2.5 py-2 text-xs"
              />
              <input
                data-testid="byok-key-input"
                type="password"
                dir="ltr"
                value={byokKey}
                onChange={(e) => setByokKey(e.target.value)}
                placeholder={
                  isUrdu
                    ? 'اختیاری Gemini API کلید (محفوظ نہیں ہوتی)'
                    : 'Optional BYOK Gemini Key (never saved)'
                }
                className="hg-surface min-h-[44px] rounded-lg border px-2.5 py-2 text-xs"
              />
            </div>

            {visionStatus && (
              <div
                role="status"
                data-testid="vision-status-panel"
                className="hg-surface flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-xs font-semibold"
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

          {/* Utility + Ref No */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="utility-select" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'بجلی کمپنی (14 ادارے)' : 'Utility / DISCO (14 Supported)'}
              </label>
              <select
                id="utility-select"
                value={input.utility}
                onChange={(e) =>
                  onChangeInput({ ...input, utility: e.target.value as UtilityCode })
                }
                className="hg-surface w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
              >
                {NEPRA_DATA.utilities.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.code} — {isUrdu ? u.nameUr : u.nameEn}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] hg-muted">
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
              <label htmlFor="ref-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'حوالہ / ریفرنس نمبر' : 'Consumer Reference No.'}
              </label>
              <NumericInput
                id="ref-input"
                integerOnly
                value={input.referenceNumber}
                onChangeValue={(val) => onChangeInput({ ...input, referenceNumber: val })}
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
          </div>

          {/* Core Numerical Inputs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-1">
                <label htmlFor="units-input" className="text-xs font-bold">
                  {isUrdu ? 'بل یونٹس' : 'Billed Units'}
                </label>
                <button
                  type="button"
                  data-testid="auditor-mic-units"
                  onClick={() => handleVoiceCapture('units')}
                  title={isUrdu ? 'آواز سے بولیں' : 'Voice input'}
                  aria-label={isUrdu ? 'یونٹس کے لیے آواز' : 'Voice input for billed units'}
                  className="hg-accent-soft inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-2 py-1 text-[11px] font-bold"
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  {voiceListeningField === 'units' ? '...' : ''}
                </button>
              </div>
              <NumericInput
                id="units-input"
                value={String(input.billedUnits)}
                onChangeValue={(val) =>
                  onChangeInput({ ...input, billedUnits: parseNumericInput(val) ?? 0 })
                }
              />
            </div>

            <div>
              <label htmlFor="days-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'بل کے دن' : 'Billing Days'}
              </label>
              <NumericInput
                id="days-input"
                integerOnly
                value={String(input.billingDays)}
                onChangeValue={(val) =>
                  onChangeInput({
                    ...input,
                    billingDays: Math.max(1, Math.round(parseNumericInput(val) ?? 30))
                  })
                }
              />
            </div>

            <div>
              <label htmlFor="load-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'منظور شدہ لوڈ (kW)' : 'Load (kW)'}
              </label>
              <NumericInput
                id="load-input"
                value={String(input.sanctionedLoadKw)}
                onChangeValue={(val) =>
                  onChangeInput({
                    ...input,
                    sanctionedLoadKw: Math.max(0.5, parseNumericInput(val) ?? 1)
                  })
                }
              />
            </div>

            <div>
              <label htmlFor="prev-read-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'پچھلی ریڈنگ' : 'Prev Reading'}
              </label>
              <NumericInput
                id="prev-read-input"
                value={input.previousReading !== undefined ? String(input.previousReading) : ''}
                onChangeValue={(val) =>
                  onChangeInput({
                    ...input,
                    previousReading: val === '' ? undefined : (parseNumericInput(val) ?? undefined)
                  })
                }
              />
            </div>

            <div>
              <label htmlFor="curr-read-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'بل کی موجودہ ریڈنگ' : 'Bill Curr Reading'}
              </label>
              <NumericInput
                id="curr-read-input"
                value={input.billCurrentReading !== undefined ? String(input.billCurrentReading) : ''}
                onChangeValue={(val) =>
                  onChangeInput({
                    ...input,
                    billCurrentReading:
                      val === '' ? undefined : (parseNumericInput(val) ?? undefined)
                  })
                }
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-1">
                <label htmlFor="wall-read-input" className="text-xs font-bold">
                  {isUrdu ? 'دیوار میٹر ریڈنگ' : 'Wall Meter'}
                </label>
                <button
                  type="button"
                  data-testid="auditor-mic-wall"
                  onClick={() => handleVoiceCapture('wall')}
                  title={isUrdu ? 'آواز سے بولیں' : 'Voice input'}
                  aria-label={isUrdu ? 'دیوار میٹر کے لیے آواز' : 'Voice input for wall meter'}
                  className="hg-accent-soft inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border px-2 py-1 text-[11px] font-bold"
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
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

          {voiceFeedback && (
            <p
              role="status"
              data-testid="auditor-voice-toast"
              className="hg-accent-soft rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              {voiceFeedback}
            </p>
          )}

          {/* Signed Adjustments + Billed Totals */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="billed-total-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'بل کی کل رقم (Rs)' : 'Billed Total (PKR)'}
              </label>
              <NumericInput
                id="billed-total-input"
                value={billedTotalPkrText}
                onChangeValue={(val) => {
                  setBilledTotalPkrText(val);
                  const num = parseNumericInput(val);
                  onChangeInput({
                    ...input,
                    billedTotalPaisa: num !== null ? Math.round(num * 100) : undefined
                  });
                }}
              />
            </div>

            <div>
              <label htmlFor="fpa-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'FPA (فی یونٹ +/-)' : 'Signed FPA (PKR/u)'}
              </label>
              <NumericInput
                id="fpa-input"
                allowSigned
                value={fpaText}
                onChangeValue={(val) => {
                  setFpaText(val);
                  onChangeInput({ ...input, fpaPkrPerUnit: parseNumericInput(val) ?? 0 });
                }}
              />
            </div>

            <div>
              <label htmlFor="qta-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    QTA (مثلاً <BdiNum>-1.9857</BdiNum>)
                  </>
                ) : (
                  'Signed QTA (PKR/u)'
                )}
              </label>
              <NumericInput
                id="qta-input"
                allowSigned
                value={qtaText}
                onChangeValue={(val) => {
                  setQtaText(val);
                  onChangeInput({ ...input, qtaPkrPerUnit: parseNumericInput(val) ?? 0 });
                }}
              />
            </div>

            <div>
              <label htmlFor="ptv-input" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    PTV فیس (<BdiNum>Rs 0</BdiNum> قانون)
                  </>
                ) : (
                  'Billed PTV Fee (PKR)'
                )}
              </label>
              <NumericInput
                id="ptv-input"
                value={ptvPkrText}
                onChangeValue={(val) => {
                  setPtvPkrText(val);
                  const num = parseNumericInput(val);
                  onChangeInput({
                    ...input,
                    billedPtvFeePaisa: num !== null ? Math.round(num * 100) : 0
                  });
                }}
              />
            </div>

            <div>
              <label htmlFor="status-select" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'میٹر اسٹیٹس' : 'Meter Status'}
              </label>
              <select
                id="status-select"
                value={input.meterStatusCode}
                onChange={(e) =>
                  onChangeInput({
                    ...input,
                    meterStatusCode: e.target.value as BillAuditInput['meterStatusCode']
                  })
                }
                className="hg-surface w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
              >
                <option value="NORMAL">{isUrdu ? 'نارمل (NORMAL)' : 'NORMAL'}</option>
                <option value="SS">{isUrdu ? 'بند / خالی گھر (SS)' : 'SS (Vacant/Stopped)'}</option>
                <option value="MCO">{isUrdu ? 'میٹر تبدیلی (MCO)' : 'MCO (Meter Changed)'}</option>
                <option value="DEFECTIVE">{isUrdu ? 'خراب میٹر (DEFECTIVE)' : 'DEFECTIVE'}</option>
                <option value="LOCKED">{isUrdu ? 'لاک میٹر (LOCKED)' : 'LOCKED'}</option>
              </select>
            </div>

            <div>
              <label htmlFor="detection-input" className="mb-1 block text-xs font-bold">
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
              <label htmlFor="adj-input" className="mb-1 block text-xs font-bold">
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

            <div>
              <label htmlFor="phase-select" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'میٹر فیز' : 'Supply Phase'}
              </label>
              <select
                id="phase-select"
                value={input.phase}
                onChange={(e) =>
                  onChangeInput({
                    ...input,
                    phase: Number(e.target.value) === 3 ? 3 : 1
                  })
                }
                className="hg-surface w-full rounded-xl border-2 px-3 py-2.5 text-sm font-semibold"
              >
                <option value={1}>{isUrdu ? 'سنگل فیز (1-Phase)' : '1-Phase'}</option>
                <option value={3}>{isUrdu ? 'تھری فیز (3-Phase)' : '3-Phase'}</option>
              </select>
            </div>
          </div>

          {/* ToU Peak/Off-Peak Fields when Load >= 5kW */}
          {input.sanctionedLoadKw >= NEPRA_DATA.tariffs.tou.minSanctionedLoadKw && (
            <div className="hg-surface-alt grid grid-cols-3 gap-3 rounded-xl border p-3">
              <div>
                <label htmlFor="peak-input" className="mb-1 block text-xs font-bold">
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
                <label htmlFor="offpeak-input" className="mb-1 block text-xs font-bold">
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
                <label htmlFor="mdi-input" className="mb-1 block text-xs font-bold">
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

          {/* 3-Way Negative Reading Disambiguator (appears automatically when curr < prev or MCO) */}
          {(input.meterStatusCode === 'MCO' ||
            (input.previousReading !== undefined &&
              input.billCurrentReading !== undefined &&
              input.billCurrentReading < input.previousReading)) && (
            <div
              data-testid="negative-reading-disambiguator"
              className="hg-surface-alt space-y-3 rounded-xl border-2 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
                <span>
                  {isUrdu
                    ? 'منفی ریڈنگ 3-طرفہ جانچ (رول اوور / MCO / ٹائپو)'
                    : '3-Way Negative Reading Disambiguator (Curr < Prev)'}
                </span>
                <BdiNum>{localizeDisambiguationKind(audit.wallCheck.disambiguationKind, isUrdu)}</BdiNum>
              </div>

              {/* (a) Odometer Rollover 10^d */}
              <div className="hg-surface rounded-lg border p-2.5 text-xs space-y-1">
                <div className="font-bold">
                  {isUrdu
                    ? '(الف) اوڈومیٹر رول اوور حساب (10^d ماڈیولو):'
                    : '(a) Odometer Rollover (10^d Modulo):'}
                </div>
                <div className="flex flex-wrap gap-3">
                  <span>
                    {isUrdu ? '5 ہندسوں والا' : '5-Digit'} (<BdiNum>10^5</BdiNum>):{' '}
                    <BdiNum className="font-bold">
                      {audit.wallCheck.rollover5Units !== null
                        ? `${audit.wallCheck.rollover5Units} kWh`
                        : isUrdu
                          ? 'ناممکن'
                          : 'N/A'}
                    </BdiNum>
                  </span>
                  <span>
                    {isUrdu ? '6 ہندسوں والا' : '6-Digit'} (<BdiNum>10^6</BdiNum>):{' '}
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
              <div className="hg-surface space-y-2 rounded-lg border p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span>
                    {isUrdu
                      ? '(ب) درمیانی ماہ MCO 4 ریڈنگ مجموعہ:'
                      : '(b) Mid-Month MCO 4-Reading Sum: (oldFinal - prev) + (curr - newInit)'}
                  </span>
                  {audit.wallCheck.mcoSumUnits !== null && (
                    <span className="font-extrabold">
                      {isUrdu ? 'ایم سی او مجموعہ: ' : 'MCO Sum = '}
                      <BdiNum>{audit.wallCheck.mcoSumUnits} kWh</BdiNum>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <NumericInput
                    id="mco-old-prev"
                    ariaLabel={isUrdu ? 'پرانے میٹر کی پچھلی ریڈنگ' : 'Old Meter Previous'}
                    placeholder={isUrdu ? 'پرانی پچھلی' : 'Old Prev'}
                    value={String(input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? '')}
                    onChangeValue={(val) =>
                      onChangeInput({
                        ...input,
                        mcoReadings: {
                          oldMeterPrev: parseNumericInput(val) ?? 0,
                          oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                          newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                          newMeterCurrent:
                            input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? 0
                        }
                      })
                    }
                  />
                  <NumericInput
                    id="mco-old-final"
                    ariaLabel={isUrdu ? 'پرانے میٹر کی آخری ریڈنگ' : 'Old Meter Final'}
                    placeholder={isUrdu ? 'پرانی آخری' : 'Old Final'}
                    value={String(input.mcoReadings?.oldMeterFinal ?? '')}
                    onChangeValue={(val) =>
                      onChangeInput({
                        ...input,
                        mcoReadings: {
                          oldMeterPrev:
                            input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? 0,
                          oldMeterFinal: parseNumericInput(val) ?? 0,
                          newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                          newMeterCurrent:
                            input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? 0
                        }
                      })
                    }
                  />
                  <NumericInput
                    id="mco-new-init"
                    ariaLabel={isUrdu ? 'نئے میٹر کی ابتدائی ریڈنگ' : 'New Meter Initial'}
                    placeholder={isUrdu ? 'نئی ابتدائی' : 'New Init'}
                    value={String(input.mcoReadings?.newMeterInitial ?? '')}
                    onChangeValue={(val) =>
                      onChangeInput({
                        ...input,
                        mcoReadings: {
                          oldMeterPrev:
                            input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? 0,
                          oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                          newMeterInitial: parseNumericInput(val) ?? 0,
                          newMeterCurrent:
                            input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? 0
                        }
                      })
                    }
                  />
                  <NumericInput
                    id="mco-new-curr"
                    ariaLabel={isUrdu ? 'نئے میٹر کی موجودہ ریڈنگ' : 'New Meter Current'}
                    placeholder={isUrdu ? 'نئی موجودہ' : 'New Curr'}
                    value={String(
                      input.mcoReadings?.newMeterCurrent ?? input.billCurrentReading ?? ''
                    )}
                    onChangeValue={(val) =>
                      onChangeInput({
                        ...input,
                        mcoReadings: {
                          oldMeterPrev:
                            input.mcoReadings?.oldMeterPrev ?? input.previousReading ?? 0,
                          oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                          newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                          newMeterCurrent: parseNumericInput(val) ?? 0
                        }
                      })
                    }
                  />
                </div>
              </div>

              {/* (c) Typo Warning */}
              {audit.wallCheck.disambiguationKind === 'TYPO_OR_INVERSION' && (
                <div className="hg-danger-soft rounded-lg border p-2.5 text-xs font-bold">
                  {isUrdu
                    ? '(ج) ٹائپو انتباہ: موجودہ ریڈنگ پچھلی سے کم ہے اور نہ رول اوور یا MCO سے مطابقت رکھتی ہے۔'
                    : '(c) Typo Warning: Current reading < Previous reading without 5/6-digit rollover or MCO 4-reading match.'}
                </div>
              )}
            </div>
          )}

          {/* 6-Month Protected Lookback Array Inputs */}
          <div className="hg-surface-alt space-y-2 rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span>
                {isUrdu
                  ? '6 ماہ کا پچھلا ریکارڈ (200 یونٹ پروٹیکٹڈ جانچ)'
                  : '6-Month Units Lookback (M-6 to M-1 — Protected Eligibility)'}
              </span>
              {input.sixMonthUnitsHistory &&
                input.sixMonthUnitsHistory.some(
                  (u) => u > NEPRA_DATA.tariffs.protected.maxConsecutiveUnits
                ) && (
                  <span className="hg-danger-soft rounded-full border px-2 py-0.5 text-[11px] font-bold">
                    {isUrdu
                      ? '>200 یونٹ ماہ کی وجہ سے غیر محفوظ'
                      : 'Prior month >200u -> Flipped to Unprotected'}
                  </span>
                )}
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {historyTexts.map((val, idx) => (
                <NumericInput
                  key={`hist-${idx}`}
                  id={`hist-month-${idx}`}
                  integerOnly
                  ariaLabel={isUrdu ? `پچھلا مہینہ ${idx + 1} یونٹس` : `Prior Month ${idx + 1} Units`}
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

          {/* Policy Checkboxes */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs font-semibold">
            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={input.hasSixMonthProtectedHistory}
                onChange={(e) =>
                  onChangeInput({ ...input, hasSixMonthProtectedHistory: e.target.checked })
                }
              />
              <span>
                {isUrdu
                  ? '6 ماہ مسلسل <=200 یونٹ (Protected)'
                  : '6-Month Consecutive <=200u (Protected)'}
              </span>
            </label>

            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                id="filer-checkbox"
                type="checkbox"
                checked={input.isFiler}
                onChange={(e) => onChangeInput({ ...input, isFiler: e.target.checked })}
              />
              <span>
                {isUrdu ? 'ٹیکس فائلر (Sec 235 = 0%)' : 'Active Tax Filer (Sec 235 = 0%)'}
              </span>
            </label>

            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
              <input
                type="checkbox"
                checked={input.isVacantPremises}
                onChange={(e) => onChangeInput({ ...input, isVacantPremises: e.target.checked })}
              />
              <span>
                {isUrdu ? 'مکان خالی / بند (CSM 4.3.6)' : 'Vacant Premises (CSM 4.3.6)'}
              </span>
            </label>

            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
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

            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5">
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

            <label className="hg-surface-alt flex items-center gap-2 rounded-lg border p-2.5 sm:col-span-2">
              <input
                type="checkbox"
                checked={input.isGenuineHomeEventSpike}
                onChange={(e) =>
                  onChangeInput({ ...input, isGenuineHomeEventSpike: e.target.checked })
                }
              />
              <span>
                {isUrdu
                  ? 'گھریلو تقریب کی وجہ سے اصل اضافہ (Rule 7 شکایت لاک جانچیں)'
                  : 'Genuine Home Event Usage Spike (Tests Anti-Abuse Lock)'}
              </span>
            </label>
          </div>
        </section>

        {/* Neuro-Symbolic Tool-Use Trace + Breakdown */}
        <section className="space-y-6 lg:col-span-6">
          {/* Visible Agentic Tool-Use Trace */}
          <div className="hg-surface rounded-2xl border-2 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-lg font-bold">{t.traceHeading}</h2>
            </div>

            <ol className="space-y-2.5">
              {audit.trace.map((step: AgentTraceStep, idx: number) => (
                <li
                  key={step.step}
                  data-step-id={step.step}
                  className="hg-surface-alt rounded-xl border p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold">
                      <BdiNum>{idx + 1}.</BdiNum>{' '}
                      {isUrdu ? step.titleUr : step.titleEn}{' '}
                      {!isUrdu && (
                        <code className="text-[11px] font-normal opacity-75">
                          (<BdiNum>{step.step}</BdiNum>)
                        </code>
                      )}
                    </span>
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
                  {step.citation && (
                    <p className="text-[11px] font-semibold opacity-75">
                      <BdiNum>{step.citation}</BdiNum>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </div>

          {/* Line-Item Math Breakdown */}
          <div className="hg-surface rounded-2xl border-2 p-5 shadow-sm space-y-3">
            <h3 className="text-base font-bold">
              {isUrdu ? 'پیسہ بہ پیسہ نیپرا حساب' : 'Integer-Paisa NEPRA Breakdown'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody className="divide-y">
                  {audit.comparison.expected.lineItems.map((item) => (
                    <tr key={item.label}>
                      <td className="py-1.5 font-medium">
                        {localizeLineItemLabel(item.label, isUrdu)} (<BdiNum>{item.units}</BdiNum> @{' '}
                        <PkrAmount paisa={item.ratePaisa} showDecimals />)
                      </td>
                      <td className="py-1.5 text-end font-bold">
                        <PkrAmount paisa={item.amountPaisa} showDecimals />
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1.5">{isUrdu ? 'فکسڈ چارجز' : 'Fixed Charges'}</td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.fixedChargePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">{isUrdu ? 'FC سرچارج' : 'FC Surcharge'}</td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.fcSurchargePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">{isUrdu ? 'FPA + QTA ایڈجسٹمنٹ' : 'FPA + QTA Adjustments'}</td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount
                        paisa={
                          audit.comparison.expected.fpaPaisa + audit.comparison.expected.qtaPaisa
                        }
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">{isUrdu ? 'الیکٹرسٹی ڈیوٹی (1.5%)' : 'Electricity Duty (1.5%)'}</td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.electricityDutyPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">{isUrdu ? 'جی ایس ٹی (18%)' : 'GST (18%)'}</td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.gstPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">
                      {isUrdu ? 'انکم ٹیکس Sec 235 (7.5% / 0%)' : 'Sec 235 Income Tax'}
                    </td>
                    <td data-testid="breakdown-sec235" className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.sec235IncomeTaxPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">
                      {isUrdu ? 'کے الیکٹرک MUCT' : 'K-Electric MUCT'}
                    </td>
                    <td data-testid="breakdown-muct" className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.muctPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">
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
                    <td data-testid="breakdown-ptv" className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.ptvFeePaisa} showDecimals />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">
                      {isUrdu ? 'ایڈجسٹمنٹ (ADJ)' : 'Signed ADJ'}
                    </td>
                    <td data-testid="breakdown-adj" className="py-1.5 text-end font-semibold">
                      <PkrAmount paisa={audit.comparison.expected.adjPaisa} showDecimals />
                    </td>
                  </tr>
                  <tr className="font-extrabold">
                    <td className="pt-2">{isUrdu ? 'کل قانونی واجب الادا رقم' : 'Total Legal Payable'}</td>
                    <td data-testid="breakdown-total" className="pt-2 text-end">
                      <PkrAmount paisa={audit.comparison.expected.totalPayablePaisa} showDecimals />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Active CSM Findings */}
            {audit.findings.length > 0 && (
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-bold uppercase opacity-75">
                  {isUrdu ? 'قانونی نکات (CSM Nov 2025)' : 'Active CSM Findings'}
                </h4>
                {audit.findings.map((finding) => (
                  <div
                    key={finding.ruleId}
                    className={`rounded-xl border p-3 text-xs space-y-1 ${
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
                      <ul className="list-disc ps-5 pt-1 space-y-0.5">
                        {(isUrdu ? finding.checklistUr : finding.checklistEn)!.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
