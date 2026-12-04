import {
  buildOfflineDailyTempSeries,
  getCityClimateProfile
} from '@haqguard/core';

export interface CityForecastResult {
  source: 'open_meteo_live' | 'offline_seasonal_fallback';
  cityId: string;
  dailyAvgTempC: number[];
  dayLabels: string[];
}

export function buildOfflineForecastSeries(
  cityId: string,
  monthIndex0: number,
  cycleDays = 30
): CityForecastResult {
  const dailyAvgTempC = buildOfflineDailyTempSeries(cityId, monthIndex0, cycleDays);
  const dayLabels = dailyAvgTempC.map((_, idx) => `D${idx + 1}`);
  return {
    source: 'offline_seasonal_fallback',
    cityId,
    dailyAvgTempC,
    dayLabels
  };
}

export async function fetchOpenMeteoWithOfflineFallback(
  cityId: string,
  monthIndex0: number,
  cycleDays = 30
): Promise<CityForecastResult> {
  const fallback = buildOfflineForecastSeries(cityId, monthIndex0, cycleDays);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallback;
  }

  const profile = getCityClimateProfile(cityId);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${profile.lat}&longitude=${profile.lon}&daily=temperature_2m_max,temperature_2m_min&forecast_days=16&timezone=Asia%2FKarachi`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!res.ok) {
      return fallback;
    }

    const data = (await res.json()) as {
      daily?: {
        time?: string[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    };

    const maxTemps = data.daily?.temperature_2m_max ?? [];
    const minTemps = data.daily?.temperature_2m_min ?? [];
    if (maxTemps.length === 0 || minTemps.length === 0) {
      return fallback;
    }

    const liveMeans: number[] = [];
    const len = Math.min(maxTemps.length, minTemps.length);
    for (let i = 0; i < len; i += 1) {
      liveMeans.push(Number((((maxTemps[i] ?? 30) + (minTemps[i] ?? 22)) / 2).toFixed(1)));
    }

    const padded = Array.from({ length: cycleDays }, (_, idx) =>
      idx < liveMeans.length
        ? liveMeans[idx]!
        : fallback.dailyAvgTempC[idx] ?? liveMeans[liveMeans.length - 1]!
    );

    return {
      source: 'open_meteo_live',
      cityId,
      dailyAvgTempC: padded,
      dayLabels: padded.map((_, idx) => `D${idx + 1}`)
    };
  } catch {
    clearTimeout(timeoutId);
    return fallback;
  }
}
