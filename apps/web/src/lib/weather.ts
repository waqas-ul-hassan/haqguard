import { buildOfflineDailyTempSeries } from '@haqguard/core';

export const WEATHER_FETCH_TIMEOUT_MS = 8_000;
export const WEATHER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface PakistanCity {
  id: string;
  nameEn: string;
  nameUr: string;
  lat: number;
  lon: number;
  disco: string;
  monthlyNormalsC: readonly number[];
}

export const PAKISTAN_CITIES: readonly PakistanCity[] = Object.freeze([
  { id: 'lahore', nameEn: 'Lahore', nameUr: 'لاہور', lat: 31.5204, lon: 74.3587, disco: 'LESCO', monthlyNormalsC: [12.8,15.6,20.8,26.8,31.6,33.9,31.7,30.8,29.4,25,19.3,14.3] },
  { id: 'karachi', nameEn: 'Karachi', nameUr: 'کراچی', lat: 24.8607, lon: 67.0011, disco: 'K-Electric', monthlyNormalsC: [18.5,20.8,24.9,28.4,30.8,31.6,30.4,29.2,29.1,28.2,24.1,19.9] },
  { id: 'islamabad', nameEn: 'Islamabad', nameUr: 'اسلام آباد', lat: 33.6844, lon: 73.0479, disco: 'IESCO', monthlyNormalsC: [10.4,13,18,23.6,28.9,31.8,30.2,29.1,27.1,22.3,16.5,11.7] },
  { id: 'rawalpindi', nameEn: 'Rawalpindi', nameUr: 'راولپنڈی', lat: 33.6007, lon: 73.0679, disco: 'IESCO', monthlyNormalsC: [10.8,13.3,18.4,24.0,29.2,32.1,30.7,29.5,27.5,22.8,16.9,12.1] },
  { id: 'faisalabad', nameEn: 'Faisalabad', nameUr: 'فیصل آباد', lat: 31.4504, lon: 73.135, disco: 'FESCO', monthlyNormalsC: [12.3,15.2,20.5,26.8,32,34.6,32.8,31.7,29.9,25.1,19.1,13.8] },
  { id: 'multan', nameEn: 'Multan', nameUr: 'ملتان', lat: 30.1575, lon: 71.5249, disco: 'MEPCO', monthlyNormalsC: [12.9,16,21.6,28.2,33.6,36.2,34.9,33.6,31.4,26.4,19.9,14.3] },
  { id: 'peshawar', nameEn: 'Peshawar', nameUr: 'پشاور', lat: 34.0151, lon: 71.5249, disco: 'PESCO', monthlyNormalsC: [11.2,13.7,18.4,24.1,29.9,33.4,32.6,31.3,29,23.7,17.6,12.6] },
  { id: 'quetta', nameEn: 'Quetta', nameUr: 'کوئٹا', lat: 30.1798, lon: 66.975, disco: 'QESCO', monthlyNormalsC: [4.2,6.6,11.7,17.5,22.8,27.1,28.6,27.3,22.6,15.9,9.9,5.4] },
  { id: 'hyderabad', nameEn: 'Hyderabad', nameUr: 'حیدرآباد', lat: 25.396, lon: 68.3578, disco: 'HESCO', monthlyNormalsC: [16.8,19.8,25.4,30.5,34.2,34.7,32.8,31.5,30.9,28.9,23.3,18.2] },
  { id: 'gujranwala', nameEn: 'Gujranwala', nameUr: 'گوجرانوالہ', lat: 32.1877, lon: 74.1945, disco: 'GEPCO', monthlyNormalsC: [12.1,14.8,20.1,26.2,31.4,33.8,32.0,31.1,29.2,24.5,18.5,13.5] },
  { id: 'sialkot', nameEn: 'Sialkot', nameUr: 'سیالکوٹ', lat: 32.4972, lon: 74.5307, disco: 'GEPCO', monthlyNormalsC: [11.8,14.5,19.6,25.7,30.8,33.2,31.5,30.5,28.7,24.0,18.0,13.1] },
  { id: 'sukkur', nameEn: 'Sukkur', nameUr: 'سکھر', lat: 27.7052, lon: 68.8574, disco: 'SEPCO', monthlyNormalsC: [14.1,17.0,22.8,29.1,34.1,36.5,35.1,33.8,31.8,27.0,20.4,15.2] }
]);

