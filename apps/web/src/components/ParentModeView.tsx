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
import { Mic, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import {
  isSpeechSynthesisSupported,
  isVoiceRecognitionSupported,
  speakAloud,
  startVoiceNumberCapture
} from '../lib/speech.js';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface ParentModeViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
  onChangeInput: (next: BillAuditInput) => void;
  onOpenCdd: () => void;
  onExitParentMode: () => void;
}

export function ParentModeView({
  locale,
  input,
  audit,
  onChangeInput,
  onOpenCdd,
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

  function speakParentVerdict(unitsOverride?: number) {
    const unitsToSay = unitsOverride ?? input.billedUnits;
    const expectedText = formatPaisaAsPkr(expectedPaisa);
    const msg = isUrdu
      ? `آپ کے ${unitsToSay} یونٹس کا قانونی بل ${expectedText} بنتا ہے۔ ${overchargePaisa > 0 ? `بل میں ${formatPaisaAsPkr(overchargePaisa)} زیادہ مانگے جا رہے ہیں۔` : 'بل کا حساب درست ہے۔'}`
      : `For ${unitsToSay} units, your legal bill is ${expectedText}. ${overchargePaisa > 0 ? `You were overcharged by ${formatPaisaAsPkr(overchargePaisa)}.` : 'Your tariff calculation matches.'}`;
    speakAloud(msg, isUrdu ? 'ur-PK' : 'en-US');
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
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold">
            {isUrdu ? 'والدین آسان موڈ (بڑے بٹن اور آواز)' : 'Simple Parent Mode (WCAG-AAA)'}
          </h2>
          <p className="text-sm hg-muted">
            {isUrdu
              ? 'صرف 3 آسان کارڈز — پڑھیں، سنیں یا بول کر یونٹ بتائیں۔'
              : '3 high-visibility cards with voice input and read-aloud.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onExitParentMode}
          className="hg-surface rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
        >
          {isUrdu ? 'مکمل موڈ پر واپس جائیں' : 'Exit Parent Mode'}
        </button>
      </div>

      {/* 3 Giant WCAG-AAA Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Card 1: Check My Bill */}
        <section className="hg-surface flex min-h-[260px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldCheck className="h-7 w-7" aria-hidden="true" />
              <h3>{t.parentCardCheckBill}</h3>
            </div>

            <div className="hg-accent-soft rounded-2xl border-2 p-4 space-y-1">
              <div className="text-sm font-bold">
                {isUrdu ? 'صحیح قانونی بل:' : 'Legal Expected Bill:'}
              </div>
              <div className="text-3xl font-black">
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
            onClick={() => speakParentVerdict()}
            disabled={!isSpeechSynthesisSupported()}
            className="hg-accent mt-4 flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl px-5 py-4 text-lg font-extrabold disabled:opacity-50"
          >
            <Volume2 className="h-6 w-6" aria-hidden="true" />
            <span>{t.voiceReadAloud}</span>
          </button>
        </section>

        {/* Card 2: Save 200-Unit Limit */}
        <section className="hg-surface flex min-h-[260px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              <h3>{t.parentCardSave200}</h3>
            </div>

            <div
              className={`rounded-2xl border-2 p-4 space-y-1 ${
                isOver200 ? 'hg-danger-soft' : 'hg-accent-soft'
              }`}
            >
              <div className="text-2xl font-black">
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
          </div>

          <button
            type="button"
            onClick={onOpenCdd}
            className="hg-surface-alt mt-4 flex min-h-[60px] w-full items-center justify-center rounded-2xl border-2 px-5 py-4 text-lg font-extrabold"
          >
            {isUrdu ? 'بجلی بچانے کا پلان دیکھیں' : 'Open Appliance Saver & CDD'}
          </button>
        </section>

        {/* Card 3: Speak Numbers */}
        <section className="hg-surface flex min-h-[260px] flex-col justify-between rounded-3xl border-4 p-6 shadow-sm">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <Mic className="h-7 w-7" aria-hidden="true" />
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

            {voiceNote && (
              <p className="hg-accent-soft rounded-xl border p-2.5 text-sm font-bold">
                {voiceNote}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleVoiceUnits}
            disabled={!isVoiceRecognitionSupported()}
            className="hg-accent mt-4 flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl px-5 py-4 text-lg font-extrabold disabled:opacity-50"
          >
            <Mic className="h-6 w-6" aria-hidden="true" />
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
        </section>
      </div>
    </div>
  );
}
