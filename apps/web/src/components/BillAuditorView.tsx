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
import {
  isSpeechSynthesisSupported,
  isVoiceRecognitionSupported,
  speakAloud,
  startVoiceNumberCapture
} from '../lib/speech.js';
import {
  compressImageFileUnderLimit,
  extractBillViaOptionalVision
} from '../lib/visionClient.js';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface BillAuditorViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
  onChangeInput: (next: BillAuditInput) => void;
  onNavigateTab: (tab: 'audit' | 'cdd' | 'firewall' | 'csm' | 'vault') => void;
  onOpenApprovalGate?: () => void;
}

function TraceStatusBadge({
  status,
  isUrdu
}: {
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
    skipped: 'OFFLINE',
    locked: 'LOCKED',
    ready: 'READY'
  };

  const labelsUr: Record<TraceStepStatus, string> = {
    pass: 'درست',
    warn: 'انتباہ',
    flag: 'نشاندہی',
    skipped: 'آف لائن',
    locked: 'بند',
    ready: 'تیار'
  };

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[status]}`}>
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
  }, [
    input.billedTotalPaisa,
    input.billedPtvFeePaisa,
    input.billedDetectionOrAveragePaisa,
    input.fpaPkrPerUnit,
    input.qtaPkrPerUnit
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
    speakAloud(text, isUrdu ? 'ur-PK' : 'en-US');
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
              className="hg-surface-alt flex flex-col items-start justify-between gap-1 rounded-xl border-2 p-3 text-start transition hover:border-emerald-700"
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
                <BdiNum>{audit.comparison.expected.slabLabel}</BdiNum>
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
            onClick={handleSpeakVerdict}
            disabled={!isSpeechSynthesisSupported()}
            className="hg-surface-alt inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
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
            <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-slate-600 transition-all"
                style={{ width: `${billedPct}%` }}
              />
            </div>
          </div>

          <div className="hg-accent-soft rounded-xl border-2 p-4">
            <div className="text-xs font-semibold">
              {isUrdu ? 'نیپرا قانونی متوقع بل' : 'NEPRA Legal Expected'}
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              <PkrAmount paisa={expectedPaisa} />
            </div>
            <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-emerald-200">
              <div
                className="h-full bg-emerald-700 transition-all"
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
                className="hg-accent rounded-xl px-4 py-2 text-sm font-bold"
              >
                {isUrdu
                  ? 'ایونٹ بریک ایون اور دوسرا میٹر ROI دیکھیں'
                  : 'Open Event Break-Even & 2nd Meter ROI'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('csm')}
                className="hg-surface rounded-xl border-2 px-4 py-2 text-sm font-bold"
              >
                {isUrdu
                  ? 'CSM 6.8.2 اقساط آڈیٹر (0% پہلی قسط)'
                  : 'Audit CSM 6.8.2 Installments (0% 1st)'}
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
                onClick={onOpenApprovalGate}
                className="hg-accent rounded-xl px-4 py-2 text-sm font-bold"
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
              <label className="hg-accent cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold">
                <span>{visionLoading ? '...' : isUrdu ? 'تصویر منتخب کریں' : 'Upload Bill Photo'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => void handleBillImageUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="url"
                dir="ltr"
                value={workerEndpoint}
                onChange={(e) => setWorkerEndpoint(e.target.value)}
                placeholder="Optional Worker URL (https://...workers.dev)"
                className="hg-surface rounded-lg border px-2.5 py-1.5 text-xs"
              />
              <input
                type="password"
                dir="ltr"
                value={byokKey}
                onChange={(e) => setByokKey(e.target.value)}
                placeholder="Optional BYOK Gemini Key (never saved)"
                className="hg-surface rounded-lg border px-2.5 py-1.5 text-xs"
              />
            </div>

            {visionStatus && (
              <p className="text-xs font-semibold opacity-90">{visionStatus}</p>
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
                </BdiNum>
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
                {isVoiceRecognitionSupported() && (
                  <button
                    type="button"
                    onClick={() => handleVoiceCapture('units')}
                    title={isUrdu ? 'آواز سے بولیں' : 'Voice input'}
                    className="hg-accent-soft rounded-md border px-1.5 py-0.5 text-[11px] font-bold"
                  >
                    <Mic className="inline h-3 w-3" aria-hidden="true" />{' '}
                    {voiceListeningField === 'units' ? '...' : ''}
                  </button>
                )}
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
                {isVoiceRecognitionSupported() && (
                  <button
                    type="button"
                    onClick={() => handleVoiceCapture('wall')}
                    className="hg-accent-soft rounded-md border px-1.5 py-0.5 text-[11px] font-bold"
                  >
                    <Mic className="inline h-3 w-3" aria-hidden="true" />{' '}
                    {voiceListeningField === 'wall' ? '...' : ''}
                  </button>
                )}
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
            <p className="hg-accent-soft rounded-lg border px-3 py-2 text-xs font-semibold">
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
                {isUrdu ? 'QTA (مثلاً -1.9857)' : 'Signed QTA (PKR/u)'}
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
                {isUrdu ? 'PTV فیس (Rs 0 قانون)' : 'Billed PTV Fee (PKR)'}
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
                <option value="NORMAL">NORMAL</option>
                <option value="SS">SS (Vacant/Stopped)</option>
                <option value="MCO">MCO (Meter Changed)</option>
                <option value="DEFECTIVE">DEFECTIVE</option>
                <option value="LOCKED">LOCKED</option>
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
                  onChangeValue={(val) =>
                    onChangeInput({ ...input, peakUnits: parseNumericInput(val) ?? 0 })
                  }
                />
              </div>
              <div>
                <label htmlFor="offpeak-input" className="mb-1 block text-xs font-bold">
                  {isUrdu ? 'آف پیک یونٹس' : 'Off-Peak Units'}
                </label>
                <NumericInput
                  id="offpeak-input"
                  value={String(input.offPeakUnits ?? input.billedUnits)}
                  onChangeValue={(val) =>
                    onChangeInput({ ...input, offPeakUnits: parseNumericInput(val) ?? 0 })
                  }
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

          {/* 4-Reading Mid-Month MCO Drawer */}
          {(input.meterStatusCode === 'MCO' ||
            (input.previousReading !== undefined &&
              input.billCurrentReading !== undefined &&
              input.billCurrentReading < input.previousReading)) && (
            <div className="hg-surface-alt space-y-2 rounded-xl border p-3">
              <div className="text-xs font-bold">
                {isUrdu
                  ? 'میٹر تبدیلی (MCO) 4 ریڈنگز (اختیاری)'
                  : 'Mid-Month MCO 4-Reading Audit (Optional)'}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <NumericInput
                  id="mco-old-prev"
                  ariaLabel="Old Meter Previous"
                  placeholder="Old Prev"
                  value={String(input.mcoReadings?.oldMeterPrev ?? '')}
                  onChangeValue={(val) =>
                    onChangeInput({
                      ...input,
                      mcoReadings: {
                        oldMeterPrev: parseNumericInput(val) ?? 0,
                        oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                        newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                        newMeterCurrent: input.mcoReadings?.newMeterCurrent ?? 0
                      }
                    })
                  }
                />
                <NumericInput
                  id="mco-old-final"
                  ariaLabel="Old Meter Final"
                  placeholder="Old Final"
                  value={String(input.mcoReadings?.oldMeterFinal ?? '')}
                  onChangeValue={(val) =>
                    onChangeInput({
                      ...input,
                      mcoReadings: {
                        oldMeterPrev: input.mcoReadings?.oldMeterPrev ?? 0,
                        oldMeterFinal: parseNumericInput(val) ?? 0,
                        newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                        newMeterCurrent: input.mcoReadings?.newMeterCurrent ?? 0
                      }
                    })
                  }
                />
                <NumericInput
                  id="mco-new-init"
                  ariaLabel="New Meter Initial"
                  placeholder="New Init"
                  value={String(input.mcoReadings?.newMeterInitial ?? '')}
                  onChangeValue={(val) =>
                    onChangeInput({
                      ...input,
                      mcoReadings: {
                        oldMeterPrev: input.mcoReadings?.oldMeterPrev ?? 0,
                        oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                        newMeterInitial: parseNumericInput(val) ?? 0,
                        newMeterCurrent: input.mcoReadings?.newMeterCurrent ?? 0
                      }
                    })
                  }
                />
                <NumericInput
                  id="mco-new-curr"
                  ariaLabel="New Meter Current"
                  placeholder="New Curr"
                  value={String(input.mcoReadings?.newMeterCurrent ?? '')}
                  onChangeValue={(val) =>
                    onChangeInput({
                      ...input,
                      mcoReadings: {
                        oldMeterPrev: input.mcoReadings?.oldMeterPrev ?? 0,
                        oldMeterFinal: input.mcoReadings?.oldMeterFinal ?? 0,
                        newMeterInitial: input.mcoReadings?.newMeterInitial ?? 0,
                        newMeterCurrent: parseNumericInput(val) ?? 0
                      }
                    })
                  }
                />
              </div>
            </div>
          )}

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
                  className="hg-surface-alt rounded-xl border p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold">
                      <BdiNum>{idx + 1}.</BdiNum>{' '}
                      {isUrdu ? step.titleUr : step.titleEn}{' '}
                      <code className="text-[11px] font-normal opacity-75">
                        (<BdiNum>{step.step}</BdiNum>)
                      </code>
                    </span>
                    <TraceStatusBadge status={step.status} isUrdu={isUrdu} />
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
                        {item.label} (<BdiNum>{item.units}</BdiNum> @{' '}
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
                    <td className="py-1.5">
                      {isUrdu ? 'الیکٹرسٹی ڈیوٹی (1.5%) + GST (18%)' : 'ED (1.5%) + GST (18%)'}
                    </td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount
                        paisa={
                          audit.comparison.expected.electricityDutyPaisa +
                          audit.comparison.expected.gstPaisa
                        }
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5">
                      {isUrdu ? 'انکم ٹیکس Sec 235 / MUCT' : 'Sec 235 Tax / KE MUCT'}
                    </td>
                    <td className="py-1.5 text-end font-semibold">
                      <PkrAmount
                        paisa={
                          audit.comparison.expected.sec235IncomeTaxPaisa +
                          audit.comparison.expected.muctPaisa
                        }
                        showDecimals
                      />
                    </td>
                  </tr>
                  <tr className="font-extrabold">
                    <td className="pt-2">{isUrdu ? 'کل قانونی واجب الادا رقم' : 'Total Legal Payable'}</td>
                    <td className="pt-2 text-end">
                      <PkrAmount paisa={audit.comparison.expected.totalPayablePaisa} />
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
