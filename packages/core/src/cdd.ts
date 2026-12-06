import { NEPRA_DATA } from './data.js';
import type { BillAuditInput, CityClimateProfile, UtilityCode } from './schemas.js';
import { calculateBill } from './tariff.js';

export interface ThermalModelCalibration {
  uBase: number;
  kHeat: number;
  cityProfile: CityClimateProfile;
}

export interface CddPredictionInput {
  uBase: number;
  kHeat: number;
  cityId?: string;
  monthIndex0?: number;
  dailyAvgTempC?: number[];
  cycleDays?: number;
  meterStartReading: number;
  midMonthReading?: number;
  daysElapsed?: number;
}

export interface CddPredictionResult {
  totalCdd: number;
  elapsedCdd: number;
  remainingCdd: number;
  elapsedUnits: number | null;
  projectedRemainingUnits: number;
  projectedTotalUnits: number;
  naiveLinearUnits: number | null;
  calibrationAlpha: number;
  recommendedCheckDay: number;
  protectedRiskLevel: 'SAFE' | 'CAUTION' | 'DANGER';
  unitsHeadroomTo200: number;
}

export interface SixMonthCliffMonth {
  month: number;
  units: number;
  protectedBillPaisa: number;
  unprotectedBillPaisa: number;
  deltaPaisa: number;
}

export interface SixMonthProtectedCliffResult {
  months: SixMonthCliffMonth[];
  protectedSixMonthTotalPaisa: number;
  unprotectedSixMonthTotalPaisa: number;
  totalPenaltyPaisa: number;
  tariffAndGstPenaltyPaisa: number;
}

export interface ApplianceCutInput {
  applianceId: string;
  cutHoursPerDay: number;
  daysRemaining: number;
}

export interface ApplianceCutBreakdown {
  applianceId: string;
  nameEn: string;
  nameUr: string;
  watts: number;
  savedKwh: number;
}

export interface ApplianceSimulationResult {
  breakdowns: ApplianceCutBreakdown[];
  totalSavedKwh: number;
  projectedBeforeUnits: number;
  projectedAfterUnits: number;
  savedProtectedCliff: boolean;
  monthlyBillBeforePaisa: number;
  monthlyBillAfterPaisa: number;
  monthlyDirectSavingsPaisa: number;
  sixMonthPenaltyAvoidedPaisa: number;
}

export function getCityClimateProfile(cityId = 'lahore'): CityClimateProfile {
  const profiles = NEPRA_DATA.cddDefaults.cityClimateProfiles;
  return (
    profiles.find((p) => p.id === cityId.toLowerCase()) ?? profiles[0]!
  );
}

export function computeCoolingDegreeDays(dailyAvgTempC: readonly number[]): number {
  const base = NEPRA_DATA.cddDefaults.baseTempC;
  return dailyAvgTempC.reduce((sum, temp) => sum + Math.max(0, temp - base), 0);
}

export function buildOfflineDailyTempSeries(
  cityId = 'lahore',
  monthIndex0 = 5,
  cycleDays = NEPRA_DATA.cddDefaults.standardMonthDays
): number[] {
  const profile = getCityClimateProfile(cityId);
  const clampedMonth = Math.max(0, Math.min(11, monthIndex0));
  const avgTemp = profile.monthlyAvgTempC[clampedMonth] ?? 30;
  return Array.from({ length: cycleDays }, () => avgTemp);
}

