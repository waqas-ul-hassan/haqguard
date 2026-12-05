import { useEffect, useMemo, useRef, useState } from 'react';
import {
  NEPRA_DATA,
  calibrateHouseholdThermalModel,
  computeSixMonthProtectedCliff,
  generatePowerSmartIcs,
  parseNumericInput,
  predictMonthUnitsWithCdd,
  simulateApplianceCuts,
  type SupportedLocale,
  type UtilityCode
} from '@haqguard/core';
import Chart from 'chart.js/auto';
import {
  CalendarPlus,
  CloudSun,
  Flame,
  Gauge,
  ShieldAlert,
  ShieldCheck,
  Zap
} from 'lucide-react';
import {
  buildOfflineForecastSeries,
  fetchOpenMeteoWithOfflineFallback,
  type CityForecastResult
} from '../lib/weather.js';
import { BdiNum, NumericInput, PkrAmount } from './Bdi.js';

interface CddShieldViewProps {
  locale: SupportedLocale;
  utility: UtilityCode;
  referenceNumber: string;
  sanctionedLoadKw: number;
  isFiler: boolean;
  initialDailyTemps?: number[];
  onIcsGenerated?: (icsContent: string) => void;
}

const DEFAULT_12M_HISTORY = [130, 135, 145, 165, 190, 225, 245, 235, 198, 165, 142, 132];

