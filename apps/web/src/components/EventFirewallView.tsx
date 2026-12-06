import { useMemo, useState } from 'react';
import {
  EVENT_FIREWALL_PRESETS,
  SECOND_METER_REGULATION,
  calculateSecondMeterPayback,
  computeSixMonthProtectedCliff,
  evaluateEventBreakEvenAndSecondMeterRoi,
  formatPaisaAsPkr,
  parseNumericInput,
  type BillAuditInput,
  type HaqGuardAuditResult,
  type SecondMeterPaybackInput,
  type SupportedLocale
} from '@haqguard/core';
import { CheckSquare, ChevronDown, GitFork, Lock, Scale, ShieldCheck, Split, TrendingDown } from 'lucide-react';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface EventFirewallViewProps {
  locale: SupportedLocale;
  input: BillAuditInput;
  audit: HaqGuardAuditResult;
}

type FirewallSubtab = 'event' | 'second_meter' | 'both';

export function EventFirewallView({ locale, input, audit }: EventFirewallViewProps) {
  const isUrdu = locale === 'ur';

  const [activeSubtab, setActiveSubtab] = useState<FirewallSubtab>('event');
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [typicalUnits, setTypicalUnits] = useState('185');
  const [eventSpikeUnits, setEventSpikeUnits] = useState('45');
  const [backupCostPkr, setBackupCostPkr] = useState('4000');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [combinedUnits, setCombinedUnits] = useState('320');
  const [secondMeterCostPkr, setSecondMeterCostPkr] = useState('32000');
  const [urgentFeeTier, setUrgentFeeTier] =
    useState<NonNullable<SecondMeterPaybackInput['urgentFeeTier']>>('none');
  const [eligibilityChecks, setEligibilityChecks] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const rule of SECOND_METER_REGULATION.statutoryEligibilityRules) {
      init[rule.id] = false;
    }
    return init;
  });

  const typicalNum = Math.max(100, Math.min(200, Math.round(parseNumericInput(typicalUnits) ?? 185)));
  const spikeNum = Math.max(1, Math.round(parseNumericInput(eventSpikeUnits) ?? 45));
  const backupPaisa = Math.max(0, Math.round((parseNumericInput(backupCostPkr) ?? 4000) * 100));
  const combinedNum = Math.max(120, Math.round(parseNumericInput(combinedUnits) ?? 320));
  const connCostPaisa = Math.max(
    500_000,
    Math.round((parseNumericInput(secondMeterCostPkr) ?? 32000) * 100)
  );

  const roi = useMemo(
    () =>
      evaluateEventBreakEvenAndSecondMeterRoi({
        utility: input.utility,
        sanctionedLoadKw: input.sanctionedLoadKw,
        isFiler: input.isFiler,
        typicalMonthlyUnits: typicalNum,
        eventSpikeUnits: spikeNum,
        backupCostPaisa: backupPaisa,
        combinedMonthlyUnits: combinedNum,
        secondMeterConnectionCostPaisa: connCostPaisa
      }),
    [
      input.utility,
      input.sanctionedLoadKw,
      input.isFiler,
      typicalNum,
      spikeNum,
      backupPaisa,
      combinedNum,
      connCostPaisa
    ]
  );

  const cliffBreakdown = useMemo(
    () =>
      computeSixMonthProtectedCliff({
        utility: input.utility,
        sanctionedLoadKw: input.sanctionedLoadKw,
        typicalMonthlyUnits: typicalNum,
        spikeMonthUnits: Math.max(201, typicalNum + spikeNum),
        isFiler: input.isFiler
      }),
    [input.utility, input.sanctionedLoadKw, typicalNum, spikeNum, input.isFiler]
  );

  const payback24m = useMemo(
    () =>
      calculateSecondMeterPayback({
        utility: input.utility,
        combinedMonthlyUnits: combinedNum,
        sanctionedLoadKw: input.sanctionedLoadKw,
        connectionCostPaisa: connCostPaisa,
        urgentFeeTier,
        isFiler: input.isFiler,
        months: 24
      }),
    [input.utility, combinedNum, input.sanctionedLoadKw, connCostPaisa, urgentFeeTier, input.isFiler]
  );

  const checkedRulesCount = Object.values(eligibilityChecks).filter(Boolean).length;
  const maxBarPaisa = Math.max(1, roi.sixMonthCliffPenaltyPaisa, roi.backupEventCostPaisa);
  const backupBarPct = Math.round((roi.backupEventCostPaisa / maxBarPaisa) * 100);
  const cliffBarPct = Math.round((roi.sixMonthCliffPenaltyPaisa / maxBarPaisa) * 100);
  const hasBackupCost = roi.backupEventCostPaisa > 0;
  const ratioStr = hasBackupCost
    ? (roi.sixMonthCliffPenaltyPaisa / roi.backupEventCostPaisa).toFixed(1)
    : '0.0';
  const netRoiPct = hasBackupCost
    ? Math.round((roi.netBreakEvenSavingsPaisa / roi.backupEventCostPaisa) * 100)
    : 0;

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

      {/* Clean 2-Tab Toggle (+ Show Both) keeping both panels mounted in DOM */}
      <div
        data-testid="firewall-subtabs"
        role="tablist"
        aria-label={isUrdu ? 'فائروال اور دوسرے میٹر ٹولز' : 'Event Firewall & 2nd Meter Tools'}
        className="hg-surface flex flex-wrap gap-2 rounded-2xl border-2 p-2 shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubtab === 'event'}
          data-testid="firewall-subtab-event"
          onClick={() => setActiveSubtab('event')}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm ${
            activeSubtab === 'event' ? 'hg-accent' : 'hg-surface-alt hover:border-indigo-500'
          }`}
        >
          <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isUrdu ? (
              <>
                تقریب <BdiNum>200</BdiNum>-یونٹ بریک ایون
              </>
            ) : (
              <>
                Event <BdiNum>200</BdiNum>-Unit Break-Even
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubtab === 'second_meter'}
          data-testid="firewall-subtab-second-meter"
          onClick={() => setActiveSubtab('second_meter')}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm ${
            activeSubtab === 'second_meter' ? 'hg-accent' : 'hg-surface-alt hover:border-indigo-500'
          }`}
        >
          <Split className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isUrdu ? (
              <>
                دوسرے قانونی میٹر منافع (<BdiNum>CSM 2.8.2</BdiNum>)
              </>
            ) : (
              <>
                2nd Legal Meter ROI (<BdiNum>CSM 2.8.2</BdiNum>)
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubtab === 'both'}
          data-testid="firewall-subtab-both"
          onClick={() => setActiveSubtab('both')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm ${
            activeSubtab === 'both' ? 'hg-accent' : 'hg-surface-alt hover:border-indigo-500'
          }`}
        >
          <Scale className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isUrdu ? 'دونوں دکھائیں' : 'Show Both'}</span>
        </button>
      </div>

      <div className={activeSubtab === 'both' ? 'grid grid-cols-1 gap-6 lg:grid-cols-12' : 'space-y-6'}>
        {/* Event 200-Unit Break-Even Firewall */}
        <section
          data-testid="firewall-event-panel"
          className={
            activeSubtab === 'second_meter'
              ? 'hidden'
              : `hg-surface space-y-5 rounded-2xl border-2 p-5 sm:p-6 shadow-sm ${
                  activeSubtab === 'both' ? 'lg:col-span-6' : ''
                }`
          }
        >
          <div className="flex items-center gap-2">
            <TrendingDown className="h-5 w-5 text-indigo-600" aria-hidden="true" />
            <h3 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  تقریب / ایونٹ <BdiNum>200</BdiNum> یونٹ بریک ایون فائروال
                </>
              ) : (
                <>
                  Event <BdiNum>200</BdiNum>-Unit Break-Even Firewall
                </>
              )}
            </h3>
          </div>

          {/* 1-Tap EVENT_FIREWALL_PRESETS */}
          <div className="flex flex-wrap gap-2" role="group" aria-label={isUrdu ? 'تقریب کے نمونے' : 'Event Presets'}>
            {EVENT_FIREWALL_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`fw-preset-${preset.id}`}
                  onClick={() => {
                    setActivePresetId(preset.id);
                    setTypicalUnits(String(preset.input.typicalMonthlyUnits ?? 180));
                    setEventSpikeUnits(String(preset.input.eventSpikeUnits ?? 60));
                    setBackupCostPkr(String(Math.round((preset.input.backupCostPaisa ?? 400_000) / 100)));
                  }}
                  className={`min-h-[44px] rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                    isActive
                      ? 'hg-accent border-transparent'
                      : 'hg-surface-alt hover:border-indigo-400'
                  }`}
                >
                  {isUrdu ? preset.labelUr : preset.labelEn}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="fw-typical" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    معمول کے یونٹس (<BdiNum>&lt;=200</BdiNum>)
                  </>
                ) : (
                  <>
                    Typical Units (<BdiNum>&lt;=200</BdiNum>)
                  </>
                )}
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
                {isUrdu ? (
                  <>
                    <BdiNum>2</BdiNum> دن متبادل لاگت (<BdiNum>Rs</BdiNum>)
                  </>
                ) : (
                  <>
                    <BdiNum>2</BdiNum>-Day Backup Cost (<BdiNum>PKR</BdiNum>)
                  </>
                )}
              </label>
              <NumericInput id="fw-backup" integerOnly value={backupCostPkr} onChangeValue={setBackupCostPkr} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="hg-danger-soft rounded-xl border-2 p-4">
              <div className="text-xs font-bold">
                {isUrdu
                  ? '7 بلوں کا مجموعی اثر (حد تجاوز + 6 ماہ لاک ان)'
                  : '7-Bill Impact (Breach + 6-Month Lock-In)'}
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

          {/* Visual 2-Day Backup vs 6-Month Cliff-Loss Proportional Bar Card */}
          <div className="hg-surface-alt rounded-xl border p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>
                {isUrdu ? '2 دن بیک اپ بمقابلہ 6 ماہ کلف نقصان' : '2-Day Backup vs 6-Month Cliff Loss'}
              </span>
              <span data-testid="fw-roi-ratio-badge" className="hg-accent-soft rounded-full border px-2.5 py-0.5">
                {isUrdu ? (
                  <>
                    <BdiNum>{ratioStr}x</BdiNum> بچت بمقابلہ لاگت تناسب (<BdiNum>{netRoiPct}%</BdiNum> خالص منافع)
                  </>
                ) : (
                  <>
                    <BdiNum>{ratioStr}x</BdiNum> Savings-to-Cost Ratio (<BdiNum>{netRoiPct}%</BdiNum> Net ROI)
                  </>
                )}
              </span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div>
                <div className="mb-0.5 flex justify-between font-semibold">
                  <span>{isUrdu ? '2 دن کا بیک اپ' : '2-Day Backup'}</span>
                  <PkrAmount paisa={roi.backupEventCostPaisa} />
                </div>
                <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${Math.max(4, backupBarPct)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="mb-0.5 flex justify-between font-semibold">
                  <span>{isUrdu ? '6 ماہ پروٹیکٹڈ نقصان' : '6-Month Cliff Loss'}</span>
                  <PkrAmount paisa={roi.sixMonthCliffPenaltyPaisa} />
                </div>
                <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${Math.max(4, cliffBarPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 6-Pill M1-M6 Strip */}
          <div data-testid="fw-m1-m6-strip" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {cliffBreakdown.months.map((m) => (
              <div
                key={m.month}
                className="hg-danger-soft rounded-xl border px-2 py-2 text-center text-xs"
              >
                <div className="font-extrabold">
                  <BdiNum>M{m.month}</BdiNum>
                </div>
                <div className="mt-0.5 font-bold">
                  +<PkrAmount paisa={m.deltaPaisa} />
                </div>
              </div>
            ))}
          </div>

          <p className="hg-surface-alt rounded-xl border p-3 text-xs font-medium">
            {isUrdu ? roi.powerSmartDay30AdvisoryUr : roi.powerSmartDay30AdvisoryEn}
          </p>
        </section>

        {/* 2nd Legal Meter ROI (CSM 2.8.2) */}
        <section
          data-testid="firewall-second-meter-panel"
          className={
            activeSubtab === 'event'
              ? 'hidden'
              : `hg-surface space-y-5 rounded-2xl border-2 p-5 sm:p-6 shadow-sm ${
                  activeSubtab === 'both' ? 'lg:col-span-6' : ''
                }`
          }
        >
          <div className="flex items-center gap-2">
            <Split className="h-5 w-5" aria-hidden="true" />
            <h3 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  دوسرے قانونی میٹر کا منافع (<BdiNum>ROI</BdiNum>)
                </>
              ) : (
                <>
                  <BdiNum>2nd</BdiNum> Legal Meter ROI Calculator
                </>
              )}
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="roi-combined" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'گھر کے کل ماہانہ یونٹس' : 'Combined Monthly Units'}
              </label>
              <NumericInput id="roi-combined" integerOnly value={combinedUnits} onChangeValue={setCombinedUnits} />
            </div>
            <div>
              <label htmlFor="roi-conn" className="mb-1 block text-xs font-bold">
                {isUrdu ? (
                  <>
                    معیاری ڈیمانڈ نوٹس (<BdiNum>PKR</BdiNum>)
                  </>
                ) : (
                  <>
                    Standard Demand Notice (<BdiNum>PKR</BdiNum>)
                  </>
                )}
              </label>
              <NumericInput
                id="roi-conn"
                integerOnly
                value={secondMeterCostPkr}
                onChangeValue={setSecondMeterCostPkr}
              />
            </div>
            <div>
              <label htmlFor="roi-urgent-tier" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'اختیاری ارجنٹ سرچارج' : 'Optional Urgent Surcharge'}
              </label>
              <select
                id="roi-urgent-tier"
                value={urgentFeeTier}
                onChange={(e) =>
                  setUrgentFeeTier(e.target.value as NonNullable<SecondMeterPaybackInput['urgentFeeTier']>)
                }
                className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-2.5 py-2 text-xs font-semibold"
              >
                <option value="none">
                  {isUrdu
                    ? `معیاری (${formatPaisaAsPkr(0, false)})`
                    : `Standard (${formatPaisaAsPkr(0, false)})`}
                </option>
                <option value="single_phase_15k">
                  {isUrdu
                    ? `اختیاری +${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase, false)} ارجنٹ سرچارج (1-فیز)`
                    : `Optional +${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase, false)} Urgent Surcharge (1-Phase)`}
                </option>
                <option value="three_phase_30k">
                  {isUrdu
                    ? `اختیاری +${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.threePhase, false)} ارجنٹ سرچارج (3-فیز)`
                    : `Optional +${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.threePhase, false)} Urgent Surcharge (3-Phase)`}
                </option>
              </select>
            </div>
          </div>

          <div
            data-testid="roi-cost-breakdown"
            className="hg-surface-alt grid grid-cols-1 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-3"
          >
            <div className="flex items-center justify-between gap-2 sm:block">
              <div className="hg-muted font-semibold">
                {isUrdu ? 'معیاری ڈیمانڈ نوٹس' : 'Standard Demand Notice'}
              </div>
              <div className="font-bold">
                <PkrAmount paisa={payback24m.connectionCostPaisa} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 sm:block">
              <div className="hg-muted font-semibold">
                {isUrdu ? 'اختیاری ارجنٹ سرچارج' : 'Optional Urgent Surcharge'}
              </div>
              <div className="font-bold">
                <PkrAmount paisa={payback24m.urgentFeePaisa} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 sm:block">
              <div className="hg-muted font-semibold">
                {isUrdu ? 'کل ابتدائی لاگت' : 'Total Upfront Cost'}
              </div>
              <div className="font-extrabold">
                <PkrAmount paisa={payback24m.totalUpfrontCostPaisa} />
              </div>
            </div>
          </div>

          {/* CSM 2.8.2(a) 5-Point Interactive Eligibility Checklist inside Collapsible Drawer (kept mounted in DOM) */}
          <div className="hg-surface-alt rounded-xl border p-3.5">
            <button
              type="button"
              data-testid="csm-282-checklist-toggle"
              aria-expanded={checklistOpen}
              aria-controls="csm-282-checklist-body"
              onClick={() => setChecklistOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-start text-xs font-bold"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckSquare className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
                <span>
                  {isUrdu ? (
                    <>
                      <BdiNum>CSM 2.8.2(a)</BdiNum> <BdiNum>5</BdiNum> نکاتی قانونی اہلیت چیک لسٹ
                    </>
                  ) : (
                    <>
                      <BdiNum>CSM 2.8.2(a)</BdiNum> <BdiNum>5</BdiNum>-Point Eligibility Checklist
                    </>
                  )}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-extrabold ${
                    checkedRulesCount === 5 ? 'hg-accent' : 'hg-warn-soft border'
                  }`}
                >
                  <BdiNum>{checkedRulesCount}/5</BdiNum>{' '}
                  {checkedRulesCount === 5
                    ? isUrdu
                      ? 'اہل'
                      : 'Eligible'
                    : isUrdu
                      ? 'نامکمل'
                      : 'Pending'}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    checklistOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>

            <div
              id="csm-282-checklist-body"
              className={checklistOpen ? 'mt-3 space-y-2.5 border-t pt-3' : 'hidden'}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SECOND_METER_REGULATION.statutoryEligibilityRules.map((rule) => (
                  <label
                    key={rule.id}
                    className="hg-surface flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(eligibilityChecks[rule.id])}
                      onChange={(e) =>
                        setEligibilityChecks((prev) => ({ ...prev, [rule.id]: e.target.checked }))
                      }
                    />
                    <span>
                      {!isUrdu && rule.id === 'affidavit_stamp_50'
                        ? `${formatPaisaAsPkr(SECOND_METER_REGULATION.affidavitStampDutyPaisa, false)} Non-Judicial Stamp Paper Affidavit`
                        : isUrdu
                          ? rule.titleUr
                          : rule.titleEn}{' '}
                      <span className="opacity-70">
                        (<BdiNum>{rule.clause}</BdiNum>)
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] hg-muted">
                {isUrdu
                  ? SECOND_METER_REGULATION.affidavitRequirementUr
                  : SECOND_METER_REGULATION.affidavitRequirementEn}{' '}
                •{' '}
                {isUrdu
                  ? SECOND_METER_REGULATION.touExceptionUr
                  : SECOND_METER_REGULATION.touExceptionEn}
              </p>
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
                    <BdiNum>2</BdiNum> قانونی میٹرز (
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
                  {payback24m.paybackMonths !== null
                    ? `${payback24m.paybackMonths} ${isUrdu ? 'ماہ' : 'months'}`
                    : isUrdu
                      ? 'ناممکن'
                      : 'N/A'}
                </BdiNum>
              </div>
            </div>
          </div>

          {/* 24-Month Payback Timeline SVG Chart */}
          <div className="hg-surface-alt rounded-xl border p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span>
                {isUrdu ? '24 ماہ کی لاگت واپسی (Payback) ٹائم لائن' : '24-Month Cashflow Payback Timeline'}
              </span>
              <span>
                {isUrdu ? '24 ماہ کا خالص فائدہ: ' : '24-Mo Net: '}
                <PkrAmount paisa={payback24m.net24MonthSavingsPaisa} />
              </span>
            </div>
            {(() => {
              const maxAbs = Math.max(
                1,
                ...payback24m.timeline.map((pt) => Math.abs(pt.netCashflowPaisa))
              );
              const zeroY = 64;
              return (
                <svg
                  data-testid="roi-payback-svg"
                  viewBox="0 0 480 132"
                  className="hg-cliff-svg w-full rounded-lg border bg-white p-1.5"
                  role="img"
                  aria-label="24-Month Second Meter Payback Timeline"
                >
                  <line x1="8" y1={zeroY} x2="472" y2={zeroY} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" />
                  {payback24m.timeline.map((pt, idx) => {
                    const barH = Math.max(3, Math.round((Math.abs(pt.netCashflowPaisa) / maxAbs) * 52));
                    const x = 10 + idx * 19.2;
                    const y = pt.netCashflowPaisa >= 0 ? zeroY - barH : zeroY;
                    return (
                      <g key={pt.month}>
                        <title>{`M${pt.month}: ${pt.netCashflowRs >= 0 ? '+' : ''}Rs ${Math.round(pt.netCashflowRs)}`}</title>
                        <rect
                          x={x}
                          y={y}
                          width="13"
                          height={barH}
                          rx="2.5"
                          fill={pt.breakEvenReached ? '#4f46e5' : '#f43f5e'}
                        />
                        {(pt.month === 1 || pt.month === 6 || pt.month === 12 || pt.month === 18 || pt.month === 24) && (
                          <text x={x + 6.5} y="127" textAnchor="middle" fontSize="9" fontWeight="700" fill="#334155">
                            M{pt.month}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              );
            })()}
          </div>
        </section>
      </div>
    </div>
  );
}
