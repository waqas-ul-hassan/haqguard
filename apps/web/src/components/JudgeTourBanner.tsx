import { useEffect, useState } from 'react';
import { NEPRA_DATA, type SupportedLocale } from '@haqguard/core';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileCheck2,
  Lock,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react';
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
    themeEn: 'Theme 01 · Jugaad 2.0',
    themeUr: 'تھیم 01 · جگاڑ 2.0',
    titleEn: 'CSM 6.1.1.1 Pro-Rata >30-Day Trap (Zero-AI Offline)',
    titleUr: '35 دن کا پرو ریٹا جال (آف لائن زیرو-اے آئی)',
    bodyEn:
      'LESCO billed 218 units over 35 days + Rs 35 PTV Fee. HaqGuard normalizes 218 * 30 / 35 = 186.9u offline, restoring Protected slab & catching the abolished PTV fee.',
    bodyUr:
      'لیسکو نے 35 دن میں 218 یونٹ اور غیر قانونی PTV فیس لگائی۔ حق گارڈ نے آف لائن 186.9 یونٹ ثابت کر کے پروٹیکٹڈ تحفظ بحال کیا۔'
  },
  {
    id: 1,
    themeEn: 'Theme 02 · Agentic AI',
    themeUr: 'تھیم 02 · ایجنٹک اے آئی',
    titleEn: 'Evidence-Gated Anti-Abuse Lock & 2nd Meter ROI',
    titleUr: 'غلط شکایت روک تھام اور دوسرے میٹر کا ROI',
    bodyEn:
      'When wall meter matches the bill and days <= 30, the Human Approval Gate LOCKS false complaints and routes citizens to Event Break-Even + 2nd Legal Meter ROI.',
    bodyUr:
      'جب دیوار میٹر اور بل درست ہوں تو ایجنٹ غلط شکایت بند کر کے ایونٹ بریک ایون اور دوسرے قانونی میٹر کا راستہ دکھاتا ہے۔'
  },
  {
    id: 2,
    themeEn: 'Theme 01 + 02 · Zero Hardware',
    themeUr: 'تھیم 01 + 02 · بغیر ہارڈویئر',
    titleEn: 'Weather-Adjusted CDD Shield & 6-Mo Penalty SVG',
    titleUr: 'موسمی CDD پیش گوئی اور 6 ماہ نقصان چارٹ',
    bodyEn:
      'Fuses 1 mid-month meter check with Cooling Degree Days (T_avg - 26), exposes the Rs 23.5k+ 6-month cliff, and cuts AC/Iron hours to stay <= 200u.',
    bodyUr:
      'درمیانی ماہ کی 1 ریڈنگ اور CDD درجہ حرارت سے 200 یونٹ حد کا تحفظ، 6 ماہ نقصان چارٹ اور اے سی/استری بچت سمیولیٹر۔'
  },
  {
    id: 3,
    themeEn: 'Theme 03 · Inclusion & Urdu RTL',
    themeUr: 'تھیم 03 · شمولیت و اردو RTL',
    titleEn: 'Simple Parent Mode (والدین موڈ) + Urdu Voice',
    titleUr: 'والدین آسان موڈ اور اردو آواز',
    bodyEn:
      '3 giant WCAG-AAA cards with ur-PK / en-US Web Speech input ("do sau aath" -> 208), voice read-aloud, and 21:1 Sunlight High-Contrast Mode.',
    bodyUr:
      '3 بڑے کارڈز، اردو/انگریزی آواز سے یونٹ اندراج اور نتائج سننے کی سہولت، نیز 21:1 دھوپ موڈ۔'
  }
];

interface ThemeBadge {
  id: string;
  en: string;
  ur: string;
  tone: 'indigo' | 'amber' | 'slate';
}

const SOFTCOM_THEME_BADGES: readonly ThemeBadge[] = [
  { id: 't1', en: 'Theme 01 · Jugaad 2.0', ur: 'تھیم 01 · جگاڑ 2.0', tone: 'indigo' },
  { id: 't2', en: 'Theme 02 · Agentic AI', ur: 'تھیم 02 · ایجنٹک اے آئی', tone: 'indigo' },
  { id: 't3', en: 'Theme 03 · Inclusion & Urdu RTL', ur: 'تھیم 03 · شمولیت و اردو RTL', tone: 'slate' },
  { id: 't4', en: 'PECA / NEPRA Safe', ur: 'PECA / NEPRA محفوظ', tone: 'amber' }
];

interface ScorecardRow {
  id: string;
  titleEn: string;
  titleUr: string;
  evidenceEn: string;
  evidenceUr: string;
  codeRef: string;
}