export function CddShieldView({
  locale,
  utility,
  referenceNumber,
  sanctionedLoadKw,
  isFiler,
  initialDailyTemps,
  onIcsGenerated
}: CddShieldViewProps) {
  const isUrdu = locale === 'ur';

  const [cityId, setCityId] = useState('lahore');
  const [monthIndex0, setMonthIndex0] = useState(5); // June peak summer default
  const [historyCsv, setHistoryCsv] = useState(DEFAULT_12M_HISTORY.join(', '));
  const [meterStart, setMeterStart] = useState('4100');
  const [midMonthReading, setMidMonthReading] = useState('4202');
  const [daysElapsed, setDaysElapsed] = useState('14');
  const [cliffLoadKw, setCliffLoadKw] = useState(() =>
    Math.min(4, Math.max(1, Math.round(sanctionedLoadKw)))
  );
  const [typicalUnits, setTypicalUnits] = useState(180);
  const [forecast, setForecast] = useState<CityForecastResult>(() =>
    initialDailyTemps && initialDailyTemps.length > 0
      ? {
          source: 'open_meteo_live',
          cityId: 'lahore',
          dailyAvgTempC: initialDailyTemps,
          dayLabels: initialDailyTemps.map((_, idx) => `D${idx + 1}`)
        }
      : buildOfflineForecastSeries('lahore', 5, 30)
  );
  const [weatherLoading, setWeatherLoading] = useState(false);

  const [cutHoursMap, setCutHoursMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const app of NEPRA_DATA.cddDefaults.appliances) {
      initial[app.id] =
        app.id === 'inverter_ac_1_5t' || app.id === 'electric_iron'
          ? app.defaultCutHoursPerDay
          : 0;
    }
    return initial;
  });

  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      if (initialDailyTemps && initialDailyTemps.length > 0) {
        return;
      }
    }
    setForecast(buildOfflineForecastSeries(cityId, monthIndex0, 30));
  }, [cityId, monthIndex0, initialDailyTemps]);

  const parsedHistory = useMemo(() => {
    const nums = historyCsv
      .split(/[\s,]+/)
      .map((token) => parseNumericInput(token))
      .filter((n): n is number => n !== null && n >= 0);
    return nums.length > 0 ? nums : DEFAULT_12M_HISTORY;
  }, [historyCsv]);

  const thermalModel = useMemo(
    () => calibrateHouseholdThermalModel(parsedHistory, cityId),
    [parsedHistory, cityId]
  );

  const elapsedDaysNum = Math.max(1, Math.min(30, Math.round(parseNumericInput(daysElapsed) ?? 14)));
  const r0 = parseNumericInput(meterStart) ?? 4100;
  const r1 = parseNumericInput(midMonthReading) ?? undefined;

  const prediction = useMemo(
    () =>
      predictMonthUnitsWithCdd({
        uBase: thermalModel.uBase,
        kHeat: thermalModel.kHeat,
        cityId,
        monthIndex0,
        dailyAvgTempC: forecast.dailyAvgTempC,
        cycleDays: 30,
        meterStartReading: r0,
        midMonthReading: r1,
        daysElapsed: elapsedDaysNum
      }),
    [thermalModel, cityId, monthIndex0, forecast.dailyAvgTempC, r0, r1, elapsedDaysNum]
  );

  const typicalUnitsNum = Math.max(100, Math.min(200, Math.round(typicalUnits)));
  const cliff = useMemo(
    () =>
      computeSixMonthProtectedCliff({
        utility,
        sanctionedLoadKw: cliffLoadKw,
        typicalMonthlyUnits: typicalUnitsNum,
        spikeMonthUnits: Math.max(201, Math.round(prediction.projectedTotalUnits)),
        isFiler
      }),
    [utility, cliffLoadKw, typicalUnitsNum, prediction.projectedTotalUnits, isFiler]
  );

  const remainingDays = Math.max(1, 30 - elapsedDaysNum);
  const applianceSim = useMemo(
    () =>
      simulateApplianceCuts({
        projectedUnits: prediction.projectedTotalUnits,
        hasSixMonthProtectedHistory: true,
        utility,
        sanctionedLoadKw: cliffLoadKw,
        isFiler,
        cuts: NEPRA_DATA.cddDefaults.appliances.map((app) => ({
          applianceId: app.id,
          cutHoursPerDay: cutHoursMap[app.id] ?? 0,
          daysRemaining: remainingDays
        }))
      }),
    [prediction.projectedTotalUnits, utility, cliffLoadKw, isFiler, cutHoursMap, remainingDays]
  );

  useEffect(() => {
    const canvas = chartCanvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const baseTemp = NEPRA_DATA.cddDefaults.baseTempC;
    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: forecast.dayLabels,
        datasets: [
          {
            label: isUrdu ? 'روزانہ اوسط درجہ حرارت (°C)' : 'Daily Avg Temp (°C)',
            data: forecast.dailyAvgTempC,
            borderColor: '#065f46',
            backgroundColor: 'rgba(6, 95, 70, 0.14)',
            fill: true,
            tension: 0.25
          },
          {
            label: isUrdu ? 'CDD بنیادی حد (26°C)' : `CDD Base (${baseTemp}°C)`,
            data: forecast.dailyAvgTempC.map(() => baseTemp),
            borderColor: '#b45309',
            borderDash: [5, 5],
            pointRadius: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom' }
        },
        scales: {
          y: { suggestedMin: 15, suggestedMax: 42 }
        }
      }
    });

    return () => {
      chart.destroy();
    };
  }, [forecast, isUrdu]);

  async function handleRefreshWeather() {
    setWeatherLoading(true);
    try {
      const next = await fetchOpenMeteoWithOfflineFallback(cityId, monthIndex0, 30);
      setForecast(next);
    } finally {
      setWeatherLoading(false);
    }
  }

  function handleDownloadIcs() {
    const today = new Date();
    const target = new Date(today.getTime() + remainingDays * 86_400_000);
    const iso = target.toISOString().slice(0, 10);
    const ics = generatePowerSmartIcs({
      reminderDateIso: iso,
      utility,
      referenceNumber
    });
    onIcsGenerated?.(ics);
    if (typeof URL.createObjectURL === 'function') {
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `haqguard-day30-${utility.toLowerCase()}.ics`;
      anchor.click();
      URL.revokeObjectURL(url);
    }
  }

  const maxCliffMonthPaisa = Math.max(
    1,
    ...cliff.months.map((m) => m.unprotectedBillPaisa)
  );

  const linearDelta =
    prediction.naiveLinearUnits !== null
      ? Number((prediction.projectedTotalUnits - prediction.naiveLinearUnits).toFixed(1))
      : null;

  const applianceStatus: 'SAFE' | 'CAUTION' | 'DANGER' =
    applianceSim.projectedAfterUnits <= 198
      ? 'SAFE'
      : applianceSim.projectedAfterUnits <= 200
        ? 'CAUTION'
        : 'DANGER';

  return (
    <div className="space-y-6 text-start">
      {/* Top Weather-Adjusted CDD Predictor */}
      <section className="hg-surface rounded-2xl border-2 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">
              {isUrdu
                ? 'موسمی CDD دستی میٹر پیش گوئی (بغیر ہارڈویئر)'
                : 'Weather-Adjusted CDD Manual-Meter Predictor (Zero Hardware)'}
            </h2>
            <p className="text-xs hg-muted">
              {isUrdu
                ? 'صرف ایک درمیانی ماہ میٹر ریڈنگ کو CDD درجہ حرارت کے ساتھ ملا کر 200 یونٹ حد کا تحفظ۔'
                : 'Fuses ONE mid-month wall reading with Cooling Degree Days (CDD = sum max(0, T_avg - 26)) rather than naive linear extrapolation.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="weather-source-badge"
              className="hg-surface-alt rounded-full border px-3 py-1 text-xs font-semibold"
            >
              {forecast.source === 'open_meteo_live'
                ? isUrdu
                  ? 'لائیو Open-Meteo موسم'
                  : 'Open-Meteo Live'
                : isUrdu
                  ? 'آف لائن موسمی ڈیٹا'
                  : 'Offline Seasonal Fallback'}
            </span>
            <button
              type="button"
              data-testid="sync-weather-btn"
              onClick={() => void handleRefreshWeather()}
              className="hg-accent inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
            >
              <CloudSun className="h-4 w-4" aria-hidden="true" />
              <span>
                {weatherLoading
                  ? '...'
                  : isUrdu
                    ? 'Open-Meteo تازہ کریں'
                    : 'Sync City Forecast'}
              </span>
            </button>
          </div>
        </div>

        {/* Calibration & Mid-Month Reading Inputs */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="cdd-city" className="mb-1 block text-xs font-bold">
              {isUrdu ? 'شہر' : 'City'}
            </label>
            <select
              id="cdd-city"
              value={cityId}
              onChange={(e) => setCityId(e.target.value)}
              className="hg-surface w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
            >
              {NEPRA_DATA.cddDefaults.cityClimateProfiles.map((c) => (
                <option key={c.id} value={c.id}>
                  {isUrdu ? c.nameUr : c.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cdd-month" className="mb-1 block text-xs font-bold">
              {isUrdu ? 'مہینہ' : 'Billing Month'}
            </label>
            <select
              id="cdd-month"
              value={monthIndex0}
              onChange={(e) => setMonthIndex0(Number(e.target.value))}
              className="hg-surface w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
            >
              {(isUrdu
                ? [
                    'جنوری',
                    'فروری',
                    'مارچ',
                    'اپریل',
                    'مئی',
                    'جون',
                    'جولائی',
                    'اگست',
                    'ستمبر',
                    'اکتوبر',
                    'نومبر',
                    'دسمبر'
                  ]
                : [
                    'Jan',
                    'Feb',
                    'Mar',
                    'Apr',
                    'May',
                    'Jun',
                    'Jul',
                    'Aug',
                    'Sep',
                    'Oct',
                    'Nov',
                    'Dec'
                  ]
              ).map((m, idx) => (
                <option key={idx} value={idx}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cdd-r0" className="mb-1 block text-xs font-bold">
              {isUrdu ? 'ماہ آغاز ریڈنگ (R0)' : 'Start Reading (R0)'}
            </label>
            <NumericInput id="cdd-r0" value={meterStart} onChangeValue={setMeterStart} />
          </div>

          <div>
            <label htmlFor="cdd-r1" className="mb-1 block text-xs font-bold">
              {isUrdu ? 'درمیانی میٹر ریڈنگ (R1)' : 'Mid-Month Reading (R1)'}
            </label>
            <NumericInput id="cdd-r1" value={midMonthReading} onChangeValue={setMidMonthReading} />
          </div>

          <div>
            <label htmlFor="cdd-days" className="mb-1 block text-xs font-bold">
              {isUrdu ? 'گزرے ہوئے دن (1-30)' : 'Days Elapsed (1-30)'}
            </label>
            <NumericInput id="cdd-days" integerOnly value={daysElapsed} onChangeValue={setDaysElapsed} />
          </div>
        </div>

        <div>
          <label htmlFor="cdd-history" className="mb-1 block text-xs font-bold">
            {isUrdu
              ? '12 ماہ کے پچھلے یونٹس (U_base اور k_heat کے لیے)'
              : '12-Month Unit History (Calibrates U_base winter floor & k_heat thermal slope)'}
          </label>
          <input
            id="cdd-history"
            type="text"
            dir="ltr"
            value={historyCsv}
            onChange={(e) => setHistoryCsv(e.target.value)}
            className="num-ltr hg-surface w-full rounded-xl border-2 px-3 py-2 text-sm font-medium"
          />
          <p data-testid="thermal-calibration-readout" className="mt-1 text-xs hg-muted">
            <BdiNum>U_base = {thermalModel.uBase} kWh</BdiNum> |{' '}
            <BdiNum>k_heat = {thermalModel.kHeat} kWh/CDD</BdiNum> |{' '}
            {isUrdu ? 'تجویز کردہ میٹر چیک دن: ' : 'Recommended 1-Check Trigger Day: '}
            {isUrdu ? (
              <>
                دن <BdiNum>{prediction.recommendedCheckDay}</BdiNum>
              </>
            ) : (
              <BdiNum>Day {prediction.recommendedCheckDay}</BdiNum>
            )}
          </p>
        </div>

        {/* Prediction Metrics + Risk Pill */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div
            className={`rounded-xl border-2 p-4 ${
              prediction.protectedRiskLevel === 'DANGER'
                ? 'hg-danger-soft'
                : prediction.protectedRiskLevel === 'CAUTION'
                  ? 'hg-warn-soft'
                  : 'hg-accent-soft'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-bold">
              {prediction.protectedRiskLevel === 'SAFE' ? (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isUrdu ? 'موسمی متوقع یونٹس' : 'Weather-Adjusted Forecast'}</span>
            </div>
            <div data-testid="cdd-projected-total" className="mt-1 text-2xl font-extrabold">
              {isUrdu ? (
                <>
                  <BdiNum>{prediction.projectedTotalUnits}</BdiNum> یونٹ
                </>
              ) : (
                <BdiNum>{prediction.projectedTotalUnits} kWh</BdiNum>
              )}
            </div>
            <div className="mt-1 text-xs font-bold">
              {isUrdu ? (
                <span>
                  {prediction.protectedRiskLevel === 'SAFE'
                    ? 'محفوظ'
                    : prediction.protectedRiskLevel === 'CAUTION'
                      ? 'احتیاط'
                      : 'خطرہ'}
                </span>
              ) : (
                <BdiNum>{prediction.protectedRiskLevel}</BdiNum>
              )}
            </div>
          </div>

          <div className="hg-surface-alt rounded-xl border p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold opacity-75">
              <Gauge className="h-4 w-4" aria-hidden="true" />
              <span>{isUrdu ? 'سادہ لکیری اندازہ' : 'Naive Linear Projection'}</span>
            </div>
            <div data-testid="cdd-naive-linear" className="mt-1 text-2xl font-bold">
              {isUrdu ? (
                <>
                  <BdiNum>{prediction.naiveLinearUnits ?? '—'}</BdiNum> یونٹ
                </>
              ) : (
                <BdiNum>{prediction.naiveLinearUnits ?? '—'} kWh</BdiNum>
              )}
            </div>
            <div data-testid="cdd-linear-delta" className="mt-1 text-xs font-semibold opacity-90">
              {linearDelta !== null ? (
                <>
                  {isUrdu ? 'موسمی بمقابلہ لکیری فرق: ' : 'Weather vs. Linear: '}
                  <BdiNum>
                    {linearDelta >= 0 ? `+${linearDelta}` : linearDelta}
                  </BdiNum>{' '}
                  {isUrdu ? 'یونٹ' : 'kWh'}
                </>
              ) : isUrdu ? (
                'موسم کی شدت شامل نہیں'
              ) : (
                'Ignores heatwave CDD surge'
              )}
            </div>
          </div>

          <div className="hg-surface-alt rounded-xl border p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold opacity-75">
              <Flame className="h-4 w-4" aria-hidden="true" />
              <span>{isUrdu ? 'کل ماہانہ CDD' : 'Total Cycle CDD'}</span>
            </div>
            <div className="mt-1 text-2xl font-bold">
              <BdiNum>{prediction.totalCdd}</BdiNum>
            </div>
            <div className="mt-1 text-xs opacity-75">
              {isUrdu ? 'باقی CDD: ' : 'Remaining CDD: '}
              <BdiNum>{prediction.remainingCdd}</BdiNum>
            </div>
          </div>

          <div className="hg-surface-alt flex flex-col justify-between rounded-xl border p-4">
            <div>
              <div className="text-xs font-semibold opacity-75">
                {isUrdu ? '30ویں دن کا ریمائنڈر' : 'Day-30 Power Smart Lock'}
              </div>
              <div className="mt-1 text-sm font-bold">
                {isUrdu ? (
                  <>
                    <BdiNum>{remainingDays}</BdiNum> دن باقی
                  </>
                ) : (
                  <BdiNum>{remainingDays} days left</BdiNum>
                )}
              </div>
            </div>
            <button
              type="button"
              data-testid="download-ics-btn"
              onClick={handleDownloadIcs}
              className="hg-accent mt-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold"
            >
              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUrdu ? '.ICS کیلنڈر ڈاؤن لوڈ' : '.ICS Reminder'}</span>
            </button>
          </div>
        </div>

        {/* Chart.js Temperature Profile inside explicit relative fixed-height container */}
        <div className="hg-surface-alt rounded-xl border p-3">
          <div data-testid="cdd-chart-container" className="relative h-48 w-full">
            <canvas ref={chartCanvasRef} />
          </div>
        </div>
      </section>

      {/* 6-Month Protected-Loss Penalty SVG + Appliance Saver */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 6-Month Protected-Loss Penalty SVG Chart */}
        <section className="hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="space-y-1">
            <h3 className="text-lg font-bold">
              {isUrdu
                ? '6 ماہ پروٹیکٹڈ نقصان چارٹ (200 بمقابلہ 201 یونٹ)'
                : '6-Month Protected-Loss Penalty SVG (200 vs 201 Units)'}
            </h3>
            <p className="text-xs hg-muted">
              {isUrdu
                ? 'صرف 1 زائد یونٹ 6 مسلسل مہینوں تک پروٹیکٹڈ سبسڈی ختم کر دیتا ہے۔'
                : 'Crossing 200 -> 201 units strips Protected status for 6 consecutive months under NEPRA S.R.O. 279.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cliff-load-select" className="mb-1 block text-xs font-bold">
                {isUrdu ? 'منظور شدہ لوڈ (1-4 kW)' : 'Sanctioned Load (1–4 kW)'}
              </label>
              <select
                id="cliff-load-select"
                value={cliffLoadKw}
                onChange={(e) => setCliffLoadKw(Number(e.target.value))}
                className="hg-surface w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
              >
                <option value={1}>1 kW</option>
                <option value={2}>2 kW</option>
                <option value={3}>3 kW</option>
                <option value={4}>4 kW</option>
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-bold">
                <label htmlFor="cliff-recovery-slider">
                  {isUrdu ? 'بحالی ماہانہ یونٹ (100-200u)' : 'Recovery Usage (100–200u)'}
                </label>
                {isUrdu ? (
                  <span>
                    <BdiNum>{typicalUnitsNum}</BdiNum> یونٹ/ماہ
                  </span>
                ) : (
                  <BdiNum>{typicalUnitsNum} u/mo</BdiNum>
                )}
              </div>
              <input
                id="cliff-recovery-slider"
                type="range"
                min="100"
                max="200"
                step="5"
                value={typicalUnitsNum}
                onChange={(e) => setTypicalUnits(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>
          </div>

          <div className="hg-danger-soft rounded-xl border-2 p-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold">
                {isUrdu
                  ? 'بنیادی ٹیرف + فکسڈ + 18% GST نقصان:'
                  : 'Core Tariff + Fixed + 18% GST Loss:'}
              </span>
              <span data-testid="cliff-base-gst-penalty" className="text-xl font-extrabold">
                <PkrAmount paisa={cliff.tariffAndGstPenaltyPaisa} />
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold opacity-90">
              <span>
                {isUrdu
                  ? 'مکمل بل فرق (مع FC سرچارج و 1.5% ED):'
                  : 'Full Bill Penalty (incl. FC Surcharge & 1.5% ED):'}
              </span>
              <span data-testid="cliff-total-penalty">
                <PkrAmount paisa={cliff.totalPenaltyPaisa} />
              </span>
            </div>
          </div>

          {/* Crisp Inline SVG Comparison Chart */}
          <svg
            data-testid="cliff-svg"
            viewBox="0 0 540 220"
            className="hg-cliff-svg w-full rounded-xl border bg-white p-2"
            role="img"
            aria-label="6-Month Protected Loss Penalty Chart"
          >
            {cliff.months.map((m, idx) => {
              const xBase = 24 + idx * 84;
              const hProtected = Math.round((m.protectedBillPaisa / maxCliffMonthPaisa) * 140);
              const hUnprotected = Math.round((m.unprotectedBillPaisa / maxCliffMonthPaisa) * 140);
              return (
                <g key={m.month}>
                  <rect
                    x={xBase}
                    y={168 - hProtected}
                    width="24"
                    height={hProtected}
                    rx="4"
                    fill="#065f46"
                  />
                  <rect
                    x={xBase + 28}
                    y={168 - hUnprotected}
                    width="24"
                    height={hUnprotected}
                    rx="4"
                    fill="#b91c1c"
                  />
                  <text
                    x={xBase + 26}
                    y="186"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#0f172a"
                  >
                    M{m.month}
                  </text>
                  <text
                    x={xBase + 26}
                    y="202"
                    textAnchor="middle"
                    fontSize="10"
                    fill="#b91c1c"
                  >
                    +{Math.round(m.deltaPaisa / 100)}
                  </text>
                </g>
              );
            })}
            <rect x="24" y="8" width="12" height="12" rx="2" fill="#065f46" />
            <text x="42" y="18" fontSize="11" fontWeight="600" fill="#0f172a">
              {isUrdu ? 'محفوظ (<=200 یونٹ)' : 'Protected (<=200u)'}
            </text>
            <rect x="180" y="8" width="12" height="12" rx="2" fill="#b91c1c" />
            <text x="198" y="18" fontSize="11" fontWeight="600" fill="#0f172a">
              {isUrdu ? 'غیر محفوظ نقصان (+Rs/ماہ)' : 'Unprotected Cliff Lost (+Rs/mo)'}
            </text>
          </svg>
        </section>

        {/* Pakistani Appliance Cut Simulator */}
        <section className="hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5" aria-hidden="true" />
              <h3 className="text-lg font-bold">
                {isUrdu ? 'پاکستانی آلات بجلی بچت سمیولیٹر' : 'Pakistani Appliance Cut Simulator'}
              </h3>
            </div>
            <span
              data-testid="appliance-status-pill"
              className={`rounded-full border px-3 py-0.5 text-xs font-extrabold ${
                applianceStatus === 'SAFE'
                  ? 'hg-accent-soft'
                  : applianceStatus === 'CAUTION'
                    ? 'hg-warn-soft'
                    : 'hg-danger-soft'
              }`}
            >
              {isUrdu ? (
                <span>
                  {applianceStatus === 'SAFE'
                    ? 'محفوظ'
                    : applianceStatus === 'CAUTION'
                      ? 'احتیاط'
                      : 'خطرہ'}
                </span>
              ) : (
                <BdiNum>{applianceStatus}</BdiNum>
              )}
            </span>
          </div>

          <div className="space-y-2.5">
            {NEPRA_DATA.cddDefaults.appliances.map((app) => {
              const hours = cutHoursMap[app.id] ?? 0;
              const itemSaved = Number(
                ((app.watts * hours * remainingDays) / 1000).toFixed(1)
              );
              return (
                <div key={app.id} className="hg-surface-alt rounded-xl border p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span>
                      {isUrdu ? app.nameUr : app.nameEn} (<BdiNum>{app.watts}W</BdiNum>)
                    </span>
                    {isUrdu ? (
                      <span>
                        <BdiNum>-{hours}</BdiNum> گھنٹے/دن (<BdiNum>-{itemSaved}</BdiNum> یونٹ)
                      </span>
                    ) : (
                      <BdiNum>
                        -{hours}h/day (-{itemSaved} kWh)
                      </BdiNum>
                    )}
                  </div>
                  <input
                    data-testid={`appliance-slider-${app.id}`}
                    type="range"
                    min="0"
                    max="8"
                    step="0.5"
                    aria-label={app.nameEn}
                    value={hours}
                    onChange={(e) =>
                      setCutHoursMap((prev) => ({
                        ...prev,
                        [app.id]: Number(e.target.value)
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
              );
            })}
          </div>

          <div
            className={`rounded-xl border-2 p-4 space-y-1 ${
              applianceStatus === 'SAFE' ? 'hg-accent-soft' : 'hg-surface-alt'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
              <span>{isUrdu ? 'بچت کے بعد متوقع یونٹ:' : 'Projected Units After Cuts:'}</span>
              <span data-testid="appliance-projected-after">
                {isUrdu ? (
                  <>
                    <BdiNum>
                      {applianceSim.projectedBeforeUnits} -&gt; {applianceSim.projectedAfterUnits}
                    </BdiNum>{' '}
                    یونٹ (<BdiNum>-{applianceSim.totalSavedKwh}</BdiNum> یونٹ)
                  </>
                ) : (
                  <BdiNum>
                    {applianceSim.projectedBeforeUnits} -&gt; {applianceSim.projectedAfterUnits} kWh (-
                    {applianceSim.totalSavedKwh} kWh)
                  </BdiNum>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{isUrdu ? 'ماہانہ براہِ راست بچت:' : 'Monthly Bill Savings:'}</span>
              <PkrAmount paisa={applianceSim.monthlyDirectSavingsPaisa} className="font-bold" />
            </div>
            {applianceSim.savedProtectedCliff && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold">
                <span>
                  {isUrdu
                    ? '200 یونٹ حد بچ گئی (6 ماہ کا فائدہ):'
                    : '200-Unit Protected Cliff Saved (6-Mo):'}
                </span>
                <PkrAmount paisa={applianceSim.sixMonthPenaltyAvoidedPaisa} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
