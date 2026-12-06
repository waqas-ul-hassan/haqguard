import { useMemo, useState } from 'react';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  formatPaisaAsPkr,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale
} from '@haqguard/core';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FolderArchive,
  Lock,
  Mail,
  MessageSquare,
  PhoneCall,
  Printer,
  Send,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react';
import { stampWallMeterPhoto, type StampedMeterProof } from '../lib/photoStamper.js';
import {
  PITC_PRIMARY_EMAIL,
  PITC_QA_CC_EMAIL,
  buildEmailHandoff,
  buildWhatsAppUrl,
  copyTextToClipboard,
  detectDevicePlatform,
  openGmailCompose,
  openMailtoSafe,
  triggerSafeBlobDownload
} from '../lib/protocolLinks.js';
import {
  CCMS_MOHTASIB_WINDOW_DAYS,
  VAULT_STATUSES,
  getEscalationCountdown,
  type EscalationStatus,
  type VaultCaseRecord,
  type VaultCaseStatus
} from '../lib/vault.js';
import { BdiNum, PkrAmount } from './Bdi.js';
import { SmsHandoffModal } from './SmsHandoffModal.js';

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
  onLogCcmsFiling?: (
    sealCode: string,
    details: {
      ccmsFiledAt?: string;
      ccmsReferenceNo?: string;
      diaryNo?: string;
      escalationStatus?: EscalationStatus;
    }
  ) => Promise<void>;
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
  onLogCcmsFiling,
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
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [localEscalation, setLocalEscalation] = useState<
    Record<
      string,
      {
        ccmsFiledAt?: string;
        ccmsReferenceNo?: string;
        diaryNo?: string;
        escalationStatus?: EscalationStatus;
      }
    >
  >({});
  const [draftLogs, setDraftLogs] = useState<
    Record<string, { diaryNo: string; ccmsReferenceNo: string }>
  >({});

  const packetSummary = useMemo(
    () =>
      [
        `HaqGuard SDO & Wafaqi Mohtasib Escalation Packet (${audit.sealCode})`,
        `Utility: ${audit.utilityInfo.code} (${audit.utilityInfo.nameEn})`,
        `Ref No.: ${input.referenceNumber || 'UNSET'} | Month: ${input.billingMonth}`,
        `Billed: ${input.billedUnits} kWh / ${input.billingDays}d (30d normalized: ${audit.comparison.expected.normalizedUnits30d} kWh)`,
        `Expected Payable (${NEPRA_DATA.meta.sro}): ${formatPaisaAsPkr(audit.comparison.expected.totalPayablePaisa)} | Overcharge: ${formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa)}`,
        ...audit.findings.map((f) => `- [${f.citation}] ${f.summaryEn}`)
      ].join('\n'),
    [audit, input]
  );

  const emailSubject = useMemo(
    () =>
      `[${audit.utilityInfo.code}] Overbilling Review & SDO/CCMS Packet — Ref ${input.referenceNumber || 'UNSET'} (${audit.sealCode})`,
    [audit.sealCode, audit.utilityInfo.code, input.referenceNumber]
  );

  const emailHandoff = useMemo(() => {
    const utilityEmail = audit.escalation.utility.email;
    const primaryTo =
      utilityEmail && !utilityEmail.toLowerCase().includes('pitc.com.pk')
        ? utilityEmail
        : PITC_PRIMARY_EMAIL;
    return buildEmailHandoff({
      to: primaryTo,
      cc: PITC_QA_CC_EMAIL,
      subject: emailSubject,
      body: packetSummary
    });
  }, [audit.escalation.utility.email, emailSubject, packetSummary]);

  const smsBody = useMemo(() => {
    const raw = `HAQGUARD ${audit.utilityInfo.code} REF:${input.referenceNumber || 'UNSET'} OVERCHARGE:${formatPaisaAsPkr(audit.totalIdentifiedOverchargePaisa)} SEAL:${audit.sealCode}`;
    return raw.slice(0, 160);
  }, [audit.sealCode, audit.totalIdentifiedOverchargePaisa, audit.utilityInfo.code, input.referenceNumber]);

  const waHandoff = useMemo(
    () => buildWhatsAppUrl(audit.escalation.utility.whatsapp ?? '', packetSummary),
    [audit.escalation.utility.whatsapp, packetSummary]
  );

  async function handleCopyPacketText() {
    const copied = await copyTextToClipboard(packetSummary);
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

  async function handleOpenGmailCompose() {
    const res = await openGmailCompose({
      to: emailHandoff.to,
      cc: emailHandoff.cc,
      subject: emailHandoff.subject,
      body: emailHandoff.body
    });
    if (res.wasCapped && res.copiedToClipboard) {
      setCopyStatus(
        isUrdu
          ? 'Gmail URL حد کی وجہ سے مکمل ای میل متن کلپ بورڈ پر کاپی کر دیا گیا ہے۔'
          : 'Gmail compose opened; full email copied to clipboard (1800-char URL cap).'
      );
    }
  }

  async function handleCopyFullEmail() {
    const copied = await copyTextToClipboard(emailHandoff.fullText);
    setCopyStatus(
      copied
        ? isUrdu
          ? 'مکمل ای میل (To/CC/Subject/Body) کاپی ہو گئی۔'
          : 'Full email (To, CC, Subject, Body) copied to clipboard.'
        : isUrdu
          ? 'کلپ بورڈ دستیاب نہیں — دستی طور پر کاپی کریں۔'
          : 'Clipboard unavailable; copy text manually below.'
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
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerSafeBlobDownload(
      blob,
      `haqguard-vault-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    setVaultMessage(isUrdu ? 'بیک اپ JSON ڈاؤن لوڈ ہو گیا۔' : 'Vault JSON backup exported.');
  }

  async function handleSaveInlineFiling(rec: VaultCaseRecord) {
    const draft = draftLogs[rec.sealCode] ?? {
      diaryNo: rec.diaryNo ?? '',
      ccmsReferenceNo: rec.ccmsReferenceNo ?? ''
    };
    const nowIso = rec.ccmsFiledAt ?? new Date().toISOString();
    const details = {
      ccmsFiledAt: nowIso,
      diaryNo: draft.diaryNo.trim() || undefined,
      ccmsReferenceNo: draft.ccmsReferenceNo.trim() || undefined,
      escalationStatus: 'CCMS_PENDING' as EscalationStatus
    };
    setLocalEscalation((prev) => ({
      ...prev,
      [rec.sealCode]: details
    }));
    if (onLogCcmsFiling) {
      await onLogCcmsFiling(rec.sealCode, details);
    } else if (rec.status === 'Draft' || rec.status === 'SDO Filed') {
      await onUpdateCaseStatus(rec.sealCode, 'CCMS Logged');
    }
    setVaultMessage(
      isUrdu
        ? 'ڈائری / CCMS اندراج محفوظ ہو گیا اور 14 دن کا کاؤنٹ ڈاؤن شروع ہو گیا۔'
        : 'Diary / CCMS filing logged. 14-day Wafaqi Mohtasib countdown active.'
    );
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
  const activeReadingKwh =
    input.wallMeterReading ?? input.billCurrentReading ?? input.billedUnits;

  return (
    <div className="space-y-6 text-start">
      {/* Guided 3-Step Citizen Filing Flow */}
      <div data-testid="citizen-filing-flow" className="space-y-5">
        <div className="hg-surface no-print rounded-2xl border-2 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold tracking-tight">
                {isUrdu
                  ? 'شہری شکایت جمع کرانے کے 3 آسان مراحل'
                  : '3-Step Citizen Filing Flow'}
              </h2>
              <p className="text-xs hg-muted">
                {isUrdu
                  ? 'مرحلہ وار تصویر ثبوت لگائیں، انسانی منظوری دیں، اور سرکاری SDO / CCMS / وفاقی محتسب پیکیٹ بھیجیں یا پرنٹ کریں۔'
                  : 'Follow the numbered steps below to attach optional meter proof, approve your case, and send or print your official bilingual packet.'}
              </p>
            </div>
            <span className="hg-accent-soft rounded-full border px-3 py-1 text-xs font-bold">
              <BdiNum>{audit.sealCode}</BdiNum>
            </span>
          </div>

          <div
            data-testid="filing-flow-stepper"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                stampedPhoto ? 'hg-accent-soft border-2' : 'hg-surface-alt'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>
                  {isUrdu ? (
                    <>
                      مرحلہ <BdiNum>1</BdiNum>: تصویر ثبوت
                    </>
                  ) : (
                    <>
                      Step <BdiNum>1</BdiNum>: Photo Proof
                    </>
                  )}
                </span>
                <span className="rounded-full border px-2 py-0.5 text-[11px]">
                  {stampedPhoto
                    ? isUrdu
                      ? 'منسلک'
                      : 'Attached'
                    : isUrdu
                      ? 'اختیاری'
                      : 'Optional'}
                </span>
              </div>
            </div>

            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                audit.complaintGate.complaintLocked
                  ? 'hg-warn-soft border-2'
                  : audit.canUnlockEscalationPacket
                    ? 'hg-accent-soft border-2'
                    : 'hg-surface-alt'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>
                  {isUrdu ? (
                    <>
                      مرحلہ <BdiNum>2</BdiNum>: انسانی منظوری
                    </>
                  ) : (
                    <>
                      Step <BdiNum>2</BdiNum>: Approval Gate
                    </>
                  )}
                </span>
                <span className="rounded-full border px-2 py-0.5 text-[11px]">
                  {audit.complaintGate.complaintLocked
                    ? isUrdu
                      ? 'بند'
                      : 'Locked'
                    : audit.canUnlockEscalationPacket
                      ? isUrdu
                        ? 'منظور'
                        : 'Approved'
                      : isUrdu
                        ? 'درکار'
                        : 'Required'}
                </span>
              </div>
            </div>

            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                audit.canUnlockEscalationPacket ? 'hg-accent-soft border-2' : 'hg-surface-alt'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>
                  {isUrdu ? (
                    <>
                      مرحلہ <BdiNum>3</BdiNum>: بھیجیں / پرنٹ
                    </>
                  ) : (
                    <>
                      Step <BdiNum>3</BdiNum>: Send or Print
                    </>
                  )}
                </span>
                <span className="rounded-full border px-2 py-0.5 text-[11px]">
                  {audit.canUnlockEscalationPacket
                    ? isUrdu
                      ? 'تیار'
                      : 'Unlocked'
                    : isUrdu
                      ? 'منتظر'
                      : 'Locked'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Step 1: Optional Wall-Meter Photo Proof (SHA-256 Stamper) */}
        <section
          data-testid="filing-step-1"
          className="hg-surface no-print rounded-2xl border-2 p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                  stampedPhoto ? 'hg-accent' : 'hg-surface-alt border-2'
                }`}
              >
                <BdiNum>1</BdiNum>
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">
                    {isUrdu ? (
                      <>
                        مرحلہ <BdiNum>1</BdiNum>: دیوار میٹر تصویر ثبوت — اختیاری (
                        <BdiNum>SHA-256</BdiNum> اسٹیمپر)
                      </>
                    ) : (
                      <>
                        Step <BdiNum>1</BdiNum>: Optional Wall-Meter Photo Proof (
                        <BdiNum>SHA-256</BdiNum> Stamper)
                      </>
                    )}
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      stampedPhoto ? 'hg-accent' : 'hg-surface-alt border'
                    }`}
                  >
                    {stampedPhoto
                      ? isUrdu
                        ? 'ثبوت منسلک'
                        : 'Proof Attached'
                      : isUrdu
                        ? 'اختیاری'
                        : 'Optional'}
                  </span>
                </div>
                <p className="text-xs hg-muted">
                  {isUrdu
                    ? 'تصویر کے نیچے پاکستانی وقت، ریفرنس نمبر، یونٹ ریڈنگ اور SHA-256 ہیش مستقل طور پر ثبت ہوتا ہے۔'
                    : 'Verifies JPEG/PNG/WebP magic bytes locally, hashes raw bytes (SHA-256), and burns timestamp + Ref No. + reading onto a downloadable PNG.'}
                </p>
              </div>
            </div>

            <label className="hg-accent inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold">
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {stampedPhoto
                  ? isUrdu
                    ? 'تصویر تبدیل کریں'
                    : 'Replace Meter Photo'
                  : isUrdu
                    ? 'میٹر تصویر اسٹیمپ کریں'
                    : 'Stamp Meter Photo'}
              </span>
              <input
                data-testid="meter-photo-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => void handleMeterPhotoUpload(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="hg-surface-alt flex flex-wrap gap-x-4 gap-y-1 rounded-xl border px-3.5 py-2 text-xs hg-muted">
            <span>
              {isUrdu ? 'کمپنی:' : 'Utility:'} <BdiNum className="font-bold">{input.utility}</BdiNum>
            </span>
            <span>
              {isUrdu ? 'ریفرنس:' : 'Ref No.:'}{' '}
              <BdiNum className="font-bold">
                {input.referenceNumber || (isUrdu ? 'درج نہیں' : 'UNSET')}
              </BdiNum>
            </span>
            <span>
              {isUrdu ? 'میٹر ریڈنگ:' : 'Reading:'}{' '}
              <BdiNum className="font-bold">{activeReadingKwh} kWh</BdiNum>
            </span>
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

        {/* Step 2: Review & Human Approval Gate */}
        <section
          data-testid="filing-step-2"
          className="hg-surface no-print rounded-2xl border-2 p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                  audit.canUnlockEscalationPacket ? 'hg-accent' : 'hg-surface-alt border-2'
                }`}
              >
                <BdiNum>2</BdiNum>
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">
                    {isUrdu ? (
                      <>
                        مرحلہ <BdiNum>2</BdiNum>: جائزہ اور انسانی منظوری گیٹ
                      </>
                    ) : (
                      <>
                        Step <BdiNum>2</BdiNum>: Review & Human Approval Gate
                      </>
                    )}
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      audit.complaintGate.complaintLocked
                        ? 'hg-warn-soft border'
                        : audit.canUnlockEscalationPacket
                          ? 'hg-accent'
                          : 'hg-accent-soft border'
                    }`}
                  >
                    {audit.complaintGate.complaintLocked
                      ? isUrdu
                        ? 'شکایت بند'
                        : 'Locked'
                      : audit.canUnlockEscalationPacket
                        ? isUrdu
                          ? 'منظور شدہ'
                          : 'Verified'
                        : isUrdu
                          ? 'منظوری درکار'
                          : 'Approval Required'}
                  </span>
                </div>
                <p className="text-xs hg-muted">
                  {isUrdu
                    ? 'کوئی بھی شکایت خودکار جمع نہیں ہوتی — دستاویزات کھولنے سے پہلے حساب اور قانونی نکات کی تصدیق کریں۔'
                    : 'Nothing is ever auto-submitted. Review your calculated figures and confirm human approval to unlock the packet.'}
                </p>
              </div>
            </div>
          </div>

          <div className="hg-surface-alt grid grid-cols-2 gap-3 rounded-xl border p-3.5 text-xs sm:grid-cols-4">
            <div>
              <div className="hg-muted">{isUrdu ? 'کمپنی / ریفرنس' : 'Utility / Ref'}</div>
              <div className="mt-0.5 font-bold">
                <BdiNum>{audit.utilityInfo.code}</BdiNum> •{' '}
                <BdiNum>{input.referenceNumber || (isUrdu ? 'درج نہیں' : 'UNSET')}</BdiNum>
              </div>
            </div>
            <div>
              <div className="hg-muted">{isUrdu ? 'قانونی واجب الادا' : 'Legal Payable'}</div>
              <div className="mt-0.5 font-bold">
                <PkrAmount paisa={audit.comparison.expected.totalPayablePaisa} />
              </div>
            </div>
            <div>
              <div className="hg-muted">{isUrdu ? 'زائد رقم' : 'Identified Overcharge'}</div>
              <div className="mt-0.5 font-bold">
                <PkrAmount paisa={audit.totalIdentifiedOverchargePaisa} />
              </div>
            </div>
            <div>
              <div className="hg-muted">{isUrdu ? 'قانونی نکات' : 'Verified Findings'}</div>
              <div className="mt-0.5 font-bold">
                <BdiNum>{audit.findings.length}</BdiNum>
              </div>
            </div>
          </div>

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
            <div className="hg-accent-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-3.5 text-sm font-bold">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  {isUrdu
                    ? 'انسانی منظوری مکمل — سرکاری ایس ڈی او / سی سی ایم ایس / وفاقی محتسب پیکیٹ تیار ہے۔'
                    : 'Human Approval Verified — Official SDO, CCMS & Wafaqi Mohtasib Packet Unlocked.'}
                </span>
              </div>
              <span className="rounded-full border px-2.5 py-0.5 text-xs">
                <BdiNum>{audit.sealCode}</BdiNum>
              </span>
            </div>
          )}
        </section>

        {/* Step 3: Send or Print (+ Bilingual A4 Packet Preview below when unlocked) */}
        <section
          data-testid="filing-step-3"
          className="hg-surface no-print rounded-2xl border-2 p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                  audit.canUnlockEscalationPacket ? 'hg-accent' : 'hg-surface-alt border-2'
                }`}
              >
                <BdiNum>3</BdiNum>
              </span>
              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-bold">
                  {isUrdu ? (
                    <>
                      مرحلہ <BdiNum>3</BdiNum>: بھیجیں یا پرنٹ کریں
                    </>
                  ) : (
                    <>
                      Step <BdiNum>3</BdiNum>: Send or Print
                    </>
                  )}
                </h3>
                <p className="text-xs hg-muted">
                  {isUrdu
                    ? 'اپنی پسند کا سرکاری ذریعہ منتخب کریں (Gmail، CCMS ای میل، SMS، واٹس ایپ) یا دو لسانی A4 درخواست پرنٹ کریں۔'
                    : 'Choose an official dispatch channel (Gmail, Email CCMS, SMS, WhatsApp) or preview and print your bilingual A4 packet.'}
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                audit.canUnlockEscalationPacket ? 'hg-accent' : 'hg-surface-alt border'
              }`}
            >
              {audit.canUnlockEscalationPacket
                ? isUrdu
                  ? 'بھیجنے کے لیے تیار'
                  : 'Ready to Send / Print'
                : isUrdu
                  ? 'مرحلہ 2 کے بعد کھلے گا'
                  : 'Unlocks after Step 2'}
            </span>
          </div>

          {!audit.canUnlockEscalationPacket ? (
            <div className="hg-surface-alt flex items-center gap-3 rounded-xl border p-4 text-xs hg-muted">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {audit.complaintGate.complaintLocked
                  ? isUrdu
                    ? 'قانونی ثبوت گیٹ کے باعث شکایت بھیجنے کے بٹن بند ہیں۔ اوپر مرحلہ 2 میں رہنمائی دیکھیں۔'
                    : 'Dispatch actions remain locked because bill math matches meter reading. See guidance in Step 2 above.'
                  : isUrdu
                    ? 'ای میل، ایس ایم ایس، واٹس ایپ اور دو لسانی A4 پرنٹ پیکیٹ کھولنے کے لیے اوپر مرحلہ 2 میں انسانی منظوری مکمل کریں۔'
                    : 'Complete Step 2 (Review & Human Approval Gate) above to unlock Gmail, Email CCMS, SMS, WhatsApp, and the Bilingual A4 Print Packet.'}
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Group A: Digital Dispatch */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide hg-muted">
                  {isUrdu ? 'ڈیجیٹل شکایت بھیجیں' : 'Digital Dispatch'}
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                  {/* Tier 1 Gmail Web Compose (Primary) */}
                  <button
                    type="button"
                    data-testid="handoff-gmail-btn"
                    onClick={() => void handleOpenGmailCompose()}
                    className="hg-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{isUrdu ? 'Gmail ویب کمپوز' : 'Gmail Web Compose'}</span>
                  </button>

                  {/* Tier 2 Safe mailto: (no target="_blank") */}
                  <a
                    data-testid="handoff-email-link"
                    href={audit.escalation.mailtoUri}
                    onClick={(e) => {
                      e.preventDefault();
                      openMailtoSafe(audit.escalation.mailtoUri);
                    }}
                    className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isUrdu ? 'ای میل CCMS' : 'Email CCMS'}{' '}
                      <BdiNum>{audit.escalation.utility.email ?? PITC_QA_CC_EMAIL}</BdiNum>
                    </span>
                  </a>

                  {/* Tier 3 Copy Full Email */}
                  <button
                    type="button"
                    data-testid="handoff-copy-email-btn"
                    onClick={() => void handleCopyFullEmail()}
                    className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>{isUrdu ? 'مکمل ای میل کاپی کریں' : 'Copy Full Email'}</span>
                  </button>

                  {audit.escalation.smsUri && (
                    <a
                      data-testid="handoff-sms-link"
                      href={audit.escalation.smsUri}
                      onClick={(e) => {
                        if (detectDevicePlatform() === 'desktop') {
                          e.preventDefault();
                          setSmsModalOpen(true);
                        }
                      }}
                      className="hg-surface-alt inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
                    >
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isUrdu ? 'ایس ایم ایس' : 'SMS'}{' '}
                        <BdiNum>{audit.escalation.utility.smsShortcode}</BdiNum>
                      </span>
                    </a>
                  )}

                  {audit.escalation.whatsappUri && (
                    <a
                      data-testid="handoff-wa-link"
                      href={waHandoff.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        if (waHandoff.wasCapped) {
                          void copyTextToClipboard(waHandoff.fullText);
                        }
                      }}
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
                          'واٹس ایپ'
                        ) : (
                          'WhatsApp'
                        )}
                      </span>
                    </a>
                  )}
                </div>
              </div>

              {/* Group B: Print & Copy Packet */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide hg-muted">
                  {isUrdu ? 'پرنٹ اور کاپی پیکیٹ' : 'Print & Copy Packet'}
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                  <button
                    type="button"
                    data-testid="toggle-print-preview-btn"
                    aria-pressed={showPrintPreview}
                    onClick={() => setShowPrintPreview((prev) => !prev)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold ${
                      showPrintPreview ? 'hg-accent border-transparent' : 'hg-surface-alt'
                    }`}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {showPrintPreview
                        ? isUrdu
                          ? 'A4 پیش نظارہ بند کریں'
                          : 'Exit A4 Preview'
                        : isUrdu
                          ? 'لائیو A4 پرنٹ پیش نظارہ'
                          : 'Live A4 Print Preview'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="hg-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    <span>{isUrdu ? 'A4 پرنٹ / PDF محفوظ کریں' : 'Print A4 Bilingual Packet'}</span>
                  </button>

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
              </div>

              <div className="hg-surface-alt rounded-xl border px-3.5 py-2.5 text-xs print:hidden">
                <span className="font-bold">
                  {isUrdu ? 'ای میل روٹنگ:' : 'PITC CCMS Routing:'}{' '}
                </span>
                <span>
                  {isUrdu ? 'بنیادی' : 'Primary'}: <BdiNum>{emailHandoff.to}</BdiNum> • CC:{' '}
                  <BdiNum>{emailHandoff.cc ?? PITC_QA_CC_EMAIL}</BdiNum>
                </span>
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

        {/* Bilingual A4 @media print SDO & Wafaqi Mohtasib Packet Preview (rendered outside no-print so @media print prints it) */}
        {audit.canUnlockEscalationPacket && (
          <article
            data-testid="bilingual-print-packet"
            className={`hg-wrap-anywhere rounded-2xl border-2 p-6 shadow-sm space-y-6 ${
              showPrintPreview
                ? 'mx-auto max-w-[210mm] bg-white text-black border-black shadow-2xl'
                : 'hg-surface'
            }`}
          >
            <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } }`}</style>

            {showPrintPreview && (
              <div
                data-testid="a4-preview-banner"
                className="no-print print:hidden flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black bg-slate-100 px-3 py-2 text-xs font-bold text-black"
              >
                <span>
                  {isUrdu
                    ? 'لائیو A4 پرنٹ پیش نظارہ (12mm حاشیہ، 2 صفحات، خالص سیاہ و سفید مہر)'
                    : 'Live A4 Portrait Print Preview (12mm margin, 2 pages, #000000-on-#FFFFFF Seal)'}
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isUrdu ? 'اب پرنٹ کریں' : 'Print Now'}</span>
                </button>
              </div>
            )}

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
                highContrast={sunlight || showPrintPreview}
              />
            </div>

            {/* Copy 1 — Bilingual Formal Application */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div dir="ltr" className="rounded-xl border p-4 space-y-2 text-xs leading-relaxed">
                <div className="font-bold uppercase">
                  Copy 1 — Application to Sub-Divisional Officer (SDO), {audit.utilityInfo.code}
                </div>
                <p className="text-[11px] font-semibold">
                  Citizen-Prepared Draft — Consumer Verification Required Before Submission
                </p>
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
                <p className="text-[11px] font-semibold">
                  شہری کا تیار کردہ مسودہ — جمع کرانے سے پہلے صارف کی تصدیق لازمی ہے
                </p>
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

            {/* Dedicated Copy 2 — Consumer Receipt: Diary No. & Receiving Stamp Box */}
            <div className="break-before-page print:break-before-page rounded-xl border-2 border-dashed border-current p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-extrabold">{t.sdoDiaryBoxTitle}</div>
                  <div className="text-xs">
                    {isUrdu ? (
                      <>
                        کاپی 2 — صارف کی رسید (ڈائری نمبر اور وصولی مہر) — شہری کا تیار کردہ مسودہ — جمع کرانے سے پہلے صارف کی تصدیق لازمی ہے —{' '}
                        <span dir="ltr">
                          Citizen-Prepared Draft — Consumer Verification Required Before Submission
                        </span>
                      </>
                    ) : (
                      <>
                        Copy 2 — Consumer Receipt (Diary No. &amp; Receiving Stamp) — Citizen-Prepared Draft — Consumer Verification Required Before Submission
                      </>
                    )}{' '}
                    • <BdiNum>{audit.sealCode}</BdiNum>
                  </div>
                </div>
                <IntegritySealGraphic
                  sealCode={audit.sealCode}
                  sroCode={NEPRA_DATA.meta.sro}
                  billingMonth={input.billingMonth}
                  highContrast={sunlight || showPrintPreview}
                />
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
      </div>

      {/* Separated Section Below: Saved Offline Vault (Day-14 Tracker + JSON Backup + Clear & Exit) */}
      <div
        data-testid="saved-offline-vault-section"
        className="no-print border-t-2 border-[var(--hg-border)] pt-6 space-y-6"
      >
        <section className="hg-surface rounded-2xl border-2 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FolderArchive className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-lg font-extrabold">
                  {isUrdu ? 'محفوظ آف لائن کیس والٹ' : 'Saved Offline Vault'}
                </h2>
              </div>
              <p className="text-xs hg-muted">
                {isUrdu
                  ? 'آپ کے کیسز صرف اس ڈیوائس پر آف لائن محفوظ رہتے ہیں — 14 روزہ CCMS تا وفاقی محتسب کاؤنٹ ڈاؤن، ڈائری اندراج، اور JSON بیک اپ۔'
                  : 'Stored locally on your device with zero server upload. Track Day-14 CCMS to Wafaqi Mohtasib escalation, log diary numbers, or export JSON backup.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="vault-export-btn"
                onClick={() => void handleExportClick()}
                className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isUrdu ? 'JSON بیک اپ' : 'Export JSON'}</span>
              </button>

              <label className="hg-surface-alt inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-bold">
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
                className="hg-danger-soft inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-xs font-bold"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isUrdu ? 'صاف کریں اور باہر نکلیں' : 'Clear & Exit'}</span>
              </button>
            </div>
          </div>

          {vaultMessage && (
            <p role="status" className="hg-accent-soft rounded-xl border p-3 text-xs font-semibold">
              {vaultMessage}
            </p>
          )}

          {vaultCases.length === 0 ? (
            <p className="hg-surface-alt rounded-xl border p-4 text-sm hg-muted">
              {isUrdu
                ? 'ابھی تک کوئی منظور شدہ کیس محفوظ نہیں ہے۔ مرحلہ 2 میں انسانی منظوری کے بعد کیس خودکار طور پر یہاں محفوظ ہو جائے گا۔'
                : 'No approved cases saved offline yet. Confirm Step 2 (Human Approval Gate) above to persist your first idempotent packet.'}
            </p>
          ) : (
            <div className="space-y-4">
              {vaultCases.map((rec) => {
                const effectiveRec: VaultCaseRecord = {
                  ...rec,
                  ...(localEscalation[rec.sealCode] ?? {})
                };
                const countdown = getEscalationCountdown(effectiveRec);
                const progressPct = Math.min(
                  100,
                  Math.round((countdown.daysElapsed / CCMS_MOHTASIB_WINDOW_DAYS) * 100)
                );
                const draft = draftLogs[rec.sealCode] ?? {
                  diaryNo: effectiveRec.diaryNo ?? '',
                  ccmsReferenceNo: effectiveRec.ccmsReferenceNo ?? ''
                };

                return (
                  <div
                    key={rec.sealCode}
                    className="hg-surface-alt rounded-xl border-2 p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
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
                        onClick={() => onLoadCase(effectiveRec)}
                        className="hg-accent min-h-[44px] rounded-lg px-4 py-2 text-xs font-bold"
                      >
                        {isUrdu ? 'کیس لوڈ کریں' : 'Load Case'}
                      </button>
                    </div>

                    {/* Day-14 CCMS -> Wafaqi Mohtasib Countdown & Progress Bar */}
                    <div className="hg-surface rounded-xl border p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 font-bold">
                          <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            {isUrdu
                              ? 'CCMS تا وفاقی محتسب 14 روزہ کاؤنٹ ڈاؤن'
                              : 'CCMS → Wafaqi Mohtasib 14-Day Window'}
                          </span>
                        </div>
                        <span
                          data-testid={`vault-countdown-${rec.sealCode}`}
                          className={`rounded-full border px-2.5 py-0.5 font-bold ${
                            countdown.isEligible
                              ? 'hg-danger-soft'
                              : countdown.hasFiled
                                ? 'hg-warn-soft'
                                : 'hg-surface-alt'
                          }`}
                        >
                          {!countdown.hasFiled ? (
                            isUrdu ? (
                              <>
                                جمع نہیں ہوئی (<BdiNum>{CCMS_MOHTASIB_WINDOW_DAYS}</BdiNum> دن کی کھڑکی)
                              </>
                            ) : (
                              <>
                                Not Filed (<BdiNum>{CCMS_MOHTASIB_WINDOW_DAYS}</BdiNum>-day clock)
                              </>
                            )
                          ) : countdown.isEligible ? (
                            isUrdu ? (
                              <>
                                وفاقی محتسب کے لیے اہل (<BdiNum>{countdown.daysElapsed}</BdiNum>/
                                <BdiNum>{countdown.windowDays}</BdiNum> دن)
                              </>
                            ) : (
                              <>
                                Wafaqi Mohtasib Eligible (<BdiNum>{countdown.daysElapsed}</BdiNum>/
                                <BdiNum>{countdown.windowDays}</BdiNum>d)
                              </>
                            )
                          ) : isUrdu ? (
                            <>
                              دن <BdiNum>{countdown.daysElapsed}</BdiNum>/
                              <BdiNum>{countdown.windowDays}</BdiNum> •{' '}
                              <BdiNum>{countdown.daysRemaining}</BdiNum> دن باقی
                            </>
                          ) : (
                            <>
                              Day <BdiNum>{countdown.daysElapsed}</BdiNum>/
                              <BdiNum>{countdown.windowDays}</BdiNum> •{' '}
                              <BdiNum>{countdown.daysRemaining}d</BdiNum> remaining
                            </>
                          )}
                        </span>
                      </div>

                      <div
                        role="progressbar"
                        aria-label="14-day CCMS to Wafaqi Mohtasib countdown"
                        aria-valuemin={0}
                        aria-valuemax={CCMS_MOHTASIB_WINDOW_DAYS}
                        aria-valuenow={Math.min(countdown.daysElapsed, CCMS_MOHTASIB_WINDOW_DAYS)}
                        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
                      >
                        <div
                          className={`h-full transition-all ${
                            countdown.isEligible ? 'bg-rose-600' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      {(effectiveRec.diaryNo || effectiveRec.ccmsReferenceNo) && (
                        <div className="flex flex-wrap gap-3 text-[11px] hg-muted">
                          {effectiveRec.diaryNo && (
                            <span>
                              {isUrdu ? 'ڈائری نمبر:' : 'Diary No.:'}{' '}
                              <BdiNum className="font-bold">{effectiveRec.diaryNo}</BdiNum>
                            </span>
                          )}
                          {effectiveRec.ccmsReferenceNo && (
                            <span>
                              {isUrdu ? 'CCMS ٹکٹ:' : 'CCMS Ticket:'}{' '}
                              <BdiNum className="font-bold">{effectiveRec.ccmsReferenceNo}</BdiNum>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Inline Diary / CCMS Filing Log */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
                        <input
                          type="text"
                          inputMode="text"
                          dir="ltr"
                          data-testid={`vault-diary-input-${rec.sealCode}`}
                          value={draft.diaryNo}
                          onChange={(e) =>
                            setDraftLogs((prev) => ({
                              ...prev,
                              [rec.sealCode]: { ...draft, diaryNo: e.target.value }
                            }))
                          }
                          placeholder={isUrdu ? 'SDO ڈائری نمبر' : 'SDO Diary No.'}
                          aria-label="SDO Diary Number"
                          className="hg-surface-alt min-h-[44px] rounded-lg border px-2.5 py-2 text-xs"
                        />
                        <input
                          type="text"
                          inputMode="text"
                          dir="ltr"
                          data-testid={`vault-ccms-input-${rec.sealCode}`}
                          value={draft.ccmsReferenceNo}
                          onChange={(e) =>
                            setDraftLogs((prev) => ({
                              ...prev,
                              [rec.sealCode]: { ...draft, ccmsReferenceNo: e.target.value }
                            }))
                          }
                          placeholder={isUrdu ? 'CCMS ٹکٹ نمبر' : 'CCMS Ticket No.'}
                          aria-label="CCMS Reference Number"
                          className="hg-surface-alt min-h-[44px] rounded-lg border px-2.5 py-2 text-xs"
                        />
                        <button
                          type="button"
                          data-testid={`vault-log-filing-${rec.sealCode}`}
                          onClick={() => void handleSaveInlineFiling(rec)}
                          className="hg-accent min-h-[44px] rounded-lg px-3 py-2 text-xs font-bold"
                        >
                          {isUrdu ? 'ڈائری / CCMS درج کریں' : 'Log Diary / CCMS'}
                        </button>
                      </div>
                    </div>

                    {/* Clickable Escalation Status Pills */}
                    <div className="flex flex-wrap items-center gap-2">
                      {VAULT_STATUSES.map((statusOption) => {
                        const active = rec.status === statusOption;
                        return (
                          <button
                            key={statusOption}
                            type="button"
                            data-testid={`vault-status-${rec.sealCode}-${statusOption}`}
                            onClick={() => void onUpdateCaseStatus(rec.sealCode, statusOption)}
                            className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                              active ? 'hg-accent' : 'hg-surface'
                            }`}
                          >
                            {isUrdu ? VAULT_STATUS_LABELS_UR[statusOption] : statusOption}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <SmsHandoffModal
        isOpen={smsModalOpen}
        utility={audit.utilityInfo.code}
        recipient={audit.escalation.utility.smsShortcode ?? '8118'}
        body={smsBody}
        locale={locale}
        onClose={() => setSmsModalOpen(false)}
      />
    </div>
  );
}
