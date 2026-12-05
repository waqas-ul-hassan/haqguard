import type { SupportedLocale } from '@haqguard/core';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { BdiNum } from './Bdi.js';

export interface TourStepMeta {
  id: number;
  themeEn: string;
  themeUr: string;
  titleEn: string;
  titleUr: string;
  bodyEn: string;
  bodyUr: string;
}

export const JUDGE_TOUR_STEPS: readonly TourStepMeta[] = [
  {
    id: 0,
    themeEn: 'Theme 01 • Jugaad 2.0',
    themeUr: 'تھیم 01 • جگاڑ 2.0',
    titleEn: 'CSM 6.1.1.1 Pro-Rata >30-Day Trap (Zero-AI Offline)',
    titleUr: '35 دن کا پرو ریٹا جال (آف لائن زیرو-اے آئی)',
    bodyEn:
      'LESCO billed 218 units over 35 days + Rs 35 PTV Fee. HaqGuard normalizes 218 * 30 / 35 = 186.9u offline, restoring Protected slab & catching the abolished PTV fee.',
    bodyUr:
      'لیسکو نے 35 دن میں 218 یونٹ اور غیر قانونی PTV فیس لگائی۔ حق گارڈ نے آف لائن 186.9 یونٹ ثابت کر کے پروٹیکٹڈ تحفظ بحال کیا۔'
  },
  {
    id: 1,
    themeEn: 'Theme 02 • Agentic AI for Humanity',
    themeUr: 'تھیم 02 • ایجنٹک اے آئی',
    titleEn: 'Evidence-Gated Anti-Abuse Lock & 2nd Meter ROI',
    titleUr: 'غلط شکایت روک تھام اور دوسرے میٹر کا ROI',
    bodyEn:
      'When wall meter matches the bill and days <= 30, the Human Approval Gate LOCKS false complaints and routes citizens to Event Break-Even + 2nd Legal Meter ROI.',
    bodyUr:
      'جب دیوار میٹر اور بل درست ہوں تو ایجنٹ غلط شکایت بند کر کے ایونٹ بریک ایون اور دوسرے قانونی میٹر کا راستہ دکھاتا ہے۔'
  },
  {
    id: 2,
    themeEn: 'Theme 01 + 02 • Zero Hardware',
    themeUr: 'تھیم 01 + 02 • بغیر ہارڈویئر',
    titleEn: 'Weather-Adjusted CDD Shield & 6-Mo Penalty SVG',
    titleUr: 'موسمی CDD پیش گوئی اور 6 ماہ نقصان چارٹ',
    bodyEn:
      'Fuses 1 mid-month meter check with Cooling Degree Days (T_avg - 26), exposes the Rs 23.5k+ 6-month cliff, and cuts AC/Iron hours to stay <= 200u.',
    bodyUr:
      'درمیانی ماہ کی 1 ریڈنگ اور CDD درجہ حرارت سے 200 یونٹ حد کا تحفظ، 6 ماہ نقصان چارٹ اور اے سی/استری بچت سمیولیٹر۔'
  },
  {
    id: 3,
    themeEn: 'Theme 03 • Inclusion & Accessibility',
    themeUr: 'تھیم 03 • شمولیت و رسائی',
    titleEn: 'Simple Parent Mode (والدین موڈ) + Urdu Voice',
    titleUr: 'والدین آسان موڈ اور اردو آواز',
    bodyEn:
      '3 giant WCAG-AAA cards with ur-PK / en-US Web Speech input ("do sau aath" -> 208), voice read-aloud, and 21:1 Sunlight High-Contrast Mode.',
    bodyUr:
      '3 بڑے کارڈز، اردو/انگریزی آواز سے یونٹ اندراج اور نتائج سننے کی سہولت، نیز 21:1 دھوپ موڈ۔'
  }
];

interface JudgeTourBannerProps {
  stepIndex: number;
  locale: SupportedLocale;
  onSelectStep: (idx: number) => void;
  onClose: () => void;
}

export function JudgeTourBanner({
  stepIndex,
  locale,
  onSelectStep,
  onClose
}: JudgeTourBannerProps) {
  const isUrdu = locale === 'ur';
  const step = JUDGE_TOUR_STEPS[stepIndex] ?? JUDGE_TOUR_STEPS[0]!;

  return (
    <aside
      aria-label="60-Second SOFTCOM'27 Judge Tour"
      className="hg-accent-soft no-print rounded-2xl border-2 p-4 shadow-sm space-y-3 text-start"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Compass className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="hg-accent rounded-full px-2.5 py-0.5 text-xs font-extrabold">
            <BdiNum>{stepIndex + 1} / {JUDGE_TOUR_STEPS.length}</BdiNum>
          </span>
          <span className="text-xs font-bold">
            {isUrdu ? step.themeUr : step.themeEn}
          </span>
        </div>

        <button
          type="button"
          data-testid="tour-close-btn"
          onClick={onClose}
          className="hg-surface inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isUrdu ? 'بند کریں' : 'Exit Tour'}</span>
        </button>
      </div>

      <div>
        <h3 className="text-base font-extrabold">
          {isUrdu ? step.titleUr : step.titleEn}
        </h3>
        <p className="text-xs leading-relaxed opacity-90">
          {isUrdu ? step.bodyUr : step.bodyEn}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {JUDGE_TOUR_STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              data-testid={`tour-step-${s.id + 1}`}
              onClick={() => onSelectStep(s.id)}
              className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 py-1 text-xs font-bold ${
                s.id === stepIndex ? 'hg-accent' : 'hg-surface'
              }`}
            >
              <BdiNum>{s.id + 1}</BdiNum>
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            data-testid="tour-prev-btn"
            disabled={stepIndex === 0}
            onClick={() => onSelectStep(stepIndex - 1)}
            className="hg-surface inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
            <span>{isUrdu ? 'پچھلا' : 'Back'}</span>
          </button>

          {stepIndex < JUDGE_TOUR_STEPS.length - 1 ? (
            <button
              type="button"
              data-testid="tour-next-btn"
              onClick={() => onSelectStep(stepIndex + 1)}
              className="hg-accent inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold"
            >
              <span>{isUrdu ? 'اگلا مرحلہ' : 'Next'}</span>
              <ChevronRight className="h-3.5 w-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="tour-finish-btn"
              onClick={onClose}
              className="hg-accent min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-bold"
            >
              {isUrdu ? 'ٹور مکمل' : 'Finish Tour'}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