export interface CityForecastResult {
  source: 'open_meteo_live' | 'offline_seasonal_fallback';
  cityId: string;
  dailyAvgTempC: number[];
  dayLabels: string[];
  heatwaveAlert?: HeatwaveAlert;
}

export interface HeatwaveAlert {
  active: boolean;
  reason: string;
  peakTemperatureC: number;
}

function interpolateNormal(cityId: string, monthIndex0: number, cycleDays: number, cycleStartDate: string): number[] {
  const city = PAKISTAN_CITIES.find((item) => item.id === cityId) ?? PAKISTAN_CITIES[0]!;
  const start = new Date(`${cycleStartDate.slice(0, 10)}T12:00:00Z`);
  const startMonth = Number.isNaN(start.getTime()) ? monthIndex0 : start.getUTCMonth();
  const monthFraction = Number.isNaN(start.getTime()) ? 0 : start.getUTCDate() / 30;
  return Array.from({ length: cycleDays }, (_, idx) => {
    const monthOffset = Math.floor(monthFraction + idx / 30);
    const current = (startMonth + monthOffset) % 12;
    const next = (current + 1) % 12;
    const fractionWithinMonth = monthFraction + idx / 30 - monthOffset;
    const value =
      city.monthlyNormalsC[current]! * (1 - fractionWithinMonth) +
      city.monthlyNormalsC[next]! * fractionWithinMonth;
    return Number(value.toFixed(1));
  });
}

export function buildOfflineForecastSeries(
  cityId: string,
  monthIndex0: number,
  cycleDays = 30,
  cycleStartDate?: string
): CityForecastResult {
  const city = PAKISTAN_CITIES.find((item) => item.id === cityId);
  const startDate = cycleStartDate ?? `2026-${String(monthIndex0 + 1).padStart(2, '0')}-01`;
  const dailyAvgTempC = city
    ? interpolateNormal(cityId, monthIndex0, cycleDays, startDate)
    : buildOfflineDailyTempSeries(cityId, monthIndex0, cycleDays);
  const heatwaveAlert = detectHeatwaveAlert(dailyAvgTempC, city?.monthlyNormalsC[monthIndex0] ?? 30);
  return {
    source: 'offline_seasonal_fallback',
    cityId,
    dailyAvgTempC,
    dayLabels: dailyAvgTempC.map((_, idx) => `D${idx + 1}`),
    heatwaveAlert
  };
}

export function detectHeatwaveAlert(dailyAvgTempC: readonly number[], seasonalNormalC: number): HeatwaveAlert {
  const values = dailyAvgTempC.map((value) => (Number.isFinite(value) ? value : seasonalNormalC));
  const peak = values.length ? Math.max(...values) : seasonalNormalC;
  let consecutive = 0;
  let hasThreeHotDays = false;
  for (const temp of values) {
    consecutive = temp >= 38 ? consecutive + 1 : 0;
    if (consecutive >= 3) hasThreeHotDays = true;
  }
  const meanFive =
    values.slice(0, 5).reduce((sum, value) => sum + value, 0) /
    Math.max(1, Math.min(5, values.length));
  let reason = '';
  if (values.some((temp) => temp >= 40)) {
    reason = 'Any upcoming day reaches 40°C or above';
  } else if (hasThreeHotDays) {
    reason = 'Three or more consecutive days reach 38°C or above';
  } else if (meanFive - seasonalNormalC >= 3.5) {
    reason = '5-day mean is at least 3.5°C above seasonal normal';
  }
  return { active: Boolean(reason), reason, peakTemperatureC: peak };
}

