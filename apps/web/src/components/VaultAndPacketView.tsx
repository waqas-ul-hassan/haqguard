import { useState } from 'react';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  formatPaisaAsPkr,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale
} from '@haqguard/core';
import {
  Camera,
  CheckCircle2,
  Copy,
  Download,
  FolderArchive,
  Lock,
  Mail,
  MessageSquare,
  PhoneCall,
  Printer,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react';
import { stampWallMeterPhoto, type StampedMeterProof } from '../lib/photoStamper.js';
import {
  VAULT_STATUSES,
  type VaultCaseRecord,
  type VaultCaseStatus
} from '../lib/vault.js';
import { BdiNum, PkrAmount } from './Bdi.js';

interface VaultAndPacketViewProps {
  locale: SupportedLocale;
  sunlight?: boolean;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
  stampedPhoto: StampedMeterProof | null;
  vaultCases: VaultCaseRecord[];
  onStampedPhotoChange: (proof: StampedMeterProof | null) => void;
  onOpenApprovalGate: () => void;
  onUpdateCaseStatus: (sealCode: string, status: VaultCaseStatus) => Promise<void>;
  onLoadCase: (record: VaultCaseRecord) => void;
  onExportBackup: () => Promise<string>;
  onImportBackup: (rawJson: string) => Promise<number>;
  onClearAndExit: () => Promise<void>;
}

function IntegritySealGraphic({
  sealCode,
  sroCode,
  billingMonth,
  highContrast = false
}: {
  sealCode: string;
  sroCode: string;
  billingMonth: string;
  highContrast?: boolean;
}) {
  const rectFill = highContrast ? '#ffffff' : '#ecfdf5';
  const strokeColor = highContrast ? '#000000' : '#065f46';
  const headingColor = highContrast ? '#000000' : '#065f46';
  const textColor = highContrast ? '#000000' : '#0f172a';
  const subColor = highContrast ? '#000000' : '#334155';

  return (
    <svg
      data-testid="integrity-seal-svg"
      viewBox="0 0 340 96"
      className="hg-seal-svg h-24 w-auto max-w-full"
      role="img"
      aria-label={`HaqGuard Offline Integrity Seal ${sealCode}`}
    >
      <rect
        x="2"
        y="2"
        width="336"
        height="92"
        rx="10"
        fill={rectFill}
        stroke={strokeColor}
        strokeWidth="2.5"
      />
      <circle cx="44" cy="48" r="24" fill={strokeColor} />
      <path
        d="M34 49l7 7 14-16"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="82" y="30" fontFamily="monospace" fontSize="11" fontWeight="700" fill={headingColor}>
        HAQGUARD OFFLINE AUDIT SEAL
      </text>
      <text x="82" y="52" fontFamily="monospace" fontSize="14" fontWeight="700" fill={textColor}>
        {sealCode}
      </text>
      <text x="82" y="72" fontFamily="sans-serif" fontSize="10" fill={subColor}>
        {sroCode} | {billingMonth}
      </text>
    </svg>
  );
}

const VAULT_STATUS_LABELS_UR: Record<VaultCaseStatus, string> = {
  Draft: 'مسودہ',
  'SDO Filed': 'ایس ڈی او جمع',
  'CCMS Logged': 'سی سی ایم ایس درج',
  'Wafaqi Mohtasib Ready': 'وفاقی محتسب تیار'
};

export function VaultAndPacketView({
  locale,
  sunlight = false,
  input,
  audit,
  stampedPhoto,
  vaultCases,
  onStampedPhotoChange,
  onOpenApprovalGate,
  onUpdateCaseStatus,
  onLoadCase,
  onExportBackup,
  onImportBackup,
  onClearAndExit
}: VaultAndPacketViewProps) {
  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];
  const [stampError, setStampError] = useState<string | null>(null);
  const [vaultMessage, setVaultMessage] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  async function handleCopyPacketText() {
    const summary = [
      `HaqGuard SDO & Wafaqi Mohtasib Escalation Packet (${audit.sealCode})`,
      `Utility: ${audit.utilityInfo.code} (${audit.utilityInfo.nameEn})`,
      `Ref No.: ${input.referenceNumber || 'UNSET'} | Month: ${input.billingMonth}`,
      `Billed: ${input.billedUnits} kWh / ${input.billingDays}d (30d normalized: ${audit.comparison.expected.normalizedUnits30d} kWh)`,
      `Expected Payable (${NEPRA_DATA.meta.sro}): ${formatPaisaAsPkr(audit.comparison.expected.totalPayablePaisa)} | Overcharge: ${formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa)}`,
      ...audit.findings.map((f) => `- [${f.citation}] ${f.summaryEn}`)
    ].join('\n');

    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = summary;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = typeof document.execCommand === 'function' && document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    setCopyStatus(
      copied
        ? isUrdu
          ? 'درخواست کا مکمل متن کاپی ہو گیا۔'
          : 'Packet text copied to clipboard.'
        : isUrdu
          ? 'کلپ بورڈ دستیاب نہیں — نیچے A4 باکس سے متن کاپی کریں۔'
          : 'Clipboard unavailable; copy text manually from Copy 1 below.'
    );
  }

  async function handleMeterPhotoUpload(file: File | undefined) {
    if (!file) return;
    setStampError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const proof = await stampWallMeterPhoto({
        fileBytes: bytes,
        referenceNumber: input.referenceNumber,
        readingKwh: input.wallMeterReading ?? input.billCurrentReading ?? input.billedUnits,
        utilityCode: input.utility
      });
      onStampedPhotoChange(proof);
    } catch (err) {
      setStampError(err instanceof Error ? err.message : 'Unable to stamp photo.');
    }
  }

  async function handleExportClick() {
    const json = await onExportBackup();
    if (typeof URL.createObjectURL === 'function') {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `haqguard-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
    setVaultMessage(isUrdu ? 'بیک اپ JSON ڈاؤن لوڈ ہو گیا۔' : 'Vault JSON backup exported.');
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const count = await onImportBackup(text);
      setVaultMessage(
        isUrdu ? `${count} کیس کامیابی سے بحال ہوئے۔` : `Imported ${count} case(s) into vault.`
      );
    } catch {
      setVaultMessage(isUrdu ? 'غلط بیک اپ JSON فائل۔' : 'Invalid vault backup JSON.');
    }
  }

  const wm = audit.escalation.wafaqiMohtasib;

  return (
    <div className="space-y-6 text-start">
      {/* 1. Canvas Tamper-Evident Wall-Meter Photo Stamper */}
      <section className="hg-surface no-print rounded-2xl border-2 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">
              {isUrdu
                ? 'دیوار میٹر ثبوت اسٹیمپر (SHA-256 + تاریخ)'
                : 'Canvas Tamper-Evident Wall-Meter Photo Stamper'}
            </h2>
            <p className="text-xs hg-muted">
              {isUrdu
                ? 'تصویر کے نیچے پاکستانی وقت، ریفرنس نمبر، یونٹ ریڈنگ اور SHA-256 ہیش مستقل طور پر ثبت ہوتا ہے۔'
                : 'Verifies JPEG/PNG/WebP magic bytes, hashes raw bytes (SHA-256), and burns timestamp + Ref No. + reading onto a downloadable PNG.'}
            </p>
          </div>

          <label className="hg-accent inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold">
            <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isUrdu ? 'میٹر تصویر اسٹیمپ کریں' : 'Stamp Meter Photo'}</span>
            <input
              data-testid="meter-photo-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => void handleMeterPhotoUpload(e.target.files?.[0])}
            />
          </label>
        </div>

        {stampError && (
          <p
            role="alert"
            data-testid="photo-stamp-error"
            className="hg-danger-soft rounded-xl border p-3 text-xs font-bold"
          >
            {stampError}
          </p>
        )}

        {stampedPhoto && (
          <div data-testid="stamped-proof-card" className="hg-surface-alt rounded-xl border p-4 space-y-3">
            <img
              src={stampedPhoto.pngDataUrl}
              alt="Stamped wall meter proof"
              className="max-h-72 w-auto rounded-lg border"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div>
                  <span className="font-bold">SHA-256: </span>
                  <BdiNum className="hg-wrap-anywhere font-mono">{stampedPhoto.sha256Hex}</BdiNum>
                </div>
                <div>
                  <span className="font-bold">PKT: </span>
                  <BdiNum>{stampedPhoto.timestampPkt}</BdiNum>
                </div>
              </div>
              <a
                data-testid="download-stamped-png"
                href={stampedPhoto.pngDataUrl}
                download={`haqguard-meter-proof-${audit.sealCode}.png`}
                className="hg-accent inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{isUrdu ? 'اسٹیمپ شدہ PNG ڈاؤن لوڈ' : 'Download Stamped PNG'}</span>
              </a>
            </div>
          </div>
        )}
      </section>

      {/* 2. Human Approval Gate Banner / 1-Click Official Handoffs */}
      <section className="hg-surface no-print rounded-2xl border-2 p-5 shadow-sm space-y-4">
        {audit.complaintGate.complaintLocked ? (
          <div className="hg-warn-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <div className="font-bold">{t.complaintLockedBanner}</div>
                <div>
                  {isUrdu ? audit.complaintGate.guidanceUr : audit.complaintGate.guidanceEn}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled
              data-testid="vault-approve-btn"
              className="hg-surface min-h-[44px] rounded-xl border-2 px-4 py-2 text-sm font-bold opacity-50 cursor-not-allowed"
            >
              {isUrdu ? 'شکایت بند ہے' : 'Complaint Approval Locked'}
            </button>
          </div>
        ) : !audit.canUnlockEscalationPacket ? (
          <div className="hg-accent-soft flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                <span>{t.humanGateTitle}</span>
              </div>
              <p className="text-xs">{t.humanGateBody}</p>
            </div>
            <button
              type="button"
              data-testid="vault-approve-btn"
              onClick={onOpenApprovalGate}
              className="hg-accent min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-bold"
            >
              {isUrdu ? 'منظوری دیں اور پیکیٹ کھولیں' : 'Review & Approve Packet'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="hg-accent-soft flex items-center gap-2 rounded-xl border-2 p-3 text-sm font-bold">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>
                {isUrdu
                  ? 'انسانی منظوری مکمل — سرکاری ایس ڈی او / سی سی ایم ایس / وفاقی محتسب پیکیٹ تیار ہے۔'
                  : 'Human Approval Verified — Official SDO, CCMS & Wafaqi Mohtasib Packet Unlocked.'}
              </span>
            </div>

            {/* 1-Click Handoffs */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="hg-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{isUrdu ? 'A4 پرنٹ / PDF محفوظ کریں' : 'Print A4 Bilingual Packet'}</span>
              </button>

              {audit.escalation.smsUri && (
                <a
                  data-testid="handoff-sms-link"
                  href={audit.escalation.smsUri}
                  className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isUrdu ? 'ایس ایم ایس' : 'SMS'}{' '}
                    <BdiNum>{audit.escalation.utility.smsShortcode}</BdiNum>
                  </span>
                </a>
              )}

              <a
                data-testid="handoff-email-link"
                href={audit.escalation.mailtoUri}
                className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isUrdu ? 'ای میل CCMS' : 'Email'}{' '}
                  <BdiNum>{audit.escalation.utility.email ?? 'qaccms@pitc.com.pk'}</BdiNum>
                </span>
              </a>

              {audit.escalation.whatsappUri && (
                <a
                  data-testid="handoff-wa-link"
                  href={audit.escalation.whatsappUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
                >
                  <PhoneCall className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {audit.escalation.utility.whatsapp ? (
                      <>
                        {isUrdu ? 'واٹس ایپ' : 'WhatsApp'}{' '}
                        <BdiNum>{audit.escalation.utility.whatsapp}</BdiNum>
                      </>
                    ) : isUrdu ? (
                      'واٹس ایپ شیئر'
                    ) : (
                      'WhatsApp Share'
                    )}
                  </span>
                </a>
              )}

              <button
                type="button"
                data-testid="copy-packet-text-btn"
                onClick={() => void handleCopyPacketText()}
                className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>{isUrdu ? 'متن کاپی کریں' : 'Copy Text'}</span>
              </button>
            </div>

            {copyStatus && (
              <p
                role="status"
                data-testid="copy-packet-status"
                className="hg-accent-soft rounded-xl border p-2.5 text-xs font-semibold"
              >
                {copyStatus}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 3. Bilingual A4 @media print SDO & Wafaqi Mohtasib Packet */}
      {audit.canUnlockEscalationPacket && (
        <article
          data-testid="bilingual-print-packet"
          className="hg-surface hg-wrap-anywhere rounded-2xl border-2 p-6 shadow-sm space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 pb-4">
            <div className="space-y-1">
              <h2 className="text-xl font-extrabold">{t.sdoPacketTitle}</h2>
              <p className="text-xs hg-muted">
                {audit.utilityInfo.nameEn} ({audit.utilityInfo.nameUr}) •{' '}
                <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum> • <BdiNum>{NEPRA_DATA.meta.csmVersion}</BdiNum>
              </p>
            </div>
            <IntegritySealGraphic
              sealCode={audit.sealCode}
              sroCode={NEPRA_DATA.meta.sro}
              billingMonth={input.billingMonth}
              highContrast={sunlight}
            />
          </div>

          {/* Copy 1 — Bilingual Formal Application */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div dir="ltr" className="rounded-xl border p-4 space-y-2 text-xs leading-relaxed">
              <div className="font-bold uppercase">
                Copy 1 — Application to Sub-Divisional Officer (SDO), {audit.utilityInfo.code}
              </div>
              <p>
                <strong>Consumer Reference No.:</strong> <BdiNum>{input.referenceNumber || 'N/A'}</BdiNum>{' '}
                | <strong>Month:</strong> <BdiNum>{input.billingMonth}</BdiNum>
              </p>
              <p>
                <strong>Units Billed:</strong> <BdiNum>{input.billedUnits} kWh</BdiNum> over{' '}
                <BdiNum>{input.billingDays} days</BdiNum> (30d normalized:{' '}
                <BdiNum>{audit.comparison.expected.normalizedUnits30d} kWh</BdiNum>).
              </p>
              <p>
                <strong>
                  Legal Payable (<BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>):
                </strong>{' '}
                <BdiNum>{formatPaisaAsPkr(audit.comparison.expected.totalPayablePaisa)}</BdiNum> |{' '}
                <strong>Identified Overcharge:</strong>{' '}
                <BdiNum>{formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa)}</BdiNum>
              </p>
              <ul className="list-disc ps-4 space-y-1">
                {audit.findings.map((f) => (
                  <li key={f.ruleId}>
                    <strong>[{f.citation}]</strong> {f.summaryEn}
                  </li>
                ))}
              </ul>
            </div>

            <div dir="rtl" lang="ur" className="hg-ur-copy rounded-xl border p-4 space-y-2 text-xs">
              <div className="font-bold">
                کاپی 1 — درخواست برائے ایس ڈی او (SDO)، {audit.utilityInfo.nameUr}
              </div>
              <p>
                <strong>ریفرنس نمبر:</strong> <BdiNum>{input.referenceNumber || 'موجود نہیں'}</BdiNum>{' '}
                | <strong>بل مہینہ:</strong> <BdiNum>{input.billingMonth}</BdiNum>
              </p>
              <p>
                <strong>درج یونٹس:</strong> <BdiNum>{input.billedUnits} kWh</BdiNum> (مدت:{' '}
                <BdiNum>{input.billingDays}</BdiNum> دن؛ 30 دن کی پیمائش:{' '}
                <BdiNum>{audit.comparison.expected.normalizedUnits30d} kWh</BdiNum>)
              </p>
              <p>
                <strong>قانونی واجب الادا بل:</strong>{' '}
                <BdiNum>{formatPaisaAsPkr(audit.comparison.expected.totalPayablePaisa)}</BdiNum> |{' '}
                <strong>زائد رقم:</strong>{' '}
                <BdiNum>{formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa)}</BdiNum>
              </p>
              <ul className="list-disc ps-4 space-y-1">
                {audit.findings.map((f) => (
                  <li key={f.ruleId}>
                    <strong>[<BdiNum>{f.citation}</BdiNum>]</strong> {f.summaryUr}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {stampedPhoto && (
            <div className="rounded-xl border p-3 space-y-1 text-xs">
              <div className="font-bold">
                {isUrdu
                  ? 'منسلک تصدیق شدہ دیوار میٹر تصویر:'
                  : 'Attached Tamper-Evident Wall-Meter Proof:'}
              </div>
              <img
                src={stampedPhoto.pngDataUrl}
                alt="Meter proof attachment"
                className="max-h-56 w-auto rounded border"
              />
              <div>
                SHA-256: <BdiNum className="font-mono">{stampedPhoto.sha256Hex}</BdiNum>
              </div>
            </div>
          )}

          {/* Dedicated Copy 2 — Diary No. & Receiving Stamp Box */}
          <div className="rounded-xl border-2 border-dashed border-current p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold">
              <span>{t.sdoDiaryBoxTitle}</span>
              <BdiNum>{audit.sealCode}</BdiNum>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs pt-4">
              <div className="border-t border-current pt-1">
                Diary No. / ڈائری نمبر: ______________________
              </div>
              <div className="border-t border-current pt-1">
                Date / تاریخ وصولی: ______________________
              </div>
              <div className="border-t border-current pt-1">
                SDO Stamp &amp; Sign / مہر و دستخط: ______________________
              </div>
            </div>
          </div>

          {/* Day-14 Wafaqi Mohtasib Escalation Checklist */}
          <div className="hg-surface-alt rounded-xl border p-4 space-y-2 text-xs">
            <h3 className="text-sm font-bold">{t.wafaqiMohtasibHeading}</h3>
            <p>
              {isUrdu ? (
                <>
                  اگر <BdiNum>{wm.escalationDayThreshold}</BdiNum> دن میں ایس ڈی او / سی سی ایم ایس سے
                  حل نہ ملے تو وفاقی محتسب (<BdiNum>{wm.regionalOfficesCount}</BdiNum> علاقائی دفاتر،
                  فیس <BdiNum>Rs 0</BdiNum>، <BdiNum>&gt;{wm.implementationRatePercent}%</BdiNum> عملدرآمد)
                  میں اپیل دائر کریں:
                </>
              ) : (
                <>
                  If unresolved after <BdiNum>{wm.escalationDayThreshold}</BdiNum> days via SDO/CCMS,
                  file free (<BdiNum>Rs 0</BdiNum>) with Wafaqi Mohtasib (
                  <BdiNum>{wm.regionalOfficesCount}</BdiNum> regional offices,{' '}
                  <BdiNum>&gt;{wm.implementationRatePercent}%</BdiNum> implementation):
                </>
              )}
            </p>
            <ul className="list-disc ps-5 space-y-1">
              <li>
                {isUrdu
                  ? 'کاپی 2 ڈائری نمبر رسید یا CCMS ٹکٹ نمبر منسلک کریں'
                  : 'Attach stamped Copy 2 SDO Diary Receipt or CCMS ticket number'}
              </li>
              <li>
                {isUrdu
                  ? 'دیوار میٹر کی تاریخ شدہ تصویر اور SHA-256 ثبوت ساتھ رکھیں'
                  : 'Attach dated tamper-evident wall-meter photo (SHA-256 stamped)'}
              </li>
              <li>
                {isUrdu
                  ? 'NEPRA CSM 8.2.9 کے تحت شکایت زیر التوا رہنے تک بجلی منقطع نہ کرنے کا حوالہ دیں'
                  : 'Cite NEPRA CSM 8.2.9 barring disconnection while written complaint is pending'}
              </li>
            </ul>
          </div>
        </article>
      )}

      {/* 4. Dexie.js Offline Vault */}
      <section className="hg-surface no-print rounded-2xl border-2 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderArchive className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              {isUrdu ? 'آف لائن کیس والٹ (محفوظ ریکارڈ)' : 'Offline Case Vault (Dexie IndexedDB)'}
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="vault-export-btn"
              onClick={() => void handleExportClick()}
              className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUrdu ? 'JSON بیک اپ' : 'Export JSON'}</span>
            </button>

            <label className="hg-surface-alt inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-bold">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUrdu ? 'بحال کریں' : 'Import JSON'}</span>
              <input
                data-testid="vault-import-input"
                type="file"
                accept="application/json"
                className="sr-only"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              data-testid="vault-clear-btn"
              onClick={() => void onClearAndExit()}
              className="hg-danger-soft inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-bold"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUrdu ? 'صاف کریں اور باہر نکلیں' : 'Clear & Exit'}</span>
            </button>
          </div>
        </div>

        {vaultMessage && (
          <p className="hg-accent-soft rounded-xl border p-2.5 text-xs font-semibold">
            {vaultMessage}
          </p>
        )}

        {vaultCases.length === 0 ? (
          <p className="text-sm hg-muted">
            {isUrdu
              ? 'ابھی تک کوئی منظور شدہ کیس محفوظ نہیں ہے۔ انسانی منظوری کے بعد کیس خودکار طور پر یہاں محفوظ ہو جائے گا۔'
              : 'No approved cases saved offline yet. Confirm the Human Approval Gate to persist your first idempotent packet.'}
          </p>
        ) : (
          <div className="space-y-3">
            {vaultCases.map((rec) => (
              <div
                key={rec.sealCode}
                className="hg-surface-alt rounded-xl border-2 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">
                      <BdiNum>{rec.utility}</BdiNum> — {isUrdu ? 'حوالہ' : 'Ref'}{' '}
                      <BdiNum>{rec.referenceNumber || (isUrdu ? 'درج نہیں' : 'UNSET')}</BdiNum> (
                      <BdiNum>{rec.sealCode}</BdiNum>)
                    </div>
                    <div className="text-xs hg-muted">
                      {isUrdu ? (
                        <>
                          <BdiNum>{rec.billedUnits}</BdiNum> یونٹ •{' '}
                        </>
                      ) : (
                        <>
                          <BdiNum>{rec.billedUnits} kWh</BdiNum> •{' '}
                        </>
                      )}
                      <PkrAmount paisa={rec.expectedPayablePaisa} /> •{' '}
                      {isUrdu ? 'زائد: ' : 'Overcharge: '}
                      <PkrAmount paisa={rec.identifiedOverchargePaisa} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLoadCase(rec)}
                    className="hg-accent min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-bold"
                  >
                    {isUrdu ? 'کیس لوڈ کریں' : 'Load Case'}
                  </button>
                </div>

                {/* Clickable Escalation Status Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {VAULT_STATUSES.map((statusOption) => {
                    const active = rec.status === statusOption;
                    return (
                      <button
                        key={statusOption}
                        type="button"
                        data-testid={`vault-status-${rec.sealCode}-${statusOption}`}
                        onClick={() => void onUpdateCaseStatus(rec.sealCode, statusOption)}
                        className={`min-h-[44px] rounded-full border px-3 py-1.5 text-xs font-bold ${
                          active ? 'hg-accent' : 'hg-surface'
                        }`}
                      >
                        {isUrdu ? VAULT_STATUS_LABELS_UR[statusOption] : statusOption}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
