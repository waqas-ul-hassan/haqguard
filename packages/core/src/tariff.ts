import { NEPRA_DATA, getUtilityInfo } from './data.js';
import type { BillAuditInput, TariffCategory, TariffSlab } from './schemas.js';

export interface TariffLineItem {
  label: string;
  units: number;
  ratePaisa: number;
  amountPaisa: number;
}

export interface BillCalculationBreakdown {
  category: TariffCategory;
  slabLabel: string;
  billingDays: number;
  proRataApplied: boolean;
  normalizedUnits30d: number;
  carryForwardUnits: number;
  billedUnits: number;
  includeProvincialED: boolean;
  lineItems: TariffLineItem[];
  energyCostPaisa: number;
  fixedChargePaisa: number;
  minChargeTopUpPaisa: number;
  fcSurchargePaisa: number;
  fpaPaisa: number;
  qtaPaisa: number;
  adjPaisa: number;
  electricityDutyPaisa: number;
  gstPaisa: number;
  sec235IncomeTaxPaisa: number;
  ptvFeePaisa: number;
  muctPaisa: number;
  totalPayablePaisa: number;
}

export interface BillComparisonResult {
  expected: BillCalculationBreakdown;
  naiveWithoutProRata: BillCalculationBreakdown;
  proRataOverchargePaisa: number;
  billedVariancePaisa: number | null;
  ptvViolationPaisa: number;
  protectedStatusLostByDaysTrap: boolean;
}

function findSlabForUnits(slabs: readonly TariffSlab[], unitsForLookup: number): TariffSlab {
  if (unitsForLookup <= 0) {
    return slabs[0]!;
  }
  for (const slab of slabs) {
    if (slab.maxUnits === null || unitsForLookup <= slab.maxUnits) {
      return slab;
    }
  }
  return slabs[slabs.length - 1]!;
}

function resolveMuctPaisa(unitsForLookup: number, input: BillAuditInput): number {
  const utilityInfo = getUtilityInfo(input.utility);
  if (!utilityInfo.muctApplicable || input.isCantonment) {
    return 0;
  }
  const roundedUnits = Math.max(0, Math.ceil(unitsForLookup));
  for (const slab of NEPRA_DATA.taxesAndSurcharges.keMuctSlabs) {
    if (slab.maxUnits === null || roundedUnits <= slab.maxUnits) {
      return slab.feePaisa;
    }
  }
  return 0;
}

export function resolveTariffCategory(
  input: BillAuditInput,
  unitsForCategoryLookup: number
): TariffCategory {
  const { tariffs } = NEPRA_DATA;

  if (
    input.sanctionedLoadKw >= tariffs.tou.minSanctionedLoadKw ||
    (input.peakUnits !== undefined && input.offPeakUnits !== undefined)
  ) {
    return 'tou';
  }

  const eligibleForLifeline =
    input.sanctionedLoadKw <= tariffs.lifeline.maxSanctionedLoadKw &&
    input.phase === tariffs.lifeline.requiredPhase &&
    input.twelveMonthMaxUnits !== undefined &&
    input.twelveMonthMaxUnits <= tariffs.lifeline.maxHistoricalUnits &&
    unitsForCategoryLookup <= tariffs.lifeline.maxHistoricalUnits;

  if (eligibleForLifeline) {
    return 'lifeline';
  }

  const hasHistoryArray =
    input.sixMonthUnitsHistory !== undefined && input.sixMonthUnitsHistory.length > 0;
  const sixMonthHistoryEligible = hasHistoryArray
    ? input.sixMonthUnitsHistory!.length >= tariffs.protected.consecutiveMonthsRequired &&
      input.sixMonthUnitsHistory!.every(
        (units) => units <= tariffs.protected.maxConsecutiveUnits
      )
    : input.hasSixMonthProtectedHistory;

  const eligibleForProtected =
    input.sanctionedLoadKw < tariffs.protected.maxSanctionedLoadKwExclusive &&
    sixMonthHistoryEligible &&
    unitsForCategoryLookup <= tariffs.protected.maxConsecutiveUnits;

  if (eligibleForProtected) {
    return 'protected';
  }

  return 'unprotected';
}

