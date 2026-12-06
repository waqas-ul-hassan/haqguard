import { useEffect, useMemo, useRef, useState } from 'react';
import {
  NEPRA_DATA,
  PAKISTANI_APPLIANCES,
  buildPowerSmartIcs,
  calibrateHouseholdThermalModel,
  computeMinimumRescuePlan,
  computeSixMonthProtectedCliff,
  parseNumericInput,
  predictMonthUnitsWithCdd,
  projectWeatherWeightedSavings,
  simulateApplianceCuts,
  toAsciiDigits,
  type SupportedLocale,
  type UtilityCode
} from '@haqguard/core';
import Chart from 'chart.js/auto';
import {
  CalendarPlus,
  ChevronDown,
  CloudSun,
  Flame,
  Gauge,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Zap
} from 'lucide-react';
import { triggerSafeBlobDownload } from '../lib/protocolLinks.js';
import {
  PAKISTAN_CITIES,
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

function normalizeZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

const DEFAULT_12M_HISTORY = [130, 135, 145, 165, 190, 225, 245, 235, 198, 165, 142, 132];

const MONTHS_EN = [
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
] as const;

const MONTHS_UR = [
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
] as const;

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
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [selectedCliffMonth, setSelectedCliffMonth] = useState<number>(1);
  const [thermalDrawerOpen, setThermalDrawerOpen] = useState(false);
  const [inspectedSparkIdx, setInspectedSparkIdx] = useState<number | null>(null);

  const [cutHoursMap, setCutHoursMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const app of NEPRA_DATA.cddDefaults.appliances) {
      initial[app.id] = 0;
    }
    return initial;
  });

  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<Chart | null>(null);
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

  const savingsProjection = useMemo(
    () =>
      projectWeatherWeightedSavings({
        projectedUnits: prediction.projectedTotalUnits,
        elapsedUnits: prediction.elapsedUnits,
        elapsedDays: elapsedDaysNum,
        cycleDays: 30,
        elapsedCdd: prediction.elapsedCdd,
        remainingCdd: prediction.remainingCdd
      }),
    [prediction, elapsedDaysNum]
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
            borderColor: '#4f46e5',
            backgroundColor: 'rgba(79, 70, 229, 0.14)',
            fill: true,
            tension: 0.25
          },
          {
            label: isUrdu ? 'CDD بنیادی حد (24°C)' : 'CDD Base (24°C)',
            data: forecast.dailyAvgTempC.map(() => baseTemp),
            borderColor: '#f59e0b',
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

    chartInstanceRef.current = chart;

    return () => {
      chartInstanceRef.current = null;
      chart.destroy();
    };
  }, [forecast, isUrdu]);

  useEffect(() => {
    if (!thermalDrawerOpen) return;
    try {
      chartInstanceRef.current?.resize();
    } catch {
      // Safe no-op in headless/test environments
    }
  }, [thermalDrawerOpen]);

  async function handleRefreshWeather() {
    setWeatherLoading(true);
    try {
      const next = await fetchOpenMeteoWithOfflineFallback(cityId, monthIndex0, 30, true);
      setForecast(next);
      if (next.source === 'open_meteo_live') {
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      }
    } finally {
      setWeatherLoading(false);
    }
  }

  function handleDownloadIcs() {
    const today = new Date();
    const cycleStartIso = today.toISOString().slice(0, 10);
    const activeCuts = PAKISTANI_APPLIANCES.filter((app) => (cutHoursMap[app.id] ?? 0) > 0).map(
      (app) => `${app.nameEn} ${cutHoursMap[app.id]}h/day`
    );
    const ics = buildPowerSmartIcs({
      cycleStartDateIso: cycleStartIso,
      utility,
      disco: selectedDisco,
      city: selectedCity.nameEn,
      referenceNumber,
      targetUnits: 200,
      safeDailyBudgetKwh: Math.max(0, (200 - (r1 ? r1 - r0 : 0)) / remainingDays),
      activeApplianceCuts: activeCuts
    });
    onIcsGenerated?.(ics);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    triggerSafeBlobDownload(blob, `haqguard-power-smart-${utility.toLowerCase()}.ics`);
  }

  function handleRescueCuts() {
    const plan = computeMinimumRescuePlan({
      projectedUnits: prediction.projectedTotalUnits,
      daysRemaining: remainingDays
    });
    setCutHoursMap((prev) => {
      const next = { ...prev };
      for (const app of NEPRA_DATA.cddDefaults.appliances) {
        const item = plan.find((entry) => entry.applianceId === app.id);
        next[app.id] = item?.cutHoursPerDay ?? 0;
      }
      return next;
    });
  }

  function handleResetCuts() {
    setCutHoursMap((prev) => Object.fromEntries(Object.keys(prev).map((id) => [id, 0])));
  }

  const maxCliffMonthPaisa = Math.max(1, ...cliff.months.map((m) => m.unprotectedBillPaisa));

  const linearDelta =
    prediction.naiveLinearUnits !== null
      ? normalizeZero(Number((prediction.projectedTotalUnits - prediction.naiveLinearUnits).toFixed(1)))
      : null;

  const applianceStatus: 'SAFE' | 'CAUTION' | 'DANGER' =
    applianceSim.projectedAfterUnits <= 198
      ? 'SAFE'
      : applianceSim.projectedAfterUnits <= 200
        ? 'CAUTION'
        : 'DANGER';

  const selectedCity = PAKISTAN_CITIES.find((city) => city.id === cityId) ?? PAKISTAN_CITIES[0]!;
  const selectedDisco = selectedCity.disco;

  // Sparkline geometry for 12-month usage & silent overbilling trend
  const sparkData = useMemo(() => {
    const values = parsedHistory.slice(0, 12);
    const maxVal = Math.max(240, ...values, 200);
    const yCeiling = Math.ceil((maxVal * 1.12) / 10) * 10;
    const width = 560;
    const height = 180;
    const padStart = 36;
    const padEnd = 20;
    const padTop = 24;
    const padBottom = 30;
    const plotW = width - padStart - padEnd;
    const plotH = height - padTop - padBottom;
    const toY = (val: number) =>
      Math.round(padTop + plotH - (Math.max(0, val) / yCeiling) * plotH);
    const count = values.length;
    const points = values.map((val, idx) => {
      const x =
        count <= 1
          ? Math.round(padStart + plotW / 2)
          : Math.round(padStart + (idx / (count - 1)) * plotW);
      const y = toY(val);
      const labelEn = count === 12 ? (MONTHS_EN[idx] ?? `M${idx + 1}`) : `M${idx + 1}`;
      const labelUr = count === 12 ? `${idx + 1}` : `${idx + 1}`;
      return {
        idx,
        val,
        x,
        y,
        isSpike: val > 200,
        labelEn,
        labelUr
      };
    });
    const y200 = toY(200);
    const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ');
    const baselineY = padTop + plotH;
    const areaPoints =
      points.length > 0
        ? `${points[0]!.x},${baselineY} ${polylinePoints} ${points[points.length - 1]!.x},${baselineY}`
        : '';
    const spikeCount = points.filter((p) => p.isSpike).length;

    return {
      width,
      height,
      padStart,
      padEnd,
      baselineY,
      y200,
      points,
      polylinePoints,
      areaPoints,
      spikeCount
    };
  }, [parsedHistory]);

  const activeSparkPoint =
    inspectedSparkIdx !== null && sparkData.points[inspectedSparkIdx]
      ? sparkData.points[inspectedSparkIdx]!
      : sparkData.points.find((p) => p.isSpike) ?? sparkData.points[0] ?? null;

  return (
    <div className="space-y-6 text-start">
      {/* Optional Heatwave Alert Banner */}
      {forecast.heatwaveAlert?.active && (
        <section
          data-testid="heatwave-alert-banner"
          className="hg-danger-soft rounded-2xl border-2 p-4"
          role="alert"
        >
          <div className="flex items-start gap-2.5 font-extrabold">
            <Flame className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div>
                {isUrdu ? 'گرمی کی لہر کا خطرہ' : 'Heatwave Surge Alert'} (
                <BdiNum>{forecast.heatwaveAlert.peakTemperatureC}°C</BdiNum>)
              </div>
              <div className="mt-1 text-xs font-semibold">
                {isUrdu ? 'پیش گوئی: ' : 'Forecast: '}
                <BdiNum>{forecast.heatwaveAlert.reason}</BdiNum>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 1. 2-Column Hero Action Card */}
      <section className="hg-surface rounded-2xl border-2 p-5 shadow-sm sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold tracking-tight">
              {isUrdu
                ? 'موسمی CDD دستی میٹر محافظ (200 یونٹ تحفظ)'
                : 'Weather-Adjusted CDD Predictor & 200-Unit Shield'}
            </h2>
            <p className="text-xs hg-muted">
              {isUrdu
                ? 'صرف ایک درمیانی ماہ میٹر ریڈنگ کو CDD درجہ حرارت کے ساتھ ملا کر 200 یونٹ سلیب کا تحفظ کریں۔'
                : 'Fuses one mid-month meter reading with Cooling Degree Days (CDD) to prevent the silent 6-month cliff.'}
            </p>
          </div>
          <span
            data-testid="weather-source-badge"
            className="hg-surface-alt rounded-full border px-3 py-1 text-xs font-bold"
          >
            {forecast.source === 'open_meteo_live'
              ? isUrdu
                ? `لائیو Open-Meteo موسم${lastSyncedAt ? ` (${lastSyncedAt})` : ''}`
                : `Live Open-Meteo Synced${lastSyncedAt ? ` · ${lastSyncedAt}` : ''}`
              : isUrdu
                ? 'آف لائن موسمی ماڈل فعال — انٹرنیٹ کے بغیر کام کرتا ہے'
                : 'Offline Seasonal Model Active — works without internet'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT COLUMN: City Selector + Billing Month + Mid-Month Reading (R0, R1, Days Elapsed) + Sync Forecast */}
          <div className="space-y-4 lg:col-span-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cdd-city" className="mb-1 block text-xs font-bold">
                  {isUrdu ? 'شہر' : 'City'}
                </label>
                <select
                  id="cdd-city"
                  value={cityId}
                  onChange={(e) => setCityId(e.target.value)}
                  className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isUrdu ? c.nameUr : c.nameEn} — {c.disco}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="cdd-month" className="mb-1 block text-xs font-bold">
                  {isUrdu ? 'بل کا مہینہ' : 'Billing Month'}
                </label>
                <select
                  id="cdd-month"
                  value={monthIndex0}
                  onChange={(e) => setMonthIndex0(Number(e.target.value))}
                  className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
                >
                  {(isUrdu ? MONTHS_UR : MONTHS_EN).map((m, idx) => (
                    <option key={idx} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="hg-surface-alt rounded-xl border p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold">
                  {isUrdu ? 'درمیانی ماہ میٹر ریڈنگ (بغیر کسی آلے کے)' : 'Mid-Month Wall Meter Check'}
                </span>
                <span className="text-[11px] font-semibold hg-muted">
                  {isUrdu ? 'بہترین چیک دن: ' : 'Best Check Day: '}
                  {isUrdu ? (
                    <>
                      دن <BdiNum>{prediction.recommendedCheckDay}</BdiNum>
                    </>
                  ) : (
                    <BdiNum>Day {prediction.recommendedCheckDay}</BdiNum>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="cdd-r0" className="mb-1 block text-xs font-bold">
                    {isUrdu ? 'ماہ آغاز ریڈنگ (R0)' : 'Start Reading (R0)'}
                  </label>
                  <NumericInput id="cdd-r0" value={meterStart} onChangeValue={setMeterStart} />
                </div>

                <div>
                  <label htmlFor="cdd-r1" className="mb-1 block text-xs font-bold">
                    {isUrdu ? 'درمیانی ریڈنگ (R1)' : 'Mid-Month Reading (R1)'}
                  </label>
                  <NumericInput id="cdd-r1" value={midMonthReading} onChangeValue={setMidMonthReading} />
                </div>

                <div>
                  <label htmlFor="cdd-days" className="mb-1 block text-xs font-bold">
                    {isUrdu ? 'گزرے دن (1-30)' : 'Days Elapsed (1-30)'}
                  </label>
                  <NumericInput
                    id="cdd-days"
                    integerOnly
                    value={daysElapsed}
                    onChangeValue={setDaysElapsed}
                  />
                </div>
              </div>
            </div>

            <div className="hg-surface-alt flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold">
                  {isUrdu ? 'ماہانہ CDD: ' : 'Total Cycle CDD: '}
                  <BdiNum>{prediction.totalCdd}</BdiNum>
                </div>
                <div className="hg-muted">
                  {isUrdu ? 'باقی CDD: ' : 'Remaining CDD: '}
                  <BdiNum>{prediction.remainingCdd}</BdiNum> ·{' '}
                  {isUrdu ? 'محفوظ یومیہ بجٹ: ' : 'Safe Budget: '}
                  <BdiNum>{savingsProjection.safeDailyBudgetKwh.toFixed(1)}</BdiNum>{' '}
                  {isUrdu ? 'یونٹ/دن' : 'kWh/day'}
                </div>
              </div>

              <button
                type="button"
                data-testid="sync-weather-btn"
                onClick={() => void handleRefreshWeather()}
                className="hg-accent inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
              >
                <CloudSun className="h-4 w-4 shrink-0" aria-hidden="true" />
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

          {/* RIGHT COLUMN: Instant Verdict + 1-Click Rescue <= 200 kWh + .ICS Reminder + Linear Trap Comparison */}
          <div className="space-y-4 lg:col-span-6">
            <div
              className={`rounded-xl border-2 p-4 space-y-3 ${
                prediction.protectedRiskLevel === 'DANGER'
                  ? 'hg-danger-soft'
                  : prediction.protectedRiskLevel === 'CAUTION'
                    ? 'hg-warn-soft'
                    : 'hg-accent-soft'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  {prediction.protectedRiskLevel === 'SAFE' ? (
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{isUrdu ? 'موسمی CDD حتمی اندازہ' : 'Weather-Adjusted Forecast'}</span>
                </div>

                <span className="rounded-full border px-2.5 py-0.5 text-xs font-extrabold">
                  {isUrdu
                    ? prediction.protectedRiskLevel === 'SAFE'
                      ? 'محفوظ'
                      : prediction.protectedRiskLevel === 'CAUTION'
                        ? 'احتیاط'
                        : 'خطرہ'
                    : <BdiNum>{prediction.protectedRiskLevel}</BdiNum>}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div data-testid="cdd-projected-total" className="text-3xl font-extrabold">
                  {isUrdu ? (
                    <>
                      <BdiNum>{prediction.projectedTotalUnits}</BdiNum> یونٹ
                    </>
                  ) : (
                    <BdiNum>{prediction.projectedTotalUnits} kWh</BdiNum>
                  )}
                </div>
                <div className="text-xs font-bold">
                  {prediction.protectedRiskLevel === 'SAFE'
                    ? isUrdu
                      ? 'محفوظ — 200 یونٹ حد کے اندر'
                      : 'Safe — Within 200 kWh Shield'
                    : prediction.protectedRiskLevel === 'CAUTION'
                      ? isUrdu
                        ? 'انتباہ — 200 یونٹ حد کے قریب'
                        : 'Warning — Near 200 kWh Cliff'
                      : isUrdu
                        ? 'تجاوز — 200 یونٹ حد ٹوٹنے کا خطرہ'
                        : 'Breach Risk — Over 200 kWh'}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <span>
                  {prediction.unitsHeadroomTo200 >= 0 ? (
                    isUrdu ? (
                      <>
                        بقیہ گنجائش: <BdiNum>+{prediction.unitsHeadroomTo200}</BdiNum> یونٹ
                      </>
                    ) : (
                      <>
                        Headroom to <BdiNum>200</BdiNum>: <BdiNum>+{prediction.unitsHeadroomTo200} kWh</BdiNum>
                      </>
                    )
                  ) : isUrdu ? (
                    <>
                      حد سے <BdiNum>{Math.abs(prediction.unitsHeadroomTo200)}</BdiNum> یونٹ زائد
                    </>
                  ) : (
                    <>
                      Exceeding <BdiNum>200</BdiNum> by <BdiNum>{Math.abs(prediction.unitsHeadroomTo200)} kWh</BdiNum>
                    </>
                  )}
                </span>
                <span>
                  {isUrdu ? (
                    <>
                      <BdiNum>{remainingDays}</BdiNum> دن باقی
                    </>
                  ) : (
                    <BdiNum>{remainingDays} days left</BdiNum>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="rescue-cuts-btn"
                  onClick={handleRescueCuts}
                  className="hg-accent inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold"
                >
                  <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isUrdu ? (
                      <>
                        1 کلک ریسکیو &le; <BdiNum>200</BdiNum> یونٹ
                      </>
                    ) : (
                      <>
                        1-Click Rescue &lt;= <BdiNum>200 kWh</BdiNum>
                      </>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="download-ics-btn"
                  onClick={handleDownloadIcs}
                  className="hg-surface inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-2 px-4 py-2 text-xs font-extrabold"
                >
                  <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isUrdu ? 'دن 30 .ICS ریمائنڈر' : 'Day-30 .ics Reminder'}</span>
                </button>
              </div>

              {applianceSim.totalSavedKwh > 0 && (
                <div className="hg-surface rounded-lg border px-3 py-1.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
                  <span>{isUrdu ? 'فعال بچت منصوبہ:' : 'Active Rescue Plan:'}</span>
                  <span>
                    {isUrdu ? (
                      <>
                        <BdiNum>
                          {applianceSim.projectedBeforeUnits} -&gt; {applianceSim.projectedAfterUnits}
                        </BdiNum>{' '}
                        یونٹ (<BdiNum>-{applianceSim.totalSavedKwh}</BdiNum>)
                      </>
                    ) : (
                      <BdiNum>
                        {applianceSim.projectedBeforeUnits} -&gt; {applianceSim.projectedAfterUnits} kWh (-
                        {applianceSim.totalSavedKwh} kWh)
                      </BdiNum>
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* Linear Trap Comparison */}
            <div className="hg-surface-alt rounded-xl border p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Gauge className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isUrdu ? 'سادہ لکیری جال بمقابلہ موسمی CDD' : 'Linear Trap vs. Weather-Weighted CDD'}
                  </span>
                </div>

                {savingsProjection.linearProjectedUnits <= 200 &&
                  prediction.projectedTotalUnits > 200 && (
                    <span
                      data-testid="linear-trap-badge"
                      className="hg-danger-soft rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold"
                    >
                      {isUrdu ? 'لکیری جال (Linear Trap)' : 'Linear Trap'}
                    </span>
                  )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <div>
                  <span className="hg-muted">{isUrdu ? 'سادہ لکیری اندازہ: ' : 'Naive Linear: '}</span>
                  <span data-testid="cdd-naive-linear" className="font-extrabold">
                    {isUrdu ? (
                      <>
                        <BdiNum>{prediction.naiveLinearUnits ?? '—'}</BdiNum> یونٹ
                      </>
                    ) : (
                      <BdiNum>{prediction.naiveLinearUnits ?? '—'} kWh</BdiNum>
                    )}
                  </span>
                </div>

                <div data-testid="cdd-linear-delta" className="font-bold">
                  {linearDelta !== null ? (
                    <>
                      {isUrdu ? 'موسمی بمقابلہ لکیری فرق: ' : 'Weather vs. Linear: '}
                      <BdiNum>{linearDelta >= 0 ? `+${linearDelta}` : linearDelta}</BdiNum>{' '}
                      {isUrdu ? 'یونٹ' : 'kWh'}
                    </>
                  ) : isUrdu ? (
                    'موسم کی شدت شامل نہیں'
                  ) : (
                    'Ignores heatwave CDD surge'
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] font-semibold">
                    <span>{isUrdu ? 'سادہ لکیری' : 'Naive Linear'}</span>
                    {isUrdu ? (
                      <span>
                        <BdiNum>{savingsProjection.linearProjectedUnits}</BdiNum> یونٹ
                      </span>
                    ) : (
                      <BdiNum>{savingsProjection.linearProjectedUnits} kWh</BdiNum>
                    )}
                  </div>
                  <div className="relative h-4 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-amber-500 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (savingsProjection.linearProjectedUnits / 260) * 100)}%`
                      }}
                    />
                    <div
                      className="absolute inset-y-0 border-s-2 border-rose-600"
                      style={{ insetInlineStart: `${(200 / 260) * 100}%` }}
                      aria-label="200 kWh protected cliff"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px] font-semibold">
                    <span>{isUrdu ? 'موسمی CDD' : 'Weather CDD'}</span>
                    {isUrdu ? (
                      <span>
                        <BdiNum>{prediction.projectedTotalUnits}</BdiNum> یونٹ
                      </span>
                    ) : (
                      <BdiNum>{prediction.projectedTotalUnits} kWh</BdiNum>
                    )}
                  </div>
                  <div className="relative h-4 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (prediction.projectedTotalUnits / 260) * 100)}%`
                      }}
                    />
                    <div
                      className="absolute inset-y-0 border-s-2 border-rose-600"
                      style={{ insetInlineStart: `${(200 / 260) * 100}%` }}
                      aria-label="200 kWh protected cliff"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Cleanly Separated Middle Section: Appliance Cut Simulator & 6-Month Penalty SVG Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Pakistani Appliance Cut Simulator */}
        <section className="hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 shrink-0" aria-hidden="true" />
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
              const hours = normalizeZero(cutHoursMap[app.id] ?? 0);
              const itemSaved = normalizeZero(Number(((app.watts * hours * remainingDays) / 1000).toFixed(1)));
              return (
                <div key={app.id} className="hg-surface-alt rounded-xl border p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span>
                      {isUrdu ? app.nameUr : app.nameEn} (<BdiNum>{app.watts}W</BdiNum>)
                    </span>
                    {isUrdu ? (
                      <span>
                        <BdiNum>{hours === 0 || itemSaved === 0 ? '0' : `-${hours}`}</BdiNum> گھنٹے/دن (<BdiNum>{hours === 0 || itemSaved === 0 ? '0' : `-${itemSaved}`}</BdiNum> یونٹ)
                      </span>
                    ) : (
                      <BdiNum>
                        {hours === 0 || itemSaved === 0 ? '0h/day (0 kWh)' : `-${hours}h/day (-${itemSaved} kWh)`}
                      </BdiNum>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Decrease ${app.nameEn} cut by half hour`}
                      onClick={() =>
                        setCutHoursMap((prev) => ({
                          ...prev,
                          [app.id]: Math.max(0, (prev[app.id] ?? 0) - 0.5)
                        }))
                      }
                      className="hg-surface min-h-[44px] min-w-[44px] rounded-lg border text-sm font-bold"
                    >
                      −0.5h
                    </button>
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
                      className="min-h-[44px] w-full accent-indigo-600"
                    />
                    <button
                      type="button"
                      aria-label={`Increase ${app.nameEn} cut by half hour`}
                      onClick={() =>
                        setCutHoursMap((prev) => ({
                          ...prev,
                          [app.id]: Math.min(8, (prev[app.id] ?? 0) + 0.5)
                        }))
                      }
                      className="hg-surface min-h-[44px] min-w-[44px] rounded-lg border text-sm font-bold"
                    >
                      +0.5h
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="appliance-rescue-btn"
              onClick={handleRescueCuts}
              className="hg-accent min-h-[44px] rounded-xl px-4 py-2 text-xs font-bold"
            >
              {isUrdu ? (
                <>
                  1 کلک میں &le; <BdiNum>200</BdiNum> یونٹ ریسکیو
                </>
              ) : (
                <>
                  1-Click Rescue &lt;= <BdiNum>200 kWh</BdiNum>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="reset-cuts-btn"
              onClick={handleResetCuts}
              className="hg-surface-alt min-h-[44px] rounded-xl border px-4 py-2 text-xs font-bold"
            >
              {isUrdu ? 'کٹس ری سیٹ کریں' : 'Reset Cuts'}
            </button>
          </div>

          <div
            aria-live="polite"
            className={`rounded-xl border-2 p-4 space-y-1 ${
              applianceStatus === 'SAFE' ? 'hg-accent-soft' : 'hg-surface-alt'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
              <span>{isUrdu ? 'بچت کے بعد متوقع یونٹ:' : 'Projected Units After Cuts:'}</span>
              <span data-testid="appliance-projected-after">
                {(() => {
                  const savedKwh = normalizeZero(applianceSim.totalSavedKwh);
                  const savedPrefix = savedKwh > 0 ? '-' : '';
                  return isUrdu ? (
                    <>
                      <BdiNum>
                        {normalizeZero(applianceSim.projectedBeforeUnits)} -&gt;{' '}
                        {normalizeZero(applianceSim.projectedAfterUnits)}
                      </BdiNum>{' '}
                      یونٹ (<BdiNum>{`${savedPrefix}${savedKwh}`}</BdiNum> یونٹ)
                    </>
                  ) : (
                    <BdiNum>
                      {normalizeZero(applianceSim.projectedBeforeUnits)} -&gt;{' '}
                      {normalizeZero(applianceSim.projectedAfterUnits)} kWh (
                      {`${savedPrefix}${savedKwh}`} kWh)
                    </BdiNum>
                  );
                })()}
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

        {/* 6-Month Protected-Loss Penalty SVG Chart */}
        <section
          className={`hg-surface space-y-4 rounded-2xl border-2 p-5 shadow-sm lg:col-span-6 ${
            applianceStatus === 'SAFE' ? 'hg-accent-soft' : ''
          }`}
        >
          <div className="space-y-1">
            <h3 className="text-lg font-bold">
              {isUrdu ? (
                <>
                  <BdiNum>6</BdiNum> ماہ پروٹیکٹڈ نقصان چارٹ (<BdiNum>200</BdiNum> بمقابلہ{' '}
                  <BdiNum>201</BdiNum> یونٹ)
                </>
              ) : (
                <>
                  6-Month Protected-Loss Penalty SVG (<BdiNum>200</BdiNum> vs <BdiNum>201</BdiNum> Units)
                </>
              )}
            </h3>
            <p className="text-xs hg-muted">
              {isUrdu ? (
                <>
                  صرف <BdiNum>1</BdiNum> زائد یونٹ <BdiNum>6</BdiNum> مسلسل مہینوں تک پروٹیکٹڈ سبسڈی ختم کر دیتا ہے (
                  <BdiNum>NEPRA S.R.O. 279</BdiNum>)۔
                </>
              ) : (
                <>
                  Crossing <BdiNum>200 -&gt; 201</BdiNum> units strips Protected status for{' '}
                  <BdiNum>6</BdiNum> consecutive months under <BdiNum>NEPRA S.R.O. 279</BdiNum>.
                </>
              )}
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
                className="hg-surface min-h-[44px] w-full rounded-xl border-2 px-3 py-2 text-sm font-semibold"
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
                  {isUrdu ? 'بحالی ماہانہ یونٹ (100-200)' : 'Recovery Usage (100–200u)'}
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
                className="min-h-[44px] w-full accent-indigo-600"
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
              const isSelected = selectedCliffMonth === m.month;
              return (
                <g
                  key={m.month}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`Month ${m.month}, penalty ${Math.round(m.deltaPaisa / 100)} rupees`}
                  onMouseEnter={() => setSelectedCliffMonth(m.month)}
                  onFocus={() => setSelectedCliffMonth(m.month)}
                  onClick={() => setSelectedCliffMonth(m.month)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCliffMonth(m.month);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <title>{`Month ${m.month}: protected Rs ${Math.round(m.protectedBillPaisa / 100)}, unprotected Rs ${Math.round(m.unprotectedBillPaisa / 100)}`}</title>
                  {isSelected && (
                    <rect
                      x={xBase - 6}
                      y={24}
                      width="64"
                      height="184"
                      rx="8"
                      fill="#eef2ff"
                      stroke="#4f46e5"
                      strokeWidth="1.5"
                    />
                  )}
                  <rect
                    x={xBase}
                    y={168 - hProtected}
                    width="24"
                    height={hProtected}
                    rx="4"
                    fill="#4f46e5"
                  />
                  <rect
                    x={xBase + 28}
                    y={168 - hUnprotected}
                    width="24"
                    height={hUnprotected}
                    rx="4"
                    fill="#f43f5e"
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
                    fontWeight="700"
                    fill="#e11d48"
                  >
                    +{Math.round(m.deltaPaisa / 100)}
                  </text>
                </g>
              );
            })}
            <rect x="24" y="8" width="12" height="12" rx="2" fill="#4f46e5" />
            <text x="42" y="18" fontSize="11" fontWeight="600" fill="#0f172a">
              {isUrdu ? 'محفوظ' : 'Protected (<=200u)'}
            </text>
            <rect x="180" y="8" width="12" height="12" rx="2" fill="#f43f5e" />
            <text x="198" y="18" fontSize="11" fontWeight="600" fill="#0f172a">
              {isUrdu ? 'غیر محفوظ نقصان (+Rs)' : 'Unprotected Cliff Lost (+Rs/mo)'}
            </text>
          </svg>

          {(() => {
            const inspected = cliff.months.find((m) => m.month === selectedCliffMonth) ?? cliff.months[0];
            if (!inspected) return null;
            return (
              <div
                data-testid="cliff-svg-inspector"
                aria-live="polite"
                className="hg-surface-alt flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
              >
                <span className="font-bold">
                  {isUrdu ? (
                    <>
                      ماہ <BdiNum>M{inspected.month}</BdiNum> تفصیل:
                    </>
                  ) : (
                    <>
                      Inspected <BdiNum>M{inspected.month}</BdiNum>:
                    </>
                  )}
                </span>
                <span>
                  {isUrdu ? 'محفوظ: ' : 'Protected: '}
                  <PkrAmount paisa={inspected.protectedBillPaisa} />
                </span>
                <span>
                  {isUrdu ? 'غیر محفوظ: ' : 'Unprotected: '}
                  <PkrAmount paisa={inspected.unprotectedBillPaisa} />
                </span>
                <span className="font-extrabold">
                  {isUrdu ? 'نقصان: ' : 'Loss: '}
                  +<PkrAmount paisa={inspected.deltaPaisa} />
                </span>
              </div>
            );
          })()}
        </section>
      </div>

      {/* 3. Collapsible 12-Month Thermal Calibration & Usage Trend Drawer (Always Mounted in DOM) */}
      <section className="hg-surface rounded-2xl border-2 p-5 shadow-sm">
        <button
          type="button"
          data-testid="thermal-drawer-toggle"
          aria-expanded={thermalDrawerOpen}
          onClick={() => setThermalDrawerOpen((prev) => !prev)}
          className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 text-start"
        >
          <div className="flex items-center gap-2.5">
            <TrendingUp className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-base font-extrabold">
                {isUrdu
                  ? '12 ماہ کی حرارتی کیلیبریشن اور استعمال کا رجحان'
                  : '12-Month Thermal Calibration & Usage Trend'}
              </div>
              <div className="text-xs hg-muted">
                {isUrdu
                  ? 'بنیادی لوڈ، خاموش اضافی بلنگ کے مہینے (>200 یونٹ)، اور 30 دن درجہ حرارت کا گراف'
                  : 'Baseline U_base, 12-month spike sparkline (>200 kWh), and 30-day temperature curve'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hg-surface-alt rounded-full border px-2.5 py-1 text-xs font-bold">
              <BdiNum>U_base = {thermalModel.uBase} kWh</BdiNum>
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 text-xs font-bold ${
                sparkData.spikeCount > 0 ? 'hg-danger-soft' : 'hg-accent-soft'
              }`}
            >
              {isUrdu ? (
                <>
                  <BdiNum>{sparkData.spikeCount}</BdiNum> زائد مہینے
                </>
              ) : (
                <>
                  <BdiNum>{sparkData.spikeCount}</BdiNum> Spike Months (&gt;<BdiNum>200 kWh</BdiNum>)
                </>
              )}
            </span>
            <ChevronDown
              className={`h-5 w-5 shrink-0 transition-transform ${thermalDrawerOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </div>
        </button>

        <div className={thermalDrawerOpen ? 'mt-5 space-y-5 border-t pt-5' : 'hidden'}>
          {/* 12-Month CSV Input + Calibration Readout */}
          <div>
            <label htmlFor="cdd-history" className="mb-1 block text-xs font-bold">
              {isUrdu
                ? '12 ماہ کے پچھلے یونٹس (U_base اور k_heat کیلیبریشن کے لیے)'
                : '12-Month Unit History (Calibrates U_base winter floor & k_heat thermal slope)'}
            </label>
            <input
              id="cdd-history"
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={historyCsv}
              onChange={(e) => setHistoryCsv(toAsciiDigits(e.target.value))}
              className="num-ltr hg-surface w-full rounded-xl border-2 px-3 py-2 text-sm font-medium"
            />
            <p data-testid="thermal-calibration-readout" className="mt-1.5 text-xs hg-muted">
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

          {/* 12-Month Usage & Silent Overbilling Trend Sparkline */}
          <div className="hg-surface-alt rounded-xl border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold">
                {isUrdu
                  ? '12 ماہ کا استعمال اور 200 یونٹ سے زائد بلنگ رجحان'
                  : '12-Month Usage & Silent Overbilling Trend Sparkline'}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-600" aria-hidden="true" />
                  <span>{isUrdu ? 'محفوظ (<=200)' : 'Safe (<=200)'}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
                  <span>{isUrdu ? 'اضافی بلنگ خطرہ (>200)' : 'Spike Breach (>200)'}</span>
                </span>
              </div>
            </div>

            <svg
              data-testid="cdd-12m-sparkline"
              viewBox={`0 0 ${sparkData.width} ${sparkData.height}`}
              className="hg-cliff-svg w-full rounded-xl border bg-white p-2"
              role="img"
              aria-label={
                isUrdu
                  ? '12 ماہ کے بجلی یونٹس اور 200 یونٹ حد کا گراف'
                  : '12-Month Usage and 200 kWh Protected Threshold Sparkline'
              }
            >
              {/* Area & Trend Polyline */}
              {sparkData.areaPoints && (
                <polygon points={sparkData.areaPoints} fill="rgba(79, 70, 229, 0.08)" />
              )}
              <line
                x1={sparkData.padStart}
                y1={sparkData.baselineY}
                x2={sparkData.width - sparkData.padEnd}
                y2={sparkData.baselineY}
                stroke="#cbd5e1"
                strokeWidth="1"
              />
              {/* 200 kWh Protected Threshold Dashed Line */}
              <line
                x1={sparkData.padStart}
                y1={sparkData.y200}
                x2={sparkData.width - sparkData.padEnd}
                y2={sparkData.y200}
                stroke="#f59e0b"
                strokeWidth="1.75"
                strokeDasharray="6 4"
              />
              <text
                x={sparkData.padStart + 2}
                y={Math.max(12, sparkData.y200 - 5)}
                fontSize="10"
                fontWeight="700"
                fill="#b45309"
              >
                {isUrdu ? '200' : '200 kWh'}
              </text>

              {sparkData.polylinePoints && (
                <polyline
                  points={sparkData.polylinePoints}
                  fill="none"
                  stroke="#4F46E5"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {sparkData.points.map((pt) => {
                const pointColor = pt.isSpike ? '#F43F5E' : '#4F46E5';
                const isActive = activeSparkPoint?.idx === pt.idx;
                return (
                  <g
                    key={pt.idx}
                    tabIndex={0}
                    role="button"
                    aria-label={`${pt.labelEn}: ${pt.val} kWh`}
                    onMouseEnter={() => setInspectedSparkIdx(pt.idx)}
                    onFocus={() => setInspectedSparkIdx(pt.idx)}
                    onClick={() => setInspectedSparkIdx(pt.idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectedSparkIdx(pt.idx);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <title>
                      {`${pt.labelEn}: ${pt.val} kWh${pt.isSpike ? ' (>200 Protected Breach)' : ''}`}
                    </title>
                    <line
                      x1={pt.x}
                      y1={pt.y}
                      x2={pt.x}
                      y2={sparkData.baselineY}
                      stroke={pt.isSpike ? 'rgba(244, 63, 94, 0.28)' : 'rgba(79, 70, 229, 0.16)'}
                      strokeWidth={isActive ? '3' : '1.5'}
                    />
                    {pt.isSpike && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? '9' : '7.5'}
                        fill="rgba(244, 63, 94, 0.2)"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? '5.5' : '4.5'}
                      fill={pointColor}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                    {pt.isSpike && (
                      <text
                        x={pt.x}
                        y={Math.max(12, pt.y - 10)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="800"
                        fill="#F43F5E"
                      >
                        {pt.val}
                      </text>
                    )}
                    <text
                      x={pt.x}
                      y={sparkData.height - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isActive ? '800' : '600'}
                      fill={pt.isSpike ? '#F43F5E' : '#334155'}
                    >
                      {isUrdu ? pt.labelUr : pt.labelEn}
                    </text>
                  </g>
                );
              })}
            </svg>

            {activeSparkPoint && (
              <div className="hg-surface flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold">
                <span>
                  {isUrdu ? (
                    <>
                      ماہ <BdiNum>{activeSparkPoint.idx + 1}</BdiNum>:{' '}
                      <BdiNum>{activeSparkPoint.val}</BdiNum> یونٹ
                    </>
                  ) : (
                    <>
                      Month <BdiNum>{activeSparkPoint.labelEn}</BdiNum>:{' '}
                      <BdiNum>{activeSparkPoint.val} kWh</BdiNum>
                    </>
                  )}
                </span>
                <span className={activeSparkPoint.isSpike ? 'font-extrabold' : 'hg-muted'}>
                  {activeSparkPoint.isSpike
                    ? isUrdu
                      ? '200 یونٹ حد سے زائد — 6 ماہ کا پروٹیکٹڈ نقصان شروع'
                      : 'Breached >200 kWh — triggers 6-month Unprotected penalty'
                    : isUrdu
                      ? '200 یونٹ محفوظ حد کے اندر'
                      : 'Within <=200 kWh Protected threshold'}
                </span>
              </div>
            )}
          </div>

          {/* Chart.js Temperature Profile inside explicit relative fixed-height container */}
          <div className="hg-surface-alt rounded-xl border p-3">
            <div data-testid="cdd-chart-container" className="relative h-48 w-full">
              <canvas ref={chartCanvasRef} />
            </div>
          </div>

          <div className="hg-surface-alt rounded-xl border p-3 text-xs hg-muted">
            <span className="font-bold">
              {isUrdu ? 'CDD حساب کتاب: ' : 'How CDD Math Works: '}
            </span>
            {isUrdu
              ? 'CDD = max(0, T_avg − 24°C)۔ بنیادی لوڈ اور باقی موسمی درجہ حرارت کے مطابق شمار ہوتا ہے۔ سردیوں میں جب CDD صفر کے قریب ہو تو لکیری اندازہ استعمال ہوتا ہے۔'
              : 'CDD = max(0, T_avg − 24°C). Baseline uses U_base winter floor; remaining usage scales with elapsed vs. remaining cooling degree days. Winter with elapsed CDD <= 0.5 safely falls back to linear projection.'}
          </div>
        </div>
      </section>
    </div>
  );
}
