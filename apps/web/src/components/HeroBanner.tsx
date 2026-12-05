import { Fragment } from 'react';
import { I18N_DICTIONARY, NEPRA_DATA, type SupportedLocale } from '@haqguard/core';
import { ArrowRight, CloudSun, ShieldCheck, Sparkles, WifiOff } from 'lucide-react';
import { BdiNum } from './Bdi.js';
import { HeroIllustration } from './HeroIllustration.js';

export interface HeroBannerProps {
  locale: SupportedLocale;
  onStartAudit?: () => void;
  onProtect200?: () => void;
  onLoadSample?: () => void;
}

function renderWithBdiNumbers(text: string) {
  const parts = text.split(/(\d+(?::\d+)?%?)/g);
  return parts.map((part, idx) =>
    /^\d+(?::\d+)?%?$/.test(part) ? (
      <BdiNum key={`num-${idx}`}>{part}</BdiNum>
    ) : (
      <Fragment key={`txt-${idx}`}>{part}</Fragment>
    )
  );
}

export function HeroBanner({
  locale,
  onStartAudit,
  onProtect200,
  onLoadSample
}: HeroBannerProps) {
  const t = I18N_DICTIONARY[locale];
  const isUrdu = locale === 'ur';
  const sroCode = NEPRA_DATA.meta.sro;
  const handleProtectClick = onProtect200 ?? onLoadSample;

  return (
    <section
      aria-labelledby="hg-hero-heading"
      data-testid="hero-banner"
      className="hg-hero-stage hg-bento-enter no-print rounded-3xl px-5 py-6 sm:px-7 sm:py-8"
    >
      <div className="hg-hero-aurora hg-aurora-drift" aria-hidden="true" />

      <div className="relative z-10 grid grid-cols-1 items-center gap-5 md:grid-cols-12 lg:gap-6">
        {/* Copy & 2 Primary CTAs */}
        <div className="flex flex-col items-start gap-3.5 text-start md:col-span-8">
          {/* Solar Amber Highlight Badge + Offline Core Pill */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="hg-hero-amber-badge inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className={isUrdu ? 'font-urdu-ui' : ''}>
                <BdiNum>{sroCode}</BdiNum> {t.heroSroVerifiedSuffix}
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-950/50 px-3 py-1 text-xs font-medium text-indigo-100">
              <WifiOff className="h-3.5 w-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
              <span className={isUrdu ? 'font-urdu-ui' : ''}>{t.heroBadgeOffline}</span>
            </span>
          </div>

          <div className="space-y-1.5">
            <h1
              id="hg-hero-heading"
              className={
                isUrdu
                  ? 'font-urdu-display text-xl font-bold text-white sm:text-2xl lg:text-3xl'
                  : 'text-xl font-extrabold tracking-tight text-white sm:text-2xl lg:text-3xl'
              }
            >
              {t.heroTitle}
            </h1>
            <p
              className={
                isUrdu
                  ? 'font-urdu-ui max-w-2xl text-sm text-slate-200 sm:text-base'
                  : 'max-w-2xl text-xs leading-relaxed text-slate-200 sm:text-sm'
              }
            >
              {renderWithBdiNumbers(t.heroSubtitle)}
            </p>
          </div>

          {/* 2 Unmistakable Primary CTAs */}
          <div className="flex flex-wrap items-center gap-3 pt-0.5">
            <button
              type="button"
              data-testid="hero-check-bill-btn"
              onClick={onStartAudit}
              className={`hg-hero-cta-primary hg-sheen-sweep inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-transform active:scale-[0.98] ${
                isUrdu ? 'font-urdu-ui' : ''
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.heroPrimaryCta}</span>
              <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="hero-protect-200-btn"
              onClick={handleProtectClick}
              className={`hg-hero-cta-secondary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${
                isUrdu ? 'font-urdu-ui' : ''
              }`}
            >
              <CloudSun className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{renderWithBdiNumbers(t.heroSecondaryCta)}</span>
              <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>

          {/* Compact Trust Strip */}
          <div
            className={`hg-hero-trust-strip flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border px-3.5 py-2 text-xs font-medium ${
              isUrdu ? 'font-urdu-ui' : ''
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <BdiNum className="font-semibold">{sroCode}</BdiNum>
            </span>
            <span aria-hidden="true" className="text-indigo-400/60">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BdiNum className="font-semibold">100%</BdiNum>
              <span>{t.heroOfflineCoreTag}</span>
            </span>
            <span aria-hidden="true" className="text-indigo-400/60">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BdiNum className="font-semibold">CSM 2025</BdiNum>
              <span>{t.heroCsmReadyTag}</span>
            </span>
            <span aria-hidden="true" className="hidden text-indigo-400/60 sm:inline">
              ·
            </span>
            <span className="text-slate-300">{t.heroQuickAuditHint}</span>
          </div>
        </div>

        {/* Bespoke Geometric Hero Artwork (visible on md+ to keep mobile workspace above the fold) */}
        <div className="hidden md:block md:col-span-4">
          <HeroIllustration className="mx-auto max-w-[230px] lg:max-w-[250px]" />
        </div>
      </div>
    </section>
  );
}