function calculateBreakdownCore(
  input: BillAuditInput,
  useProRata: boolean
): BillCalculationBreakdown {
  const { tariffs, taxesAndSurcharges, csmRules } = NEPRA_DATA;
  const standardDays = csmRules.standardBillingDays;
  const effectiveProRata = useProRata && input.billingDays > standardDays;
  const proRataRatio = effectiveProRata ? input.billingDays / standardDays : 1;
  const rawNormalized30d = effectiveProRata
    ? (input.billedUnits * standardDays) / input.billingDays
    : input.billedUnits;

  const lookupUnits = effectiveProRata
    ? Math.floor(rawNormalized30d)
    : Math.ceil(rawNormalized30d);
  const carryForwardUnits = effectiveProRata
    ? Math.max(0, Math.round(input.billedUnits - Math.floor(rawNormalized30d)))
    : 0;
  const category = resolveTariffCategory(input, lookupUnits);

  const lineItems: TariffLineItem[] = [];
  let energyCostPaisa = 0;
  let fixedChargePaisa = 0;
  let fcRatePerUnit = 0;
  let slabLabel = '';
  let minChargeApplicablePaisa =
    input.phase === 3 ? tariffs.unprotected.minCharge3PhPaisa : tariffs.unprotected.minCharge1PhPaisa;

  if (category === 'tou') {
    const peakUnits = input.peakUnits ?? 0;
    const offPeakUnits =
      input.offPeakUnits ?? Math.max(0, input.billedUnits - peakUnits);
    const totalTouUnits = peakUnits + offPeakUnits;
    const peakPaisa = Math.round(peakUnits * tariffs.tou.peakRatePaisa);
    const offPeakPaisa = Math.round(offPeakUnits * tariffs.tou.offPeakRatePaisa);
    energyCostPaisa = peakPaisa + offPeakPaisa;

    const chargeableKw = Math.max(
      input.sanctionedLoadKw * tariffs.tou.fixedChargeLoadRatio,
      input.mdiKw ?? 0
    );
    fixedChargePaisa = Math.round(chargeableKw * tariffs.tou.fixedChargePerKwPaisa * proRataRatio);
    fcRatePerUnit = tariffs.tou.fcSurchargePaisaPerUnit;
    slabLabel = 'ToU Peak/Off-Peak';
    minChargeApplicablePaisa = tariffs.tou.minCharge3PhPaisa;

    if (peakUnits > 0) {
      lineItems.push({
        label: 'Peak Units',
        units: peakUnits,
        ratePaisa: tariffs.tou.peakRatePaisa,
        amountPaisa: peakPaisa
      });
    }
    if (offPeakUnits > 0 || totalTouUnits === 0) {
      lineItems.push({
        label: 'Off-Peak Units',
        units: offPeakUnits,
        ratePaisa: tariffs.tou.offPeakRatePaisa,
        amountPaisa: offPeakPaisa
      });
    }
  } else if (category === 'lifeline') {
    const slab = findSlabForUnits(tariffs.lifeline.slabs, lookupUnits);
    energyCostPaisa = Math.round(input.billedUnits * slab.ratePaisa);
    fixedChargePaisa = tariffs.lifeline.fixedChargePerKwPaisa;
    fcRatePerUnit = tariffs.lifeline.fcSurchargePaisaPerUnit;
    slabLabel = `Lifeline ${slab.label}`;
    minChargeApplicablePaisa =
      input.phase === 3 ? tariffs.lifeline.minCharge3PhPaisa : tariffs.lifeline.minCharge1PhPaisa;

    lineItems.push({
      label: `Lifeline (${slab.label})`,
      units: input.billedUnits,
      ratePaisa: slab.ratePaisa,
      amountPaisa: energyCostPaisa
    });
  } else if (category === 'protected') {
    const slab1 = tariffs.protected.slabs[0]!;
    const slab2 = tariffs.protected.slabs[1]!;
    const reachedSlab = findSlabForUnits(tariffs.protected.slabs, lookupUnits);
    fcRatePerUnit = tariffs.protected.fcSurchargePaisaPerUnit;
    slabLabel = `Protected ${reachedSlab.label}`;
    minChargeApplicablePaisa =
      input.phase === 3 ? tariffs.protected.minCharge3PhPaisa : tariffs.protected.minCharge1PhPaisa;

    const scaledFirstSlabCap = (slab1.maxUnits ?? 100) * proRataRatio;
    if (input.billedUnits <= scaledFirstSlabCap) {
      energyCostPaisa = Math.round(input.billedUnits * slab1.ratePaisa);
      lineItems.push({
        label: `Protected (${slab1.label})`,
        units: input.billedUnits,
        ratePaisa: slab1.ratePaisa,
        amountPaisa: energyCostPaisa
      });
    } else {
      const firstUnits = scaledFirstSlabCap;
      const secondUnits = Math.max(0, input.billedUnits - firstUnits);
      const firstPaisa = Math.round(firstUnits * slab1.ratePaisa);
      const secondPaisa = Math.round(secondUnits * slab2.ratePaisa);
      energyCostPaisa = firstPaisa + secondPaisa;
      lineItems.push(
        {
          label: `Protected (${slab1.label})`,
          units: Number(firstUnits.toFixed(2)),
          ratePaisa: slab1.ratePaisa,
          amountPaisa: firstPaisa
        },
        {
          label: `Protected (${slab2.label})`,
          units: Number(secondUnits.toFixed(2)),
          ratePaisa: slab2.ratePaisa,
          amountPaisa: secondPaisa
        }
      );
    }
    fixedChargePaisa = Math.round(
      input.sanctionedLoadKw * reachedSlab.fixedChargePerKwPaisa * proRataRatio
    );
  } else {
    const slab = findSlabForUnits(tariffs.unprotected.slabs, lookupUnits);
    energyCostPaisa = Math.round(input.billedUnits * slab.ratePaisa);
    fixedChargePaisa = Math.round(input.sanctionedLoadKw * slab.fixedChargePerKwPaisa * proRataRatio);
    fcRatePerUnit = tariffs.unprotected.fcSurchargePaisaPerUnit;
    slabLabel = `Unprotected ${slab.label}`;
    minChargeApplicablePaisa =
      input.phase === 3
        ? tariffs.unprotected.minCharge3PhPaisa
        : tariffs.unprotected.minCharge1PhPaisa;

    lineItems.push({
      label: `Unprotected (${slab.label})`,
      units: input.billedUnits,
      ratePaisa: slab.ratePaisa,
      amountPaisa: energyCostPaisa
    });
  }

  const rawSupplyPaisa = energyCostPaisa + fixedChargePaisa;
  const minChargeTopUpPaisa =
    rawSupplyPaisa < minChargeApplicablePaisa ? minChargeApplicablePaisa - rawSupplyPaisa : 0;

  const totalUnitsForSurcharges =
    category === 'tou'
      ? (input.peakUnits ?? 0) + (input.offPeakUnits ?? Math.max(0, input.billedUnits - (input.peakUnits ?? 0)))
      : input.billedUnits;

  const fcSurchargePaisa = Math.round(totalUnitsForSurcharges * fcRatePerUnit);
  const fpaPaisa = Math.round(totalUnitsForSurcharges * input.fpaPkrPerUnit * 100);
  const qtaPaisa = Math.round(totalUnitsForSurcharges * input.qtaPkrPerUnit * 100);

  const includeProvincialED = Boolean(input.includeProvincialED);
  const electricityDutyBasePaisa = Math.max(0, energyCostPaisa + fpaPaisa + qtaPaisa);
  const electricityDutyPaisa = includeProvincialED
    ? Math.round((electricityDutyBasePaisa * taxesAndSurcharges.electricityDutyBps) / 10000)
    : 0;

  const gstBasePaisa = Math.max(
    0,
    energyCostPaisa +
      fixedChargePaisa +
      minChargeTopUpPaisa +
      fpaPaisa +
      qtaPaisa +
      fcSurchargePaisa +
      electricityDutyPaisa
  );
  const gstPaisa = Math.round((gstBasePaisa * taxesAndSurcharges.gstBps) / 10000);

  const preIncomeTaxSubtotalPaisa = gstBasePaisa + gstPaisa;
  const incomeTaxBps = input.isFiler
    ? taxesAndSurcharges.sec235IncomeTaxBpsFiler
    : taxesAndSurcharges.sec235IncomeTaxBpsNonFiler;
  const sec235IncomeTaxPaisa =
    preIncomeTaxSubtotalPaisa >= taxesAndSurcharges.sec235ThresholdPaisa
      ? Math.round((preIncomeTaxSubtotalPaisa * incomeTaxBps) / 10000)
      : 0;

  const ptvFeePaisa = taxesAndSurcharges.ptvFeePaisa;
  const muctPaisa = resolveMuctPaisa(rawNormalized30d, input);
  const adjPaisa = input.adjPaisa ?? 0;

  const totalPayablePaisa = Math.max(
    0,
    preIncomeTaxSubtotalPaisa + sec235IncomeTaxPaisa + ptvFeePaisa + muctPaisa + adjPaisa
  );

  return {
    category,
    slabLabel,
    billingDays: input.billingDays,
    proRataApplied: effectiveProRata,
    normalizedUnits30d: Number(rawNormalized30d.toFixed(1)),
    carryForwardUnits,
    billedUnits: input.billedUnits,
    includeProvincialED,
    lineItems,
    energyCostPaisa,
    fixedChargePaisa,
    minChargeTopUpPaisa,
    fcSurchargePaisa,
    fpaPaisa,
    qtaPaisa,
    adjPaisa,
    electricityDutyPaisa,
    gstPaisa,
    sec235IncomeTaxPaisa,
    ptvFeePaisa,
    muctPaisa,
    totalPayablePaisa
  };
}

export function calculateBill(input: BillAuditInput): BillCalculationBreakdown {
  return calculateBreakdownCore(input, true);
}

export function compareBillWithCsmProRata(input: BillAuditInput): BillComparisonResult {
  const expected = calculateBreakdownCore(input, true);
  const naiveWithoutProRata = calculateBreakdownCore(input, false);
  const proRataOverchargePaisa = Math.max(
    0,
    naiveWithoutProRata.totalPayablePaisa - expected.totalPayablePaisa
  );
  const billedVariancePaisa =
    input.billedTotalPaisa !== undefined
      ? input.billedTotalPaisa - expected.totalPayablePaisa
      : null;
  const ptvViolationPaisa = Math.max(
    0,
    input.billedPtvFeePaisa - NEPRA_DATA.taxesAndSurcharges.ptvFeePaisa
  );
  const protectedStatusLostByDaysTrap =
    input.hasSixMonthProtectedHistory &&
    expected.category === 'protected' &&
    naiveWithoutProRata.category === 'unprotected';

  return {
    expected,
    naiveWithoutProRata,
    proRataOverchargePaisa,
    billedVariancePaisa,
    ptvViolationPaisa,
    protectedStatusLostByDaysTrap
  };
}