export function calibrateHouseholdThermalModel(
  monthlyUnits12: readonly number[],
  cityId = 'lahore'
): ThermalModelCalibration {
  const profile = getCityClimateProfile(cityId);
  if (monthlyUnits12.length === 0) {
    return { uBase: 140, kHeat: 0.4, cityProfile: profile };
  }

  const uBase = Math.max(10, Math.min(...monthlyUnits12));
  const stdDays = NEPRA_DATA.cddDefaults.standardMonthDays;
  const baseTemp = NEPRA_DATA.cddDefaults.baseTempC;

  let excessUnitsSum = 0;
  let cddSum = 0;

  monthlyUnits12.forEach((units, idx) => {
    const monthlyTemp = profile.monthlyAvgTempC[idx % 12] ?? baseTemp;
    const monthlyCdd = Math.max(0, monthlyTemp - baseTemp) * stdDays;
    if (monthlyCdd > 0) {
      cddSum += monthlyCdd;
      excessUnitsSum += Math.max(0, units - uBase);
    }
  });

  const kHeat = cddSum > 0 ? Number((excessUnitsSum / cddSum).toFixed(3)) : 0;
  return { uBase, kHeat, cityProfile: profile };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

export function predictMonthUnitsWithCdd(
  input: CddPredictionInput
): CddPredictionResult {
  const { cddDefaults } = NEPRA_DATA;
  const cycleDays = input.cycleDays ?? cddDefaults.standardMonthDays;
  const temps =
    input.dailyAvgTempC && input.dailyAvgTempC.length > 0
      ? input.dailyAvgTempC
      : buildOfflineDailyTempSeries(input.cityId, input.monthIndex0 ?? 5, cycleDays);

  const daysElapsed = clamp(input.daysElapsed ?? 0, 0, temps.length);
  const dailyBase = input.uBase / Math.max(1, temps.length);
  const dailyWeights = temps.map(
    (t) => dailyBase + input.kHeat * Math.max(0, t - cddDefaults.baseTempC)
  );

  const totalCdd = computeCoolingDegreeDays(temps);
  const elapsedCdd = computeCoolingDegreeDays(temps.slice(0, daysElapsed));
  const remainingCdd = computeCoolingDegreeDays(temps.slice(daysElapsed));

  const predictedElapsed = dailyWeights
    .slice(0, daysElapsed)
    .reduce((sum, w) => sum + w, 0);
  const predictedRemaining = dailyWeights
    .slice(daysElapsed)
    .reduce((sum, w) => sum + w, 0);

  let elapsedUnits: number | null = null;
  let calibrationAlpha = 1;
  let projectedRemainingUnits = predictedRemaining;
  let projectedTotalUnits = predictedElapsed + predictedRemaining;
  let naiveLinearUnits: number | null = null;

  if (input.midMonthReading !== undefined && daysElapsed > 0) {
    elapsedUnits = Math.max(0, input.midMonthReading - input.meterStartReading);
    calibrationAlpha =
      predictedElapsed > 0 ? clamp(elapsedUnits / predictedElapsed, 0.35, 2.5) : 1;
    projectedRemainingUnits = predictedRemaining * calibrationAlpha;
    projectedTotalUnits = elapsedUnits + projectedRemainingUnits;
    naiveLinearUnits = Number(((elapsedUnits / daysElapsed) * temps.length).toFixed(1));
  }

  let recommendedCheckDay = cddDefaults.recommendedCheckWindowStartDay;
  let highestWindowTemp = -Infinity;
  for (
    let day = cddDefaults.recommendedCheckWindowStartDay;
    day <= Math.min(cddDefaults.recommendedCheckWindowEndDay, temps.length);
    day += 1
  ) {
    const t = temps[day - 1] ?? 0;
    if (t > highestWindowTemp) {
      highestWindowTemp = t;
      recommendedCheckDay = day;
    }
  }

  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const roundedProjected = normalizeZero(Number(projectedTotalUnits.toFixed(1)));
  const protectedRiskLevel: CddPredictionResult['protectedRiskLevel'] =
    roundedProjected > protectedCap
      ? 'DANGER'
      : roundedProjected >= protectedCap - 20
        ? 'CAUTION'
        : 'SAFE';

  return {
    totalCdd: normalizeZero(Number(totalCdd.toFixed(1))),
    elapsedCdd: normalizeZero(Number(elapsedCdd.toFixed(1))),
    remainingCdd: normalizeZero(Number(remainingCdd.toFixed(1))),
    elapsedUnits: elapsedUnits !== null ? normalizeZero(Number(elapsedUnits.toFixed(1))) : null,
    projectedRemainingUnits: normalizeZero(Number(projectedRemainingUnits.toFixed(1))),
    projectedTotalUnits: roundedProjected,
    naiveLinearUnits: naiveLinearUnits !== null ? normalizeZero(naiveLinearUnits) : null,
    calibrationAlpha: normalizeZero(Number(calibrationAlpha.toFixed(2))),
    recommendedCheckDay: normalizeZero(recommendedCheckDay),
    protectedRiskLevel,
    unitsHeadroomTo200: normalizeZero(Number((protectedCap - roundedProjected).toFixed(1)))
  };
}

export function computeSixMonthProtectedCliff(params: {
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  typicalMonthlyUnits?: number;
  spikeMonthUnits?: number;
  isFiler?: boolean;
}): SixMonthProtectedCliffResult {
  const utility = params.utility ?? 'LESCO';
  const sanctionedLoadKw = params.sanctionedLoadKw ?? 1;
  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const typicalUnits = Math.min(protectedCap, Math.max(100, params.typicalMonthlyUnits ?? 185));
  const spikeUnits = Math.max(protectedCap + 1, params.spikeMonthUnits ?? protectedCap + 1);
  const lookback = NEPRA_DATA.tariffs.protected.consecutiveMonthsRequired;
  const isFiler = params.isFiler ?? true;

  const baseInput: BillAuditInput = {
    utility,
    referenceNumber: '',
    billingMonth: '2026-06',
    billingDays: NEPRA_DATA.csmRules.standardBillingDays,
    phase: 1,
    sanctionedLoadKw,
    billedUnits: protectedCap,
    hasSixMonthProtectedHistory: true,
    isFiler,
    isCantonment: false,
    fpaPkrPerUnit: 0,
    qtaPkrPerUnit: 0,
    billedPtvFeePaisa: 0,
    meterStatusCode: 'NORMAL',
    isVacantPremises: false,
    billedDetectionOrAveragePaisa: 0,
    isTenantWithoutLandlordCnic: false,
    hasPendingWrittenComplaint: false,
    isGenuineHomeEventSpike: false,
    extractionSource: 'manual'
  };

  const months: SixMonthCliffMonth[] = [];
  let protectedSixMonthTotalPaisa = 0;
  let unprotectedSixMonthTotalPaisa = 0;
  let tariffAndGstPenaltyPaisa = 0;
  const gstBps = NEPRA_DATA.taxesAndSurcharges.gstBps;

  for (let m = 1; m <= lookback; m += 1) {
    const safeUnits = m === 1 ? protectedCap : typicalUnits;
    const cliffUnits = m === 1 ? spikeUnits : typicalUnits;

    const protectedBill = calculateBill({
      ...baseInput,
      billedUnits: safeUnits,
      hasSixMonthProtectedHistory: true
    });

    const unprotectedBill = calculateBill({
      ...baseInput,
      billedUnits: cliffUnits,
      hasSixMonthProtectedHistory: false
    });

    const protTariffWithGst = Math.round(
      ((protectedBill.energyCostPaisa + protectedBill.fixedChargePaisa) * (10000 + gstBps)) /
      10000
    );
    const unprotTariffWithGst = Math.round(
      ((unprotectedBill.energyCostPaisa + unprotectedBill.fixedChargePaisa) * (10000 + gstBps)) /
      10000
    );
    tariffAndGstPenaltyPaisa += unprotTariffWithGst - protTariffWithGst;

    const deltaPaisa = unprotectedBill.totalPayablePaisa - protectedBill.totalPayablePaisa;
    protectedSixMonthTotalPaisa += protectedBill.totalPayablePaisa;
    unprotectedSixMonthTotalPaisa += unprotectedBill.totalPayablePaisa;

    months.push({
      month: m,
      units: cliffUnits,
      protectedBillPaisa: protectedBill.totalPayablePaisa,
      unprotectedBillPaisa: unprotectedBill.totalPayablePaisa,
      deltaPaisa
    });
  }

  return {
    months,
    protectedSixMonthTotalPaisa,
    unprotectedSixMonthTotalPaisa,
    totalPenaltyPaisa: unprotectedSixMonthTotalPaisa - protectedSixMonthTotalPaisa,
    tariffAndGstPenaltyPaisa
  };
}

export const PAKISTANI_APPLIANCES = Object.freeze([
  Object.freeze({ id: 'inverter_ac_1_5t', nameEn: '1.5-Ton Inverter AC', nameUr: '1.5 ٹن انورٹر اے سی', watts: 1150, kw: 1.15, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'non_inverter_ac_1_5t', nameEn: '1.5-Ton Non-Inverter AC', nameUr: '1.5 ٹن نان-انورٹر اے سی', watts: 1800, kw: 1.8, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'electric_iron', nameEn: 'Electric Iron/Istri', nameUr: 'بجلی کی استری', watts: 1000, kw: 1, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'water_motor_1hp', nameEn: 'Water Motor 1HP', nameUr: '1 ہارس پاور پانی کی موٹر', watts: 750, kw: 0.75, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'air_cooler', nameEn: 'Room Air Cooler', nameUr: 'روم ایئر کولر', watts: 220, kw: 0.22, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'water_dispenser_hot', nameEn: 'Water Dispenser Hot Tap', nameUr: 'واٹر ڈسپینسر ہاٹ ٹاپ', watts: 800, kw: 0.8, defaultCutHoursPerDay: 0 }),
  Object.freeze({ id: 'extra_ceiling_fans_2x', nameEn: 'Extra Ceiling Fans 2×', nameUr: 'اضافی چھت کے پنکھے 2', watts: 150, kw: 0.15, defaultCutHoursPerDay: 0 })
]);

export type CddBreachStatus = 'SAFE' | 'WARNING' | 'BREACH';

export interface CddSavingsProjectionInput {
  projectedUnits: number;
  elapsedUnits?: number | null;
  elapsedDays?: number;
  cycleDays?: number;
  elapsedCdd?: number;
  remainingCdd?: number;
}

export interface CddSavingsProjection {
  linearProjectedUnits: number;
  cddProjectedUnits: number;
  deltaVsLinearKwh: number;
  breachStatus: CddBreachStatus;
  safeDailyBudgetKwh: number;
  projectedBreachDay: number | null;
}

export function cdd(tempC: number): number {
  return Math.max(0, tempC - 24);
}

export function projectWeatherWeightedSavings(input: CddSavingsProjectionInput): CddSavingsProjection {
  const cycleDays = Math.max(
    1,
    Math.round(Number.isFinite(input.cycleDays) ? (input.cycleDays as number) : 30)
  );
  const elapsedDays = Math.max(
    0,
    Math.min(cycleDays, Math.round(Number.isFinite(input.elapsedDays) ? (input.elapsedDays as number) : 0))
  );
  const elapsedUnits = Number.isFinite(input.elapsedUnits) ? Math.max(0, input.elapsedUnits as number) : 0;
  const fallbackProjected = Number.isFinite(input.projectedUnits) ? Math.max(0, input.projectedUnits) : 0;
  const baseloadShare = 0.35;

  const linearProjectedUnits = elapsedDays > 0
    ? Number(((elapsedUnits / elapsedDays) * cycleDays).toFixed(1))
    : Number(fallbackProjected.toFixed(1));

  const elapsedCdd = Number.isFinite(input.elapsedCdd) ? Math.max(0, input.elapsedCdd as number) : 0;
  const remainingCdd = Number.isFinite(input.remainingCdd) ? Math.max(0, input.remainingCdd as number) : 0;
  const remainingDays = Math.max(0, cycleDays - elapsedDays);

  let weatherWeightedUnits: number;
  if (elapsedCdd <= 0.5) {
    // Winter / zero-CDD safe fallback: avoid division by zero and use linear/projected baseline
    weatherWeightedUnits = elapsedDays > 0 ? linearProjectedUnits : fallbackProjected;
  } else if (elapsedDays > 0 && elapsedUnits > 0) {
    const baseloadRemaining = elapsedUnits * baseloadShare * (remainingDays / elapsedDays);
    const coolingRemaining = elapsedUnits * (1 - baseloadShare) * (remainingCdd / elapsedCdd);
    weatherWeightedUnits = Number(Math.max(0, elapsedUnits + baseloadRemaining + coolingRemaining).toFixed(1));
  } else {
    weatherWeightedUnits = Number(fallbackProjected.toFixed(1));
  }

  const normalized = Number.isFinite(weatherWeightedUnits)
    ? Math.max(weatherWeightedUnits, Number((fallbackProjected * baseloadShare).toFixed(1)))
    : linearProjectedUnits;

  const delta = normalizeZero(Number((normalized - linearProjectedUnits).toFixed(1)));
  const safeRemainingDays = Math.max(1, remainingDays);
  const dailyBudget =
    remainingDays > 0
      ? normalizeZero(Number(Math.max(0, (200 - elapsedUnits) / remainingDays).toFixed(1)))
      : 0;
  const breachStatus: CddBreachStatus = normalized > 200
    ? 'BREACH'
    : normalized >= 180
      ? 'WARNING'
      : 'SAFE';

  let breachDay: number | null = null;
  if (normalized > 200 && elapsedDays > 0) {
    if (elapsedUnits >= 200) {
      breachDay = elapsedDays;
    } else {
      const projectedRemainingDailyRate = Math.max(0.1, (normalized - elapsedUnits) / safeRemainingDays);
      const daysToBreach = Math.ceil((200 - elapsedUnits) / projectedRemainingDailyRate);
      breachDay = Math.min(cycleDays, elapsedDays + Math.max(1, daysToBreach));
    }
  }

  return {
    linearProjectedUnits: normalizeZero(linearProjectedUnits),
    cddProjectedUnits: normalizeZero(Number(normalized.toFixed(1))),
    deltaVsLinearKwh: delta,
    breachStatus,
    safeDailyBudgetKwh: dailyBudget,
    projectedBreachDay: breachDay !== null ? normalizeZero(breachDay) : null
  };
}

export interface SixMonthPenaltyMonth {
  monthIndex: number;
  protectedBillRs: number;
  nonProtectedBillMinRs: number;
  nonProtectedBillMaxRs: number;
  cumulativePenaltyMinRs: number;
  cumulativePenaltyMaxRs: number;
}

export interface SixMonthPenaltyResult {
  penaltyMinRs: number;
  penaltyMaxRs: number;
  whatIfBreach: SixMonthPenaltyMonth[];
}

export function calculateSixMonthPenalty(projectedUnits: number): SixMonthPenaltyResult {
  const units = Number.isFinite(projectedUnits) ? Math.max(0, projectedUnits) : 0;
  if (units <= 200) {
    return { penaltyMinRs: 0, penaltyMaxRs: 0, whatIfBreach: [] };
  }

  const cliff = computeSixMonthProtectedCliff({
    utility: 'IESCO',
    sanctionedLoadKw: 2,
    typicalMonthlyUnits: 200,
    spikeMonthUnits: units,
    isFiler: true
  });
  const minSeries = computeSixMonthProtectedCliff({
    utility: 'IESCO',
    sanctionedLoadKw: 1,
    typicalMonthlyUnits: 180,
    spikeMonthUnits: units,
    isFiler: true
  });

  let cumulativeMin = 0;
  let cumulativeMax = 0;
  const whatIfBreach = cliff.months.map((month, idx) => {
    const protectedBillRs = month.protectedBillPaisa / 100;
    const nonProtectedMaxRs = month.unprotectedBillPaisa / 100;
    const nonProtectedMinRs = minSeries.months[idx]?.unprotectedBillPaisa
      ? minSeries.months[idx]!.unprotectedBillPaisa / 100
      : nonProtectedMaxRs;
    cumulativeMin += Math.max(0, nonProtectedMinRs - protectedBillRs);
    cumulativeMax += Math.max(0, nonProtectedMaxRs - protectedBillRs);
    return {
      monthIndex: idx + 1,
      protectedBillRs: Number(protectedBillRs.toFixed(2)),
      nonProtectedBillMinRs: Number(nonProtectedMinRs.toFixed(2)),
      nonProtectedBillMaxRs: Number(nonProtectedMaxRs.toFixed(2)),
      cumulativePenaltyMinRs: Number(cumulativeMin.toFixed(2)),
      cumulativePenaltyMaxRs: Number(cumulativeMax.toFixed(2))
    };
  });

  const penaltyMinRs = whatIfBreach.at(-1)?.cumulativePenaltyMinRs ?? 0;
  const penaltyMaxRs = whatIfBreach.at(-1)?.cumulativePenaltyMaxRs ?? 0;
  return {
    penaltyMinRs: Number(penaltyMinRs.toFixed(2)),
    penaltyMaxRs: Number(penaltyMaxRs.toFixed(2)),
    whatIfBreach
  };
}

export interface ApplianceCutResult {
  kwhSavedRemaining: number;
  simulatedUnits: number;
  rescuesProtectedStatus: boolean;
  directEnergySavingsRs: number;
  sixMonthPenaltyAvoidedMinRs: number;
  sixMonthPenaltyAvoidedMaxRs: number;
  totalSixMonthSavingsMinRs: number;
  totalSixMonthSavingsMaxRs: number;
}

export function simulateApplianceCuts(params: {
  projectedUnits: number;
  cutHoursPerDay: Partial<Record<string, number>>;
  daysRemaining: number;
}): ApplianceCutResult;
export function simulateApplianceCuts(params: {
  projectedUnits: number;
  cuts: readonly ApplianceCutInput[];
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  hasSixMonthProtectedHistory?: boolean;
  isFiler?: boolean;
}): ApplianceSimulationResult;
export function simulateApplianceCuts(params: {
  projectedUnits: number;
  cutHoursPerDay?: Partial<Record<string, number>>;
  daysRemaining?: number;
  cuts?: readonly ApplianceCutInput[];
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  hasSixMonthProtectedHistory?: boolean;
  isFiler?: boolean;
}): ApplianceCutResult | ApplianceSimulationResult {
  if (params.cutHoursPerDay && params.daysRemaining !== undefined) {
    const days = Math.max(0, params.daysRemaining);
    let kwh = 0;
    for (const app of PAKISTANI_APPLIANCES) {
      const hours = Math.max(0, params.cutHoursPerDay[app.id] ?? 0);
      kwh += (app.watts * hours * days) / 1000;
    }
    kwh = normalizeZero(Number(kwh.toFixed(2)));
    const before = normalizeZero(Math.max(0, params.projectedUnits));
    const simulated = normalizeZero(Number(Math.max(0, before - kwh).toFixed(1)));
    const rescue = simulated <= NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;

    const unprotectedSlabs = NEPRA_DATA.tariffs.unprotected.slabs;
    const lookupUnits = Math.max(1, Math.ceil(before));
    const matchedSlab =
      unprotectedSlabs.find((s) => s.maxUnits === null || lookupUnits <= s.maxUnits) ??
      unprotectedSlabs[unprotectedSlabs.length - 1]!;
    const marginalRatePkr =
      ((matchedSlab.ratePaisa + NEPRA_DATA.tariffs.unprotected.fcSurchargePaisaPerUnit) *
        (1 + NEPRA_DATA.taxesAndSurcharges.gstBps / 10_000)) /
      100;
    const direct = normalizeZero(Number((kwh * marginalRatePkr).toFixed(2)));

    const beforePenalty = calculateSixMonthPenalty(before);
    const afterPenalty = calculateSixMonthPenalty(simulated);
    const avoidMin = Math.max(0, beforePenalty.penaltyMinRs - afterPenalty.penaltyMinRs);
    const avoidMax = Math.max(0, beforePenalty.penaltyMaxRs - afterPenalty.penaltyMaxRs);
    return {
      kwhSavedRemaining: kwh,
      simulatedUnits: simulated,
      rescuesProtectedStatus: rescue,
      directEnergySavingsRs: direct,
      sixMonthPenaltyAvoidedMinRs: normalizeZero(Number(avoidMin.toFixed(2))),
      sixMonthPenaltyAvoidedMaxRs: normalizeZero(Number(avoidMax.toFixed(2))),
      totalSixMonthSavingsMinRs: normalizeZero(Number((direct + avoidMin).toFixed(2))),
      totalSixMonthSavingsMaxRs: normalizeZero(Number((direct + avoidMax).toFixed(2)))
    };
  }

  // Legacy-compatible implementation retained for existing UI and tests.
  const cuts = params.cuts ?? [];
  const catalog = [
    ...NEPRA_DATA.cddDefaults.appliances,
    ...PAKISTANI_APPLIANCES
      .filter((app) => !NEPRA_DATA.cddDefaults.appliances.some((legacy) => legacy.id === app.id))
      .map((app) => ({ id: app.id, nameEn: app.nameEn, nameUr: app.nameUr, watts: app.watts, defaultCutHoursPerDay: app.defaultCutHoursPerDay }))
  ];
  const breakdowns: ApplianceCutBreakdown[] = [];
  let totalSavedKwh = 0;
  for (const cut of cuts) {
    const spec = catalog.find((item) => item.id === cut.applianceId);
    if (!spec || cut.cutHoursPerDay <= 0 || cut.daysRemaining <= 0) continue;
    const saved = normalizeZero(Number(((spec.watts * cut.cutHoursPerDay * cut.daysRemaining) / 1000).toFixed(2)));
    totalSavedKwh += saved;
    breakdowns.push({ applianceId: spec.id, nameEn: spec.nameEn, nameUr: spec.nameUr, watts: spec.watts, savedKwh: saved });
  }
  totalSavedKwh = normalizeZero(Number(totalSavedKwh.toFixed(1)));
  const projectedBeforeUnits = normalizeZero(Math.max(0, Math.round(params.projectedUnits)));
  const projectedAfterUnits = normalizeZero(Math.max(0, Math.round(params.projectedUnits - totalSavedKwh)));
  const utility = params.utility ?? 'LESCO';
  const sanctionedLoadKw = params.sanctionedLoadKw ?? 1;
  const isFiler = params.isFiler ?? true;
  const baseInput: BillAuditInput = {
    utility, referenceNumber: '', billingMonth: '2026-06', billingDays: 30, phase: 1,
    sanctionedLoadKw, billedUnits: projectedBeforeUnits, hasSixMonthProtectedHistory: params.hasSixMonthProtectedHistory ?? true,
    isFiler, isCantonment: false, fpaPkrPerUnit: 0, qtaPkrPerUnit: 0, billedPtvFeePaisa: 0,
    meterStatusCode: 'NORMAL', isVacantPremises: false, billedDetectionOrAveragePaisa: 0,
    isTenantWithoutLandlordCnic: false, hasPendingWrittenComplaint: false, isGenuineHomeEventSpike: false, extractionSource: 'manual'
  };
  const billBefore = calculateBill({ ...baseInput, billedUnits: projectedBeforeUnits });
  const billAfter = calculateBill({ ...baseInput, billedUnits: projectedAfterUnits });
  const cap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const savedProtectedCliff = (params.hasSixMonthProtectedHistory ?? true) && projectedBeforeUnits > cap && projectedAfterUnits <= cap;
  const avoided = savedProtectedCliff
    ? computeSixMonthProtectedCliff({ utility, sanctionedLoadKw, spikeMonthUnits: projectedBeforeUnits, typicalMonthlyUnits: Math.min(cap, Math.max(150, projectedAfterUnits)), isFiler }).totalPenaltyPaisa
    : 0;
  return {
    breakdowns,
    totalSavedKwh,
    projectedBeforeUnits,
    projectedAfterUnits,
    savedProtectedCliff,
    monthlyBillBeforePaisa: normalizeZero(billBefore.totalPayablePaisa),
    monthlyBillAfterPaisa: normalizeZero(billAfter.totalPayablePaisa),
    monthlyDirectSavingsPaisa: normalizeZero(Math.max(0, billBefore.totalPayablePaisa - billAfter.totalPayablePaisa)),
    sixMonthPenaltyAvoidedPaisa: normalizeZero(avoided)
  };
}

export function computeMinimumRescuePlan(params: {
  projectedUnits: number;
  daysRemaining: number;
}): Array<{ applianceId: string; nameEn: string; nameUr: string; cutHoursPerDay: number }> {
  const result: Array<{ applianceId: string; nameEn: string; nameUr: string; cutHoursPerDay: number }> = [];
  let remaining = Math.max(0, params.projectedUnits - 200);
  for (const app of PAKISTANI_APPLIANCES) {
    if (remaining <= 0) break;
    const savedPerHour = app.watts * Math.max(0, params.daysRemaining) / 1000;
    if (savedPerHour <= 0) continue;
    const hours = Math.min(8, Number((remaining / savedPerHour).toFixed(1)));
    if (hours > 0) {
      remaining -= savedPerHour * hours;
      result.push({ applianceId: app.id, nameEn: app.nameEn, nameUr: app.nameUr, cutHoursPerDay: hours });
    }
  }
  return result;
}

export function buildPowerSmartIcs(params: {
  cycleStartDateIso?: string;
  todayIso?: string;
  reminderDateIso?: string;
  cycleDays?: number;
  utility: UtilityCode;
  disco?: string;
  city?: string;
  referenceNumber?: string;
  safeDailyBudgetKwh?: number;
  targetUnits?: number;
  activeApplianceCuts?: readonly string[];
}): string {
  const start = new Date(`${params.cycleStartDateIso ?? params.todayIso ?? params.reminderDateIso ?? '2026-06-01'}T12:00:00Z`);
  if (Number.isNaN(start.getTime())) throw new Error('Invalid cycle start date');
  const day25 = new Date(start.getTime() + 24 * 86_400_000);
  const day30 = new Date(start.getTime() + 29 * 86_400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = fmt(start) + 'T040000Z';
  const ref = params.referenceNumber ? ` Ref ${params.referenceNumber}` : '';
  const location = [params.city, params.disco ?? params.utility].filter(Boolean).join(' / ');
  const target = params.targetUnits ?? 200;
  const budget = Number.isFinite(params.safeDailyBudgetKwh) ? Number(params.safeDailyBudgetKwh).toFixed(2) : '6.67';
  const cuts = params.activeApplianceCuts?.join(', ') || 'None';
  const desc = `<= ${target} kWh target; safe daily budget ${budget} kWh; active cuts: ${cuts}.${ref}`;
  const uidBase = `haqguard-${params.utility.toLowerCase()}-${fmt(start)}`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HaqGuard//Power Smart Day-25 and Day-30//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${uidBase}-day25@haqguard.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${fmt(day25)}`, 'SUMMARY:Day-25 Power Smart Pre-Check', `DESCRIPTION:${desc}`, `LOCATION:${location}`, 'BEGIN:VALARM', 'TRIGGER:-PT24H', 'ACTION:DISPLAY', 'DESCRIPTION:Day-25 meter pre-check', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', `UID:${uidBase}-day30@haqguard.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${fmt(day30)}`, 'SUMMARY:Day-30 Power Smart Meter Snapshot', `DESCRIPTION:Submit the wall-meter snapshot in the Power Smart App. ${desc}`, `LOCATION:${location}`, 'BEGIN:VALARM', 'TRIGGER:-PT24H', 'ACTION:DISPLAY', 'DESCRIPTION:Day-30 meter snapshot', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'
  ];
  return lines.join('\r\n') + '\r\n';
}

export function generatePowerSmartIcs(params: {
  reminderDateIso: string;
  utility: UtilityCode;
  referenceNumber?: string;
}): string {
  const cleanDate = params.reminderDateIso.slice(0, 10).replace(/-/g, '');
  const refNote = params.referenceNumber ? ` Ref ${params.referenceNumber}` : '';
  const uid = `haqguard-${params.utility.toLowerCase()}-${cleanDate}@haqguard.local`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HaqGuard//Power Smart Day-30 Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${cleanDate}T040000Z`,
    `DTSTART;VALUE=DATE:${cleanDate}`,
    `SUMMARY:HaqGuard Day-30 Power Smart App Meter Reading (${params.utility})`,
    `DESCRIPTION:Submit your wall-meter photo on the Power Smart App on Day 30 to avoid CSM 6.1.1.1 >30-day cycle drift.${refNote}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n') + '\r\n';
}
