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
import { ArrowRight, Mic, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import { speakAloud, startVoiceNumberCapture } from '../lib/speech.js';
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
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const expectedPaisa = audit.comparison.expected.totalPayablePaisa;
  const overchargePaisa = audit.totalIdentifiedOverchargePaisa;
  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const isOver200 = audit.comparison.expected.normalizedUnits30d > protectedCap;

  function stepUnits(delta: number) {
    const nextUnits = Math.max(0, Math.round(input.billedUnits + delta));
    onChangeInput({
      ...input,
      billedUnits: nextUnits
    });
  }

  function speakParentVerdict(unitsOverride?: number) {
    const unitsToSay = unitsOverride ?? input.billedUnits;
    const expectedText = formatPaisaAsPkr(expectedPaisa);
    const msg = isUrdu
      ? `آپ کے ${unitsToSay} یونٹس کا قانونی بل ${expectedText} بنتا ہے۔ ${overchargePaisa > 0 ? `بل میں ${formatPaisaAsPkr(overchargePaisa)} زیادہ مانگے جا رہے ہیں۔` : 'بل کا حساب درست ہے۔'}`
      : `For ${unitsToSay} units, your legal bill is ${expectedText}. ${overchargePaisa > 0 ? `You were overcharged by ${formatPaisaAsPkr(overchargePaisa)}.` : 'Your tariff calculation matches.'}`;
    const ok = speakAloud(msg, isUrdu ? 'ur-PK' : 'en-US');
    if (!ok) {
      setVoiceNote(
        isUrdu
          ? 'اس براؤزر میں آواز سے پڑھنے کی سہولت دستیاب نہیں — اوپر اسکرین پر بل کی مکمل تفصیل دیکھیں۔'
          : 'Read-aloud voice output is unavailable in this browser; your full legal bill verdict is shown above.'
      );
    }
  }

  function handleVoiceUnits() {
    setListening(true);
    setVoiceNote(null);
    startVoiceNumberCapture({
      lang: isUrdu ? 'ur-PK' : 'en-US',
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
              ? `سنا گیا: "${transcript}" -> ${cleanUnits} یونٹ`
              : `Heard: "${transcript}" -> ${cleanUnits} units`
          );
          speakParentVerdict(cleanUnits);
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
    <div data-testid="parent-mode-view" className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold">
            {isUrdu ? 'والدین آسان موڈ (بڑے بٹن اور آواز)' : 'Simple Parent Mode (WCAG-AAA)'}
          </h2>
          <p className="text-sm hg-muted">
            {isUrdu
              ? 'صرف 3 آسان کارڈز — پڑھیں، سنیں، 10 یونٹ کم زیادہ کریں یا آواز سے بتائیں۔'
              : '3 high-visibility cards with -10/+10 stepper, voice input, and read-aloud.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onExitParentMode}
          className="hg-surface min-h-[48px] rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
        >
          {isUrdu ? 'مکمل موڈ پر واپس جائیں' : 'Exit Parent Mode'}
        </button>
      </div>

      {voiceNote && (
        <div
          role="status"
          data-testid="parent-voice-toast"
          className="hg-accent-soft rounded-2xl border-2 p-4 text-sm font-bold"
        >
          {voiceNote}
        </div>
      )}

      {/* 3 Giant WCAG-AAA Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Card 1: Check My Bill */}
        <section
          data-testid="parent-card-1"
          className="hg-surface flex min-h-[280px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldCheck className="h-7 w-7 shrink-0" aria-hidden="true" />
              <h3>{t.parentCardCheckBill}</h3>
            </div>

            <div className="hg-accent-soft rounded-2xl border-2 p-4 space-y-1">
              <div className="text-sm font-bold">
                {isUrdu ? 'صحیح قانونی بل:' : 'Legal Expected Bill:'}
              </div>
              <div data-testid="parent-expected-bill" className="text-3xl font-black">
                <PkrAmount paisa={expectedPaisa} />
              </div>
              {overchargePaisa > 0 && (
                <div className="pt-1 text-base font-extrabold">
                  {isUrdu ? 'زائد رقم: ' : 'Overcharge: '}
                  <PkrAmount paisa={overchargePaisa} />
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="parent-read-aloud-btn"
            onClick={() => speakParentVerdict()}
            className="hg-accent mt-4 flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl px-5 py-4 text-lg font-extrabold"
          >
            <Volume2 className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{t.voiceReadAloud}</span>
          </button>
        </section>

        {/* Card 2: Save 200-Unit Limit with -10 / +10 Stepper */}
        <section
          data-testid="parent-card-2"
          className="hg-surface flex min-h-[280px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldAlert className="h-7 w-7 shrink-0" aria-hidden="true" />
              <h3>{t.parentCardSave200}</h3>
            </div>

            <div
              data-testid="parent-verdict-box"
              className={`rounded-2xl border-2 p-4 space-y-1 ${
                isOver200 ? 'hg-danger-soft' : 'hg-accent-soft'
              }`}
            >
              <div data-testid="parent-normalized-units" className="text-2xl font-black">
                <BdiNum>{audit.comparison.expected.normalizedUnits30d} / 200</BdiNum>{' '}
                {isUrdu ? 'یونٹ' : 'Units'}
              </div>
              <p className="text-sm font-bold">
                {isOver200
                  ? isUrdu
                    ? 'خطرہ! 200 سے زیادہ یونٹ پر 6 ماہ کی رعایت ختم ہو جاتی ہے۔'
                    : 'Alert! Crossing 200 units removes Protected subsidy for 6 months.'
                  : isUrdu
                    ? 'شاباش! آپ 200 یونٹ کی محفوظ حد کے اندر ہیں۔'
                    : 'Safe! You are within the 200-unit Protected threshold.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                data-testid="parent-step-minus10"
                onClick={() => stepUnits(-10)}
                aria-label={isUrdu ? '10 یونٹ کم کریں' : 'Subtract 10 units'}
                className="hg-surface-alt flex min-h-[60px] items-center justify-center gap-1.5 rounded-2xl border-2 px-4 py-3 text-xl font-black"
              >
                <BdiNum>-10</BdiNum>
                <span className="text-sm">{isUrdu ? 'یونٹ' : 'u'}</span>
              </button>
              <button
                type="button"
                data-testid="parent-step-plus10"
                onClick={() => stepUnits(10)}
                aria-label={isUrdu ? '10 یونٹ بڑھائیں' : 'Add 10 units'}
                className="hg-surface-alt flex min-h-[60px] items-center justify-center gap-1.5 rounded-2xl border-2 px-4 py-3 text-xl font-black"
              >
                <BdiNum>+10</BdiNum>
                <span className="text-sm">{isUrdu ? 'یونٹ' : 'u'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            data-testid="parent-open-cdd-btn"
            onClick={onOpenCdd}
            className="hg-surface-alt mt-4 flex min-h-[60px] w-full items-center justify-center rounded-2xl border-2 px-5 py-4 text-lg font-extrabold"
          >
            {isUrdu ? 'بجلی بچانے کا پلان دیکھیں' : 'Open Appliance Saver & CDD'}
          </button>
        </section>

        {/* Card 3: Speak / Enter Numbers & Open Main Auditor */}
        <section
          data-testid="parent-card-3"
          className="hg-surface flex min-h-[280px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <Mic className="h-7 w-7 shrink-0" aria-hidden="true" />
              <h3>{t.parentCardSpeakNumbers}</h3>
            </div>

            <div>
              <label htmlFor="parent-units-input" className="mb-1 block text-sm font-bold">
                {isUrdu
                  ? 'بولیں: "دو سو آٹھ" یا لکھیں:'
                  : 'Say "do sau aath" / "208" or type:'}
              </label>
              <NumericInput
                id="parent-units-input"
                value={String(input.billedUnits)}
                onChangeValue={(val) =>
                  onChangeInput({ ...input, billedUnits: parseNumericInput(val) ?? 0 })
                }
                className="min-h-[56px] text-2xl font-black"
              />
            </div>

            <button
              type="button"
              data-testid="parent-mic-btn"
              onClick={handleVoiceUnits}
              className="hg-surface-alt flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl border-2 px-5 py-3 text-base font-extrabold"
            >
              <Mic className="h-5 w-5 shrink-0" aria-hidden="true" />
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
            className="hg-accent mt-4 flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-4 text-lg font-extrabold"
          >
            <span>{isUrdu ? 'مکمل آڈٹ تفصیل کھولیں' : 'Check Full Bill Audit'}</span>
            <ArrowRight className="h-5 w-5 shrink-0 rtl:scale-x-[-1]" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}
