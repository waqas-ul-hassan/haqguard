import { useState } from 'react';
import {
  I18N_DICTIONARY,
  NEPRA_DATA,
  formatPaisaAsPkr,
  parseNumericInput,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale
} from '@haqguard/core';
import { ArrowRight, Mic, Phone, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import {
  speakAloud,
  startVoiceNumberCapture,
  triggerSpeechUnsupportedFallback
} from '../lib/speech.js';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface ParentModeViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
  onChangeInput: (next: BillAuditInput) => void;
  onOpenCdd: () => void;
  onOpenAuditor: () => void;
  onExitParentMode: () => void;
}

export function ParentModeView({
  locale,
  input,
  audit,
  onChangeInput,
  onOpenCdd,
  onOpenAuditor,
  onExitParentMode
}: ParentModeViewProps) {
  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'ur-PK' | 'en-US'>(isUrdu ? 'ur-PK' : 'en-US');
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const expectedPaisa = audit.comparison.expected.totalPayablePaisa;
  const overchargePaisa = audit.totalIdentifiedOverchargePaisa;
  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const isOver200 = audit.comparison.expected.normalizedUnits30d > protectedCap;
  const helpline = audit.utilityInfo.smsShortcode === '8118' ? '8118' : '118';
  const helplines = Array.from(new Set(['118', '8118', '8119', helpline].filter(Boolean)));

  function stepUnits(delta: number) {
    const nextUnits = Math.max(0, Math.round(input.billedUnits + delta));
    onChangeInput({
      ...input,
      billedUnits: nextUnits
    });
  }

  function speakParentVerdict(unitsOverride?: number, langOverride?: 'ur-PK' | 'en-US') {
    const unitsToSay = unitsOverride ?? input.billedUnits;
    const activeLang = langOverride ?? voiceLang;
    const speakUrdu = activeLang === 'ur-PK';
    const expectedText = formatPaisaAsPkr(expectedPaisa);
    const msg = speakUrdu
      ? `آپ کے ${unitsToSay} یونٹس کا قانونی بل ${expectedText} بنتا ہے۔ ${overchargePaisa > 0 ? `بل میں ${formatPaisaAsPkr(overchargePaisa)} زیادہ مانگے جا رہے ہیں۔` : 'بل کا حساب درست ہے۔'}`
      : `For ${unitsToSay} units, your legal bill is ${expectedText}. ${overchargePaisa > 0 ? `You were overcharged by ${formatPaisaAsPkr(overchargePaisa)}.` : 'Your tariff calculation matches.'}`;
    const ok = speakAloud(msg, activeLang, {
      onFallbackToast: (fallbackMsg) => setVoiceNote(fallbackMsg)
    });
    if (!ok) {
      const fallbackMsg = triggerSpeechUnsupportedFallback(activeLang, 'synthesis', (m) =>
        setVoiceNote(m)
      );
      setVoiceNote(fallbackMsg);
    }
  }

  function handleVoiceUnits() {
    setListening(true);
    setVoiceNote(null);
    startVoiceNumberCapture({
      lang: voiceLang,
      onResult: (transcript, parsed) => {
        if (parsed !== null) {
          const cleanUnits = Math.max(0, Math.round(parsed));
          onChangeInput({
            ...input,
            billedUnits: cleanUnits,
            extractionSource: 'voice'
          });
          setVoiceNote(
            isUrdu
              ? `سنا گیا: "${transcript}" ← ${cleanUnits} یونٹ`
              : `Heard: "${transcript}" -> ${cleanUnits} units`
          );
          speakParentVerdict(cleanUnits, voiceLang);
        } else {
          setVoiceNote(
            isUrdu
              ? `"${transcript}" سے نمبر واضح نہیں ہوا، نیچے نمبر لکھیں۔`
              : `Could not detect a number in "${transcript}". Please type below.`
          );
        }
      },
      onError: (err) => setVoiceNote(err),
      onEnd: () => setListening(false)
    });
  }

  return (
    <div
      data-testid="parent-mode-view"
      className={`space-y-6 text-start text-[#0F172A] ${isUrdu ? 'font-urdu-ui' : ''}`}
    >
      {/* WCAG-AAA Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border-2 border-[#312E81] bg-white p-5 shadow-sm">
        <div className="space-y-1">
          <h2
            className={`text-[24px] font-black leading-snug text-[#0F172A] ${
              isUrdu ? 'font-urdu-display' : ''
            }`}
          >
            {isUrdu ? 'والدین آسان موڈ (بڑے بٹن اور آواز)' : 'Simple Parent Mode (WCAG-AAA)'}
          </h2>
          <p className="text-[18px] font-semibold text-[#1E293B]">
            {isUrdu ? (
              <>
                صرف <BdiNum>3</BdiNum> آسان کارڈز — پڑھیں، سنیں، <BdiNum>10</BdiNum> یونٹ کم زیادہ کریں یا آواز سے بتائیں۔
              </>
            ) : (
              <>
                <BdiNum>3</BdiNum> high-contrast cards with <BdiNum>-10</BdiNum>/<BdiNum>+10</BdiNum>{' '}
                stepper, voice input, and read-aloud.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* 1-tap ur-PK / en-US voice language toggle */}
          <div
            role="group"
            aria-label={isUrdu ? 'آواز کی زبان' : 'Voice language'}
            className="inline-flex rounded-2xl border-2 border-[#312E81] bg-[#F8FAFC] p-1"
          >
            <button
              type="button"
              onClick={() => setVoiceLang('ur-PK')}
              className={`h-16 min-h-[60px] rounded-xl px-4 py-2 text-[18px] font-extrabold transition ${
                voiceLang === 'ur-PK'
                  ? 'bg-[#3730A3] text-white'
                  : 'bg-transparent text-[#0F172A] hover:bg-[#EEF2FF]'
              }`}
            >
              <BdiNum>ur-PK</BdiNum> اردو
            </button>
            <button
              type="button"
              onClick={() => setVoiceLang('en-US')}
              className={`h-16 min-h-[60px] rounded-xl px-4 py-2 text-[18px] font-extrabold transition ${
                voiceLang === 'en-US'
                  ? 'bg-[#3730A3] text-white'
                  : 'bg-transparent text-[#0F172A] hover:bg-[#EEF2FF]'
              }`}
            >
              <BdiNum>en-US</BdiNum> EN
            </button>
          </div>

          <button
            type="button"
            onClick={onExitParentMode}
            className="h-16 min-h-[60px] rounded-2xl border-2 border-[#0F172A] bg-white px-5 py-3 text-[18px] font-extrabold text-[#0F172A] hover:bg-[#F1F5F9]"
          >
            {isUrdu ? 'مکمل موڈ پر واپس جائیں' : 'Exit Parent Mode'}
          </button>
        </div>
      </div>

      {voiceNote && (
        <div
          role="status"
          data-testid="parent-voice-toast"
          className="rounded-2xl border-2 border-[#3730A3] bg-[#EEF2FF] p-5 text-[18px] font-extrabold text-[#1E1B4B]"
        >
          {voiceNote}
        </div>
      )}

      {/* Exactly 3 Giant WCAG-AAA Cards (>=7:1 contrast, >=18px body, >=22px titles, min-h-[64px] buttons) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Card 1: Check My Bill */}
        <section
          data-testid="parent-card-1"
          className="flex min-h-[340px] flex-col justify-between rounded-3xl border-4 border-[#312E81] bg-white p-6 text-[#0F172A] shadow-sm"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-8 w-8 shrink-0 text-[#3730A3]" aria-hidden="true" />
              <h3
                className={`text-[22px] font-black leading-snug text-[#0F172A] ${
                  isUrdu ? 'font-urdu-display' : ''
                }`}
              >
                {t.parentCardCheckBill}
              </h3>
            </div>

            <div className="space-y-2 rounded-2xl border-2 border-[#3730A3] bg-[#EEF2FF] p-4 text-[#1E1B4B]">
              <div className="text-[18px] font-extrabold">
                {isUrdu ? 'صحیح قانونی بل:' : 'Legal Expected Bill:'}
              </div>
              <div
                data-testid="parent-expected-bill"
                className="text-[32px] font-black leading-tight text-[#0F172A]"
              >
                <PkrAmount paisa={expectedPaisa} />
              </div>
              {overchargePaisa > 0 && (
                <div className="rounded-xl border-2 border-[#9F1239] bg-[#FFF1F2] px-3 py-2 text-[18px] font-black text-[#881337]">
                  {isUrdu ? 'زائد رقم: ' : 'Overcharge: '}
                  <PkrAmount paisa={overchargePaisa} />
                </div>
              )}
            </div>

            <div className="space-y-1 rounded-2xl border-2 border-[#CBD5E1] bg-[#F8FAFC] p-3 text-[18px] font-bold text-[#0F172A]">
              <div>
                {isUrdu ? 'ریفرنس نمبر: ' : 'Ref No: '}
                <BdiNum className="font-black">{input.referenceNumber || '—'}</BdiNum>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="h-5 w-5 shrink-0 text-[#3730A3]" aria-hidden="true" />
                <span>{isUrdu ? 'ہیلپ لائن: ' : 'Helpline: '}</span>
                <BdiNum className="font-black">
                  {helplines.join(' / ')}
                </BdiNum>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="parent-read-aloud-btn"
            onClick={() => speakParentVerdict()}
            className="mt-5 flex h-16 min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl bg-[#3730A3] px-5 py-4 text-[19px] font-black text-white transition hover:bg-[#4F46E5]"
          >
            <Volume2 className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{t.voiceReadAloud}</span>
          </button>
        </section>

        {/* Card 2: Save 200-Unit Limit with -10 / +10 Stepper */}
        <section
          data-testid="parent-card-2"
          className="flex min-h-[340px] flex-col justify-between rounded-3xl border-4 border-[#312E81] bg-white p-6 text-[#0F172A] shadow-sm"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <ShieldAlert
                className={`h-8 w-8 shrink-0 ${isOver200 ? 'text-[#9F1239]' : 'text-[#3730A3]'}`}
                aria-hidden="true"
              />
              <h3
                className={`text-[22px] font-black leading-snug text-[#0F172A] ${
                  isUrdu ? 'font-urdu-display' : ''
                }`}
              >
                {t.parentCardSave200}
              </h3>
            </div>

            <div
              data-testid="parent-verdict-box"
              className={`space-y-2 rounded-2xl border-2 p-4 ${
                isOver200
                  ? 'border-[#9F1239] bg-[#FFF1F2] text-[#881337]'
                  : 'border-[#3730A3] bg-[#EEF2FF] text-[#1E1B4B]'
              }`}
            >
              <div data-testid="parent-normalized-units" className="text-[26px] font-black text-[#0F172A]">
                <BdiNum>{audit.comparison.expected.normalizedUnits30d} / 200</BdiNum>{' '}
                <span>{isUrdu ? 'kWh یونٹ' : 'kWh Units'}</span>
              </div>
              <p className="text-[18px] font-extrabold leading-relaxed">
                {isOver200 ? (
                  isUrdu ? (
                    <>
                      خطرہ! <BdiNum>200</BdiNum> سے زیادہ یونٹ پر <BdiNum>6</BdiNum> ماہ کی رعایت ختم ہو جاتی ہے۔
                    </>
                  ) : (
                    <>
                      Alert! Crossing <BdiNum>200 kWh</BdiNum> removes Protected subsidy for{' '}
                      <BdiNum>6</BdiNum> months.
                    </>
                  )
                ) : isUrdu ? (
                  <>
                    شاباش! آپ <BdiNum>200</BdiNum> یونٹ کی محفوظ حد کے اندر ہیں۔
                  </>
                ) : (
                  <>
                    Safe! You are within the <BdiNum>200 kWh</BdiNum> Protected threshold.
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                data-testid="parent-step-minus10"
                onClick={() => stepUnits(-10)}
                aria-label={isUrdu ? '10 یونٹ کم کریں' : 'Subtract 10 units'}
                className="flex h-16 min-h-[60px] items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#F8FAFC] px-4 py-3 text-[22px] font-black text-[#0F172A] hover:bg-[#E2E8F0]"
              >
                <BdiNum>-10</BdiNum>
                <span className="text-[18px] font-extrabold">{isUrdu ? 'یونٹ' : 'kWh'}</span>
              </button>
              <button
                type="button"
                data-testid="parent-step-plus10"
                onClick={() => stepUnits(10)}
                aria-label={isUrdu ? '10 یونٹ بڑھائیں' : 'Add 10 units'}
                className="flex h-16 min-h-[60px] items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#F8FAFC] px-4 py-3 text-[22px] font-black text-[#0F172A] hover:bg-[#E2E8F0]"
              >
                <BdiNum>+10</BdiNum>
                <span className="text-[18px] font-extrabold">{isUrdu ? 'یونٹ' : 'kWh'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            data-testid="parent-open-cdd-btn"
            onClick={onOpenCdd}
            className="mt-5 flex h-16 min-h-[60px] w-full items-center justify-center rounded-2xl border-2 border-[#312E81] bg-[#EEF2FF] px-5 py-4 text-[18px] font-black text-[#1E1B4B] hover:bg-[#E0E7FF]"
          >
            {isUrdu ? 'بجلی بچانے کا پلان دیکھیں' : 'Open Appliance Saver & CDD'}
          </button>
        </section>

        {/* Card 3: Speak / Enter Numbers & Open Main Auditor */}
        <section
          data-testid="parent-card-3"
          className="flex min-h-[340px] flex-col justify-between rounded-3xl border-4 border-[#312E81] bg-white p-6 text-[#0F172A] shadow-sm"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Mic className="h-8 w-8 shrink-0 text-[#3730A3]" aria-hidden="true" />
              <h3
                className={`text-[22px] font-black leading-snug text-[#0F172A] ${
                  isUrdu ? 'font-urdu-display' : ''
                }`}
              >
                {t.parentCardSpeakNumbers}
              </h3>
            </div>

            <div>
              <label
                htmlFor="parent-units-input"
                className="mb-2 block text-[18px] font-extrabold text-[#0F172A]"
              >
                {isUrdu ? (
                  <>
                    بولیں: "دو سو آٹھ" یا <BdiNum>kWh</BdiNum> لکھیں:
                  </>
                ) : (
                  <>
                    Say "do sau aath" / "<BdiNum>208</BdiNum>" or type <BdiNum>kWh</BdiNum>:
                  </>
                )}
              </label>
              <NumericInput
                id="parent-units-input"
                value={String(input.billedUnits)}
                onChangeValue={(val) =>
                  onChangeInput({ ...input, billedUnits: parseNumericInput(val) ?? 0 })
                }
                className="min-h-[64px] border-2 border-[#0F172A] text-[24px] font-black text-[#0F172A]"
              />
            </div>

            <button
              type="button"
              data-testid="parent-mic-btn"
              onClick={handleVoiceUnits}
              className="flex h-16 min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-[#78350F] bg-[#FFFBEB] px-5 py-3 text-[18px] font-black text-[#78350F] hover:bg-[#FEF3C7]"
            >
              <Mic className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>
                {listening
                  ? isUrdu
                    ? 'سن رہا ہوں...'
                    : 'Listening...'
                  : isUrdu
                    ? 'مائیک دبائیں اور یونٹ بولیں'
                    : 'Tap Mic & Speak Units'}
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="parent-open-auditor-btn"
            onClick={onOpenAuditor}
            className="mt-5 flex h-16 min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-[#3730A3] px-5 py-4 text-[19px] font-black text-white transition hover:bg-[#4F46E5]"
          >
            <span>{isUrdu ? 'مکمل آڈٹ تفصیل کھولیں' : 'Check Full Bill Audit'}</span>
            <ArrowRight className="h-6 w-6 shrink-0 rtl:rotate-180" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}
