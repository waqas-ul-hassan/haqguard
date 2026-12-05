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
  const roundedProjected = Number(projectedTotalUnits.toFixed(1));
  const protectedRiskLevel: CddPredictionResult['protectedRiskLevel'] =
    roundedProjected > protectedCap
      ? 'DANGER'
      : roundedProjected >= protectedCap - 20
        ? 'CAUTION'
        : 'SAFE';

  return {
    totalCdd: Number(totalCdd.toFixed(1)),
    elapsedCdd: Number(elapsedCdd.toFixed(1)),
    remainingCdd: Number(remainingCdd.toFixed(1)),
    elapsedUnits: elapsedUnits !== null ? Number(elapsedUnits.toFixed(1)) : null,
    projectedRemainingUnits: Number(projectedRemainingUnits.toFixed(1)),
    projectedTotalUnits: roundedProjected,
    naiveLinearUnits,
    calibrationAlpha: Number(calibrationAlpha.toFixed(2)),
    recommendedCheckDay,
    protectedRiskLevel,
    unitsHeadroomTo200: Number((protectedCap - roundedProjected).toFixed(1))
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

export function simulateApplianceCuts(params: {
  projectedUnits: number;
  cuts: readonly ApplianceCutInput[];
  utility?: UtilityCode;
  sanctionedLoadKw?: number;
  hasSixMonthProtectedHistory?: boolean;
  isFiler?: boolean;
}): ApplianceSimulationResult {
  const catalog = NEPRA_DATA.cddDefaults.appliances;
  const breakdowns: ApplianceCutBreakdown[] = [];
  let totalSavedKwh = 0;

  for (const cut of params.cuts) {
    const spec = catalog.find((item) => item.id === cut.applianceId);
    if (!spec || cut.cutHoursPerDay <= 0 || cut.daysRemaining <= 0) {
      continue;
    }
    const savedKwh = Number(
      ((spec.watts * cut.cutHoursPerDay * cut.daysRemaining) / 1000).toFixed(2)
    );
    totalSavedKwh += savedKwh;
    breakdowns.push({
      applianceId: spec.id,
      nameEn: spec.nameEn,
      nameUr: spec.nameUr,
      watts: spec.watts,
      savedKwh
    });
  }

  totalSavedKwh = Number(totalSavedKwh.toFixed(1));
  const projectedBeforeUnits = Math.max(0, Math.round(params.projectedUnits));
  const projectedAfterUnits = Math.max(0, Math.round(params.projectedUnits - totalSavedKwh));
  const hasProtected = params.hasSixMonthProtectedHistory ?? true;
  const utility = params.utility ?? 'LESCO';
  const sanctionedLoadKw = params.sanctionedLoadKw ?? 1;
  const isFiler = params.isFiler ?? true;

  const baseInput: BillAuditInput = {
    utility,
    referenceNumber: '',
    billingMonth: '2026-06',
    billingDays: NEPRA_DATA.csmRules.standardBillingDays,
    phase: 1,
    sanctionedLoadKw,
    billedUnits: projectedBeforeUnits,
    hasSixMonthProtectedHistory: hasProtected,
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

  const billBefore = calculateBill({ ...baseInput, billedUnits: projectedBeforeUnits });
  const billAfter = calculateBill({ ...baseInput, billedUnits: projectedAfterUnits });

  const protectedCap = NEPRA_DATA.tariffs.protected.maxConsecutiveUnits;
  const savedProtectedCliff =
    hasProtected && projectedBeforeUnits > protectedCap && projectedAfterUnits <= protectedCap;

  const sixMonthPenaltyAvoidedPaisa = savedProtectedCliff
    ? computeSixMonthProtectedCliff({
        utility,
        sanctionedLoadKw,
        spikeMonthUnits: projectedBeforeUnits,
        typicalMonthlyUnits: Math.min(protectedCap, Math.max(150, projectedAfterUnits)),
        isFiler
      }).totalPenaltyPaisa
    : 0;

  return {
    breakdowns,
    totalSavedKwh,
    projectedBeforeUnits,
    projectedAfterUnits,
    savedProtectedCliff,
    monthlyBillBeforePaisa: billBefore.totalPayablePaisa,
    monthlyBillAfterPaisa: billAfter.totalPayablePaisa,
    monthlyDirectSavingsPaisa: Math.max(
      0,
      billBefore.totalPayablePaisa - billAfter.totalPayablePaisa
    ),
    sixMonthPenaltyAvoidedPaisa
  };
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
  ].join('\r\n');
}