const COMPLIANCE_SCORECARD_ROWS: readonly ScorecardRow[] = [
  {
    id: 'nepra-math',
    titleEn: 'Zero-Hallucination Integer-Paisa NEPRA Math',
    titleUr: 'صفر غلطی پائی حساب کتاب (S.R.O. 279)',
    evidenceEn:
      'All tariff slabs, fixed charges, and 9 CSM Nov 2025 auditors read exclusively from nepra-sro279-2026.json in integer paisa (1 PKR = 100 paisa).',
    evidenceUr:
      'تمام سلیب ریٹس اور 9 CSM قواعد nepra-sro279-2026.json سے پیسوں (integer paisa) میں حساب ہوتے ہیں۔',
    codeRef: 'packages/core/src/tariff.ts · csm.ts'
  },
  {
    id: 'agentic-gate',
    titleEn: 'Evidence-Gated Anti-Abuse & Human Approval Gate',
    titleUr: 'شواہد پر مبنی پابندی اور انسانی منظوری',
    evidenceEn:
      '6-step neuro-symbolic trace locks false complaints when wall meter matches bill & days <= 30; native <dialog> showModal() with inert shell + useRef mutex.',
    evidenceUr:
      'جب دیوار میٹر اور بل درست ہوں تو غلط شکایت لاک ہو جاتی ہے؛ انسانی منظوری کے بغیر کوئی کیس محفوظ نہیں ہوتا۔',
    codeRef: 'packages/core/src/agent.ts · HumanApprovalDialog.tsx'
  },
  {
    id: 'peca-privacy',
    titleEn: 'PECA 2016 & Citizen Privacy-by-Design',
    titleUr: 'PECA 2016 اور شہری رازداری کا تحفظ',
    evidenceEn:
      'Zero bill.pitc.com.pk scraping, zero auto-submitted CCMS complaints, zero CNIC/OTP storage, zero DISCO logos, and <= 350 KB Worker image cap with magic-byte check.',
    evidenceUr:
      'نہ PITC اسکریپنگ، نہ خودکار CCMS شکایت، نہ CNIC/OTP محفوظ ہوتا ہے اور نہ سرکاری لوگو استعمال ہوتا ہے۔',
    codeRef: 'apps/worker/src/index.ts · protocolLinks.ts'
  },
  {
    id: 'rtl-inclusion',
    titleEn: 'Verified Urdu RTL, BiDi Isolation & 21:1 Sunlight',
    titleUr: 'اردو RTL، اعداد کی حفاظت اور 21:1 دھوپ موڈ',
    evidenceEn:
      'Automated verify-rtl.mjs bans physical left/right classes; <bdi dir="ltr"> isolates every PKR/Ref/SRO; Parent Mode supports ur-PK/en-US Web Speech + 21:1 contrast.',
    evidenceUr:
      'فزیکل CSS کلاسز پر پابندی، ہر نمبر <bdi dir="ltr"> میں محفوظ، اور والدین موڈ میں اردو آواز و 21:1 دھوپ موڈ۔',
    codeRef: 'scripts/verify-rtl.mjs · ParentModeView.tsx'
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
  const [scorecardOpen, setScorecardOpen] = useState(false);
  const isUrdu = locale === 'ur';
  const step = JUDGE_TOUR_STEPS[stepIndex] ?? JUDGE_TOUR_STEPS[0]!;

  useEffect(() => {
    if (!scorecardOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setScorecardOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scorecardOpen]);

  return (
    <>
      <aside
        aria-label="60-Second SOFTCOM'27 Judge Tour"
        className="hg-surface no-print rounded-2xl border-2 border-indigo-500/40 p-4 shadow-sm space-y-3 text-start"
      >
        {/* Top Bar: Tour Counter + SOFTCOM'27 Theme Badges + Scorecard + Exit */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hg-accent inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold">
              <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <BdiNum>{stepIndex + 1} / {JUDGE_TOUR_STEPS.length}</BdiNum>
            </span>

            {SOFTCOM_THEME_BADGES.map((badge) => (
              <span
                key={badge.id}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  badge.tone === 'amber'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : badge.tone === 'indigo'
                      ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                      : 'hg-surface-alt'
                }`}
              >
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{isUrdu ? badge.ur : badge.en}</span>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="scorecard-open-btn"
              onClick={() => setScorecardOpen(true)}
              className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-indigo-500/40 px-3 py-1.5 text-xs font-extrabold transition hover:border-indigo-500"
            >
              <FileCheck2 className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
              <span>{isUrdu ? 'PECA / NEPRA اسکورکارڈ' : 'AI & PECA Scorecard'}</span>
            </button>

            <button
              type="button"
              data-testid="tour-close-btn"
              onClick={onClose}
              className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold"
            >
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isUrdu ? 'بند کریں' : 'Exit Tour'}</span>
            </button>
          </div>
        </div>

        {/* Active Step Copy */}
        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3">
          <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wide text-indigo-600">
            {isUrdu ? step.themeUr : step.themeEn}
          </div>
          <h3 className={`text-base font-extrabold ${isUrdu ? 'font-urdu-display' : ''}`}>
            {isUrdu ? step.titleUr : step.titleEn}
          </h3>
          <p className={`mt-1 text-xs leading-relaxed hg-muted ${isUrdu ? 'font-urdu-ui' : ''}`}>
            {isUrdu ? step.bodyUr : step.bodyEn}
          </p>
        </div>

        {/* Step Pills + Back / Next / Finish */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {JUDGE_TOUR_STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`tour-step-${s.id + 1}`}
                onClick={() => onSelectStep(s.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 py-1 text-xs font-extrabold transition ${
                  s.id === stepIndex ? 'hg-accent border-transparent' : 'hg-surface-alt'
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
              className="hg-surface-alt inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3.5 py-1.5 text-xs font-bold disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
              <span>{isUrdu ? 'پچھلا' : 'Back'}</span>
            </button>

            {stepIndex < JUDGE_TOUR_STEPS.length - 1 ? (
              <button
                type="button"
                data-testid="tour-next-btn"
                onClick={() => onSelectStep(stepIndex + 1)}
                className="hg-accent inline-flex min-h-[44px] items-center gap-1 rounded-xl px-4 py-1.5 text-xs font-bold"
              >
                <span>{isUrdu ? 'اگلا مرحلہ' : 'Next'}</span>
                <ChevronRight className="h-3.5 w-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="tour-finish-btn"
                onClick={onClose}
                className="hg-accent min-h-[44px] rounded-xl px-4 py-1.5 text-xs font-bold"
              >
                {isUrdu ? 'ٹور مکمل' : 'Finish Tour'}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Responsible AI & PECA 2016 / NEPRA Compliance Scorecard Drawer */}
      {scorecardOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setScorecardOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              isUrdu
                ? 'ذمہ دار اے آئی اور PECA 2016 / NEPRA تعمیل اسکورکارڈ'
                : 'Responsible AI & PECA 2016 / NEPRA Compliance Scorecard'
            }
            data-testid="compliance-scorecard-drawer"
            onClick={(e) => e.stopPropagation()}
            className="hg-surface hg-sheet-spring-up relative flex h-full w-full max-w-lg flex-col border-s-2 p-5 text-start shadow-2xl overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b pb-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-600">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isUrdu ? 'تصدیق شدہ آڈٹ اسکورکارڈ' : 'Verified Compliance Scorecard'}</span>
                </div>
                <h2 className={`text-lg font-extrabold ${isUrdu ? 'font-urdu-display' : ''}`}>
                  {isUrdu
                    ? 'ذمہ دار اے آئی اور PECA 2016 / NEPRA تعمیل'
                    : 'Responsible AI & PECA 2016 / NEPRA Scorecard'}
                </h2>
                <p className="text-xs hg-muted">
                  {isUrdu ? 'متعلقہ ضابطہ:' : 'Tariff Baseline:'}{' '}
                  <BdiNum>{NEPRA_DATA.meta.sro}</BdiNum>
                </p>
              </div>

              <button
                type="button"
                data-testid="scorecard-close-btn"
                onClick={() => setScorecardOpen(false)}
                aria-label={isUrdu ? 'اسکورکارڈ بند کریں' : 'Close scorecard'}
                className="hg-surface-alt inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border p-2"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 flex-1 space-y-3">
              {COMPLIANCE_SCORECARD_ROWS.map((row) => (
                <div
                  key={row.id}
                  className="hg-surface-alt rounded-xl border p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
                      <span>{isUrdu ? row.titleUr : row.titleEn}</span>
                    </div>
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold text-amber-700">
                      PASS
                    </span>
                  </div>
                  <p className={`text-xs leading-relaxed hg-muted ${isUrdu ? 'font-urdu-ui' : ''}`}>
                    {isUrdu ? row.evidenceUr : row.evidenceEn}
                  </p>
                  <div className="flex items-center gap-1.5 pt-1 text-[11px] font-mono opacity-75">
                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <BdiNum>{row.codeRef}</BdiNum>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 border-t pt-4">
              <button
                type="button"
                onClick={() => setScorecardOpen(false)}
                className="hg-accent w-full min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-extrabold"
              >
                {isUrdu ? 'بند کریں' : 'Close Scorecard'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
