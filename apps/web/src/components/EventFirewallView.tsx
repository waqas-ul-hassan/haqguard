import { useMemo, useState } from 'react';
import {
  evaluateEventBreakEvenAndSecondMeterRoi,
  parseNumericInput,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SupportedLocale
} from '@haqguard/core';
import { GitFork, Lock, ShieldCheck, Split, TrendingDown } from 'lucide-react';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface EventFirewallViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
}

export function EventFirewallView({ locale, input, audit }: EventFirewallViewProps) {
  const isUrdu = locale === 'ur';

  const [typicalUnits, setTypicalUnits] = useState('185');
  const [eventSpikeUnits, setEventSpikeUnits] = useState('45');
  const [backupCostPkr, setBackupCostPkr] = useState('4000');
  const [combinedUnits, setCombinedUnits] = useState('320');
  const [secondMeterCostPkr, setSecondMeterCostPkr] = useState('32000');

  const roi = useMemo(
    () =>
      evaluateEventBreakEvenAndSecondMeterRoi({
        utility: input.utility,
        sanctionedLoadKw: input.sanctionedLoadKw,
        isFiler: input.isFiler,
        typicalMonthlyUnits: Math.max(100, Math.min(200, Math.round(parseNumericInput(typicalUnits) ?? 185))),
        eventSpikeUnits: Math.max(1, Math.round(parseNumericInput(eventSpikeUnits) ?? 45)),
        backupCostPaisa: Math.max(0, Math.round((parseNumericInput(backupCostPkr) ?? 4000) * 100)),
        combinedMonthlyUnits: Math.max(120, Math.round(parseNumericInput(combinedUnits) ?? 320)),
        secondMeterConnectionCostPaisa: Math.max(
          500_000,
          Math.round((parseNumericInput(secondMeterCostPkr) ?? 32000) * 100)
        )
      }),
    [
      input.utility,
      input.sanctionedLoadKw,
      input.isFiler,
      typicalUnits,
      eventSpikeUnits,
      backupCostPkr,
      combinedUnits,
      secondMeterCostPkr
    ]
  );

  return (
    <div className="space-y-6 text-start">
      {/* Rule 7 Gate Status */}
      <section
        className={`rounded-2xl border-2 p-5 shadow-sm ${
          audit.complaintGate.complaintLocked ? 'hg-warn-soft' : 'hg-accent-soft'
        }`}
      >
        <div className="flex items-start gap-3">
          {audit.complaintGate.complaintLocked ? (
            <Lock className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          )}
          <div className="space-y-1">
            <h2 className="text-lg font-bold">
              {isUrdu ? audit.complaintGate.titleUr : audit.complaintGate.titleEn}
            </h2>
            <p className="text-sm">
              {isUrdu ? audit.complaintGate.guidanceUr : audit.complaintGate.guidanceEn}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Event 200-Unit Break-Even Firewall */}
        <section className="hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-5 w-5" aria-hidden="true" />
            <h3 className="text-lg font-bold">
              {isUrdu
                ? 'تقریب / ایونٹ 200 یونٹ بریک ایون فائروال'
                : 'Event 200-Unit Break-Even Firewall'}
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="fw-typical" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'معمول کے یونٹس (<=200)' : 'Typical Units (<=200)'}
              </label>
              <NumericInput id="fw-typical" integerOnly value={typicalUnits} onChangeValue={setTypicalUnits} />
            </div>
            <div>
              <label htmlFor="fw-spike" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'ایونٹ اضافی یونٹس' : 'Event Spike Units'}
              </label>
              <NumericInput id="fw-spike" integerOnly value={eventSpikeUnits} onChangeValue={setEventSpikeUnits} />
            </div>
            <div>
              <label htmlFor="fw-backup" className="mb-1 block text-xs font-bold">
                {isUrdu ? '2 دن متبادل لاگت (Rs)' : '2-Day Backup Cost (PKR)'}
              </label>
              <NumericInput id="fw-backup" integerOnly value={backupCostPkr} onChangeValue={setBackupCostPkr} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="hg-danger-soft rounded-xl border-2 p-4">
              <div className="text-xs font-bold">
                {isUrdu ? '6 ماہ کا غیر محفوظ نقصان' : '6-Month Unprotected Cliff Loss'}
              </div>
              <div data-testid="fw-cliff-loss" className="mt-1 text-2xl font-extrabold">
                <PkrAmount paisa={roi.sixMonthCliffPenaltyPaisa} />
              </div>
            </div>

            <div className="hg-accent-soft rounded-xl border-2 p-4">
              <div className="text-xs font-bold">
                {isUrdu ? 'بیک اپ سے خالص بچت' : 'Net Break-Even Savings'}
              </div>
              <div data-testid="fw-net-savings" className="mt-1 text-2xl font-extrabold">
                <PkrAmount paisa={roi.netBreakEvenSavingsPaisa} />
              </div>
              <div className="mt-1 text-xs font-semibold">
                {isUrdu ? 'متبادل لاگت: ' : 'vs Backup: '}
                <PkrAmount paisa={roi.backupEventCostPaisa} />
              </div>
            </div>
          </div>

          <p className="hg-surface-alt rounded-xl border p-3 text-xs font-medium">
            {isUrdu ? roi.powerSmartDay30AdvisoryUr : roi.powerSmartDay30AdvisoryEn}
          </p>
        </section>

        {/* 2nd Legal Meter ROI */}
        <section className="hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="flex items-center gap-2">
            <Split className="h-5 w-5" aria-hidden="true" />
            <h3 className="text-lg font-bold">
              {isUrdu ? 'دوسرے قانونی میٹر کا منافع (ROI)' : '2nd Legal Meter ROI Calculator'}
            </h3>
          </div>

          <p className="text-xs hg-muted">
            {isUrdu ? 'قانونی بنیاد: ' : 'Legal Basis: '}
            <BdiNum>
              {isUrdu ? 'پاور ڈویژن وضاحت (جون 2025) اور CSM 2.8.2' : roi.secondMeter.legalBasis}
            </BdiNum>{' '}
            —{' '}
            {isUrdu
              ? 'علیحدہ داخلی راستہ، کچن یا علیحدہ سرکٹ ہونے پر دوسرا میٹر قانونی طور پر جائز ہے۔'
              : 'Permitted for separate entrance, kitchen, or independent household circuit.'}
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="roi-combined" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'گھر کے کل ماہانہ یونٹس' : 'Combined Monthly Units'}
              </label>
              <NumericInput id="roi-combined" integerOnly value={combinedUnits} onChangeValue={setCombinedUnits} />
            </div>
            <div>
              <label htmlFor="roi-conn" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'نئے میٹر ڈیمانڈ نوٹس لاگت (Rs)' : '2nd Meter Connection Cost (PKR)'}
              </label>
              <NumericInput
                id="roi-conn"
                integerOnly
                value={secondMeterCostPkr}
                onChangeValue={setSecondMeterCostPkr}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="hg-surface-alt rounded-xl border p-3">
              <div className="text-xs opacity-75">
                {isUrdu ? '1 میٹر کا ماہانہ بل' : 'Single Meter / Month'}
              </div>
              <div data-testid="roi-single-meter" className="mt-1 text-lg font-bold">
                <PkrAmount paisa={roi.secondMeter.singleMeterMonthlyPaisa} showDecimals />
              </div>
            </div>

            <div className="hg-accent-soft rounded-xl border-2 p-3">
              <div className="text-xs font-semibold">
                {isUrdu ? (
                  <>
                    2 قانونی میٹرز (
                    <BdiNum>
                      {roi.secondMeter.meterAUnits}u + {roi.secondMeter.meterBUnits}u
                    </BdiNum>
                    )
                  </>
                ) : (
                  <>
                    Two Legal Meters (
                    <BdiNum>
                      {roi.secondMeter.meterAUnits}u + {roi.secondMeter.meterBUnits}u
                    </BdiNum>
                    )
                  </>
                )}
              </div>
              <div data-testid="roi-two-meters" className="mt-1 text-lg font-extrabold">
                <PkrAmount paisa={roi.secondMeter.twoMetersMonthlyPaisa} showDecimals />
              </div>
            </div>
          </div>

          <div className="hg-accent-soft rounded-xl border-2 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <GitFork className="h-4 w-4" aria-hidden="true" />
                <span>{isUrdu ? 'ماہانہ و سالانہ بچت' : 'Monthly & Annual Savings'}</span>
              </div>
              <div className="text-xl font-extrabold">
                <span data-testid="roi-monthly-savings">
                  <PkrAmount paisa={roi.secondMeter.monthlySavingsPaisa} showDecimals />
                </span>{' '}
                / {isUrdu ? 'ماہ' : 'mo'} (
                <span data-testid="roi-annual-savings">
                  <PkrAmount paisa={roi.secondMeter.annualSavingsPaisa} showDecimals />
                </span>{' '}
                / {isUrdu ? 'سال' : 'yr'})
              </div>
            </div>

            <div className="text-end">
              <div className="text-xs font-semibold">
                {isUrdu ? 'لاگت واپسی (Payback)' : 'Payback Period'}
              </div>
              <div data-testid="roi-payback" className="text-xl font-extrabold">
                <BdiNum>
                  {roi.secondMeter.paybackMonths !== null
                    ? `${roi.secondMeter.paybackMonths} ${isUrdu ? 'ماہ' : 'months'}`
                    : isUrdu
                      ? 'ناممکن'
                      : 'N/A'}
                </BdiNum>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