export const heatwaveAlert = detectHeatwaveAlert;

const weatherCache = new Map<string, { expiresAt: number; profile: CityForecastResult }>();

export function clearWeatherCache(): void {
  weatherCache.clear();
}

export async function fetchCityWeatherProfile(
  cityId: string,
  cycleStartDate: string,
  cycleDays?: number,
  forceRefresh?: boolean
): Promise<CityForecastResult>;
export async function fetchCityWeatherProfile(
  cityId: string,
  cycleStartDate?: string,
  cycleDays?: number,
  forceRefresh = false
): Promise<CityForecastResult> {
  const safeCycleDays = Math.max(1, Math.round(cycleDays ?? 30));
  const city = PAKISTAN_CITIES.find((item) => item.id === cityId) ?? PAKISTAN_CITIES[0]!;
  const start = cycleStartDate ?? new Date().toISOString().slice(0, 10);
  const key = `${city.id}:${start}:${safeCycleDays}`;
  const cached = weatherCache.get(key);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.profile;
  }

  const parsedStart = new Date(`${start}T12:00:00Z`);
  const monthIndex = Number.isNaN(parsedStart.getTime())
    ? new Date().getUTCMonth()
    : parsedStart.getUTCMonth();
  const fallback = buildOfflineForecastSeries(city.id, monthIndex, safeCycleDays, start);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallback;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), WEATHER_FETCH_TIMEOUT_MS);
  try {
    const forecastDays = Math.max(1, Math.min(16, safeCycleDays));
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean&past_days=14&forecast_days=${forecastDays}&timezone=Asia%2FKarachi`;
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) return fallback;
    const data = (await response.json()) as {
      daily?: {
        time?: string[];
        temperature_2m_max?: Array<number | null>;
        temperature_2m_min?: Array<number | null>;
        temperature_2m_mean?: Array<number | null>;
      };
    };
    const maxes = data.daily?.temperature_2m_max ?? [];
    const mins = data.daily?.temperature_2m_min ?? [];
    const means = data.daily?.temperature_2m_mean ?? [];
    if (!means.length && (!maxes.length || !mins.length)) return fallback;
    let hasAnyLiveReading = false;
    const live = Array.from({ length: safeCycleDays }, (_, idx) => {
      const meanVal = means[idx];
      if (typeof meanVal === 'number' && Number.isFinite(meanVal)) {
        hasAnyLiveReading = true;
        return Number(meanVal.toFixed(1));
      }
      if (idx < maxes.length && idx < mins.length) {
        const maxVal = maxes[idx];
        const minVal = mins[idx];
        if (
          typeof maxVal === 'number' &&
          Number.isFinite(maxVal) &&
          typeof minVal === 'number' &&
          Number.isFinite(minVal)
        ) {
          hasAnyLiveReading = true;
          return Number(((maxVal + minVal) / 2).toFixed(1));
        }
      }
      return fallback.dailyAvgTempC[idx] ?? fallback.dailyAvgTempC.at(-1) ?? 30;
    });
    if (!hasAnyLiveReading) {
      return fallback;
    }
    const profile: CityForecastResult = {
      source: 'open_meteo_live',
      cityId: city.id,
      dailyAvgTempC: live,
      dayLabels: live.map((_, idx) => `D${idx + 1}`),
      heatwaveAlert: detectHeatwaveAlert(live, city.monthlyNormalsC[monthIndex] ?? 30)
    };
    weatherCache.set(key, { expiresAt: Date.now() + WEATHER_CACHE_TTL_MS, profile });
    return profile;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchOpenMeteoWithOfflineFallback(
  cityId: string,
  monthIndex0: number,
  cycleDays = 30,
  forceRefresh = true
): Promise<CityForecastResult> {
  const date = `2026-${String(monthIndex0 + 1).padStart(2, '0')}-01`;
  return fetchCityWeatherProfile(cityId, date, cycleDays, forceRefresh);
}
