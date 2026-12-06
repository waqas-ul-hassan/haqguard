import { describe, expect, it } from 'vitest';
import {
  CSM_682_INSTALLMENT_PRESETS,
  CSM_853_RCO_PRESETS,
  EVENT_FIREWALL_PRESETS,
  LEGACY_NET_METERING_NAPPP_RATE,
  NEPRA_DATA,
  NET_BILLING_NAEPP_RATE,
  OFFICIAL_QR_URL_ALLOWLIST,
  PAKISTANI_APPLIANCES,
  PHYSICAL_BILL_QR_ALLOWLIST,
  QR_SCAM_PRESETS,
  SECOND_METER_REGULATION,
  auditInstallmentMarkup,
  auditRcoFee,
  buildPowerSmartIcs,
  calculateEventBreakEven,
  calculateSecondMeterPayback,
  calculateSixMonthPenalty,
  compareSolarRegimes,
  computeMinimumRescuePlan,
  projectWeatherWeightedSavings,
  simulateApplianceCuts,
  verifySubsidyUrlOrMessage
} from './index.js';

describe('CDD Savings Lab & 2026 Regulatory Engines', () => {
  it('computes weather-weighted CDD projection with 0.35 baseload share and safe winter/NaN fallback', () => {
    const heatwave = projectWeatherWeightedSavings({
      projectedUnits: 215,
      elapsedUnits: 98,
      elapsedDays: 14,
      elapsedCdd: 28,
      remainingCdd: 192,
      cycleDays: 30
    });
    expect(heatwave.linearProjectedUnits).toBe(210);
    expect(heatwave.cddProjectedUnits).toBeGreaterThan(heatwave.linearProjectedUnits);
    expect(heatwave.deltaVsLinearKwh).toBeGreaterThan(0);
    expect(heatwave.breachStatus).toBe('BREACH');
    expect(heatwave.safeDailyBudgetKwh).toBe(6.4);
    expect(heatwave.projectedBreachDay).not.toBeNull();
    expect(heatwave.projectedBreachDay!).toBeGreaterThan(14);
    expect(heatwave.projectedBreachDay!).toBeLessThanOrEqual(30);

    const winter = projectWeatherWeightedSavings({
      projectedUnits: 135,
      elapsedUnits: 60,
      elapsedDays: 14,
      elapsedCdd: 0.4,
      remainingCdd: 0.2,
      cycleDays: 30
    });
    expect(winter.breachStatus).toBe('SAFE');
    expect(winter.projectedBreachDay).toBeNull();
    expect(Number.isFinite(winter.cddProjectedUnits)).toBe(true);
    expect(Number.isFinite(winter.safeDailyBudgetKwh)).toBe(true);

    const nanSafe = projectWeatherWeightedSavings({
      projectedUnits: Number.NaN,
      elapsedUnits: Number.NaN,
      elapsedDays: 10,
      elapsedCdd: Number.NaN,
      remainingCdd: Number.POSITIVE_INFINITY,
      cycleDays: 30
    });
    expect(Number.isFinite(nanSafe.cddProjectedUnits)).toBe(true);
    expect(Number.isFinite(nanSafe.linearProjectedUnits)).toBe(true);
    expect(Number.isFinite(nanSafe.deltaVsLinearKwh)).toBe(true);
    expect(Number.isFinite(nanSafe.safeDailyBudgetKwh)).toBe(true);
  });

  it('calibrates 6-month protected cliff penalty and appliance rescue plan', () => {
    expect(calculateSixMonthPenalty(200)).toEqual({
      penaltyMinRs: 0,
      penaltyMaxRs: 0,
      whatIfBreach: []
    });
    const cliff = calculateSixMonthPenalty(201);
    expect(cliff.whatIfBreach).toHaveLength(6);
    expect(cliff.penaltyMinRs).toBeGreaterThanOrEqual(23_400);
    expect(cliff.penaltyMaxRs).toBeGreaterThanOrEqual(cliff.penaltyMinRs);

    expect(PAKISTANI_APPLIANCES.map((a) => a.kw)).toEqual([
      1.15, 1.8, 1, 0.75, 0.22, 0.8, 0.15
    ]);

    const rescuePlan = computeMinimumRescuePlan({ projectedUnits: 230, daysRemaining: 12 });
    const cutMap = Object.fromEntries(rescuePlan.map((c) => [c.applianceId, c.cutHoursPerDay]));
    const sim = simulateApplianceCuts({
      projectedUnits: 230,
      cutHoursPerDay: cutMap,
      daysRemaining: 12
    });
    expect(sim.rescuesProtectedStatus).toBe(true);
    expect(sim.simulatedUnits).toBeLessThanOrEqual(200);

    const ics = buildPowerSmartIcs({
      cycleStartDateIso: '2026-06-01',
      utility: 'LESCO',
      city: 'Lahore',
      safeDailyBudgetKwh: 6.5,
      targetUnits: 200
    });
    expect(ics).toContain('\r\n');
    expect(ics).toContain('SUMMARY:Day-25 Power Smart Pre-Check\r\n');
    expect(ics).toContain('SUMMARY:Day-30 Power Smart Meter Snapshot\r\n');
    expect(ics).toContain('BEGIN:VALARM\r\n');
  });
});

describe('Event Firewall & 2nd Legal Meter Payback', () => {
  it('evaluates all 3 EVENT_FIREWALL_PRESETS against >= Rs 23,530 6-month cliff loss', () => {
    expect(EVENT_FIREWALL_PRESETS).toHaveLength(3);
    for (const preset of EVENT_FIREWALL_PRESETS) {
      const result = calculateEventBreakEven(preset.input);
      expect(result.eventDays).toBe(2);
      expect(result.sixMonthCliffLossRs).toBeGreaterThanOrEqual(23_530);
      expect(result.backupRecommended).toBe(true);
      expect(result.netSavingsPaisa).toBeGreaterThan(0);
      expect(result.breakEvenRatio).toBeGreaterThan(1);
    }
  });

  it('exposes SECOND_METER_REGULATION and 24-month cashflow payback timeline', () => {
    expect(SECOND_METER_REGULATION.clarificationRef).toContain('June 2025');
    expect(SECOND_METER_REGULATION.statutoryEligibilityRules).toHaveLength(5);
    expect(SECOND_METER_REGULATION.affidavitStampDutyPaisa).toBe(5_000);
    expect(SECOND_METER_REGULATION.touExceptionClause).toBe('CSM 2.8.2(b)');
    expect(SECOND_METER_REGULATION.touExceptionMinKw).toBe(5);
    expect(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase).toBe(1_500_000);
    expect(SECOND_METER_REGULATION.urgentFeesPaisa.threePhase).toBe(3_000_000);

    const standard = calculateSecondMeterPayback({
      utility: 'LESCO',
      combinedMonthlyUnits: 380,
      sanctionedLoadKw: 2,
      urgentFeeTier: 'none'
    });
    expect(standard.splitProtectedEligible).toBe(true);
    expect(standard.monthlySavingsPaisa).toBeGreaterThan(0);
    expect(standard.paybackMonths).not.toBeNull();
    expect(standard.timeline).toHaveLength(24);
    expect(standard.timeline[23]!.netCashflowPaisa).toBe(standard.net24MonthSavingsPaisa);

    const urgent = calculateSecondMeterPayback({
      utility: 'LESCO',
      combinedMonthlyUnits: 380,
      sanctionedLoadKw: 2,
      urgentFeeTier: 'single_phase_15k'
    });
    expect(urgent.urgentFeePaisa).toBe(1_500_000);
    expect(urgent.paybackMonths!).toBeGreaterThan(standard.paybackMonths!);
  });
});

describe('2026 Solar Regime Comparison & 1-Tap CSM Presets', () => {
  it('compares 2026 Net-Billing (S.R.O. 251) vs Legacy Net-Metering + Reg. 21(2) trap', () => {
    const res = compareSolarRegimes({
      sanctionedLoadKw: 5,
      proposedSolarKw: 7,
      mdiKw: 4,
      peakImportUnits: 120,
      offPeakImportUnits: 250,
      offPeakExportUnits: 400,
      naeppBuybackRatePkrPerUnit: 10,
      installedBeforeFeb9_2026: true,
      plannedCapacityModification: true
    });

    expect(res.exceedsSanctionedLoadCap).toBe(true);
    expect(res.netBilling2026.sro).toBe('S.R.O. 251(I)/2026');
    expect(res.netBilling2026.contractTermYears).toBe(5);
    expect(res.netBilling2026.naeppBuybackRatePaisa).toBe(1000);
    expect(res.legacyNetMetering.sros).toEqual(['S.R.O. 892/2015', 'S.R.O. 547(I)/2026']);
    expect(res.legacyNetMetering.contractTermYears).toBe(7);
    expect(res.legacyNetMetering.reg21ExpansionTrapTriggered).toBe(true);
    expect(res.legacyNetMetering.grandfatheredProtected).toBe(false);
    expect(res.netBilling2026.netPayablePaisa).toBeGreaterThan(
      res.legacyNetMetering.netPayablePaisa
    );
    expect(res.warningsEn.length).toBe(2);
  });

  it('verifies QR_SCAM_PRESETS, CSM_682_INSTALLMENT_PRESETS, and all 5+1 CSM_853_RCO_PRESETS', () => {
    expect(PHYSICAL_BILL_QR_ALLOWLIST).toEqual(['css.pitc.com.pk']);
    expect(QR_SCAM_PRESETS).toHaveLength(3);
    for (const preset of QR_SCAM_PRESETS) {
      const check = verifySubsidyUrlOrMessage(preset.payload);
      expect(check.verdict).toBe(preset.expectedVerdict);
    }

    expect(CSM_682_INSTALLMENT_PRESETS.length).toBeGreaterThanOrEqual(4);
    const firstOnTime = auditInstallmentMarkup(CSM_682_INSTALLMENT_PRESETS[0]!.input);
    expect(firstOnTime.expectedMarkupPaisa).toBe(0);
    expect(firstOnTime.overchargePaisa).toBe(0);

    const firstOvercharge = auditInstallmentMarkup(CSM_682_INSTALLMENT_PRESETS[1]!.input);
    expect(firstOvercharge.expectedMarkupPaisa).toBe(0);
    expect(firstOvercharge.overchargePaisa).toBe(420_000);

    const secondProRata = auditInstallmentMarkup(CSM_682_INSTALLMENT_PRESETS[2]!.input);
    expect(secondProRata.expectedMarkupPaisa).toBe(34_521);
    expect(secondProRata.overchargePaisa).toBe(0);

    expect(CSM_853_RCO_PRESETS).toHaveLength(6);
    expect(CSM_853_RCO_PRESETS.map((p) => p.expectedStatutoryFeePaisa)).toEqual([
      50_000, 80_000, 200_000, 400_000, 1_000_000, 0
    ]);
    for (const preset of CSM_853_RCO_PRESETS) {
      const audit = auditRcoFee(preset.input);
      expect(audit.statutoryFeePaisa).toBe(preset.expectedStatutoryFeePaisa);
    }
  });

  it('R4.1 & R4.3 & R4.4: verifies NEPRA_DATA-driven Solar NAEPP/NAPPP rates (320u/500u), strict 5-host HTTPS URL allowlist, and SECOND_METER_REGULATION constants', () => {
    expect(NET_BILLING_NAEPP_RATE).toBe(NEPRA_DATA.tariffs.solar.netBillingNaeppRatePaisa / 100);
    expect(NET_BILLING_NAEPP_RATE).toBe(8.13);
    expect(LEGACY_NET_METERING_NAPPP_RATE).toBe(
      NEPRA_DATA.tariffs.solar.legacyNetMeteringNapppRatePaisa / 100
    );
    expect(LEGACY_NET_METERING_NAPPP_RATE).toBe(25.32);

    // Legacy solar surplus export credit @ 25.32 NAPPP:
    // 5 kW, 4 MDI, 120 peak, 260 off-peak in -> 320u export = 680280 paisa (Rs 6,802.80); 500u export = 224520 paisa (Rs 2,245.20)
    const { tou, solar } = NEPRA_DATA.tariffs;
    const expectedFixed = Math.round(
      Math.max(5 * tou.fixedChargeLoadRatio, 4) * tou.fixedChargePerKwPaisa
    );
    const expectedPeak = 120 * tou.peakRatePaisa;

    const solar320 = compareSolarRegimes({
      sanctionedLoadKw: 5,
      mdiKw: 4,
      peakImportUnits: 120,
      offPeakImportUnits: 260,
      offPeakExportUnits: 320,
      installedBeforeFeb9_2026: true
    });
    expect(solar320.legacyNetMetering.napppBuybackRatePaisa).toBe(
      solar.legacyNetMeteringNapppRatePaisa
    );
    expect(solar320.legacyNetMetering.surplusExportCreditPaisa).toBe(
      (320 - 260) * solar.legacyNetMeteringNapppRatePaisa
    );
    expect(solar320.legacyNetMetering.netPayablePaisa).toBe(
      expectedFixed + expectedPeak - (320 - 260) * solar.legacyNetMeteringNapppRatePaisa
    );
    expect(solar320.legacyNetMetering.netPayablePaisa).toBe(680280);

    const solar500 = compareSolarRegimes({
      sanctionedLoadKw: 5,
      mdiKw: 4,
      peakImportUnits: 120,
      offPeakImportUnits: 260,
      offPeakExportUnits: 500,
      installedBeforeFeb9_2026: true
    });
    expect(solar500.legacyNetMetering.surplusExportCreditPaisa).toBe(
      (500 - 260) * solar.legacyNetMeteringNapppRatePaisa
    );
    expect(solar500.legacyNetMetering.netPayablePaisa).toBe(
      expectedFixed + expectedPeak - (500 - 260) * solar.legacyNetMeteringNapppRatePaisa
    );
    expect(solar500.legacyNetMetering.netPayablePaisa).toBe(224520);

    // Strict 5-host HTTPS allowlist via new URL().hostname.toLowerCase()
    expect(OFFICIAL_QR_URL_ALLOWLIST).toEqual(NEPRA_DATA.csmRules.officialAllowlistedHosts);
    expect(OFFICIAL_QR_URL_ALLOWLIST).toEqual([
      'css.pitc.com.pk',
      'bill.pitc.com.pk',
      'ccms.pitc.com.pk',
      'ke.com.pk',
      'www.ke.com.pk'
    ]);

    for (const host of OFFICIAL_QR_URL_ALLOWLIST) {
      const upperRes = verifySubsidyUrlOrMessage(`https://${host.toUpperCase()}/bill`);
      expect(upperRes.verdict).toBe('SAFE_OFFICIAL');
      expect(upperRes.allowlistedHostMatched).toBe(host);

      // http: rejected
      const httpRes = verifySubsidyUrlOrMessage(`http://${host}/bill`);
      expect(httpRes.verdict).toBe('SUSPICIOUS_SCAM');
    }

    // Trailing sentence punctuation parsed cleanly
    const sentencePunct = verifySubsidyUrlOrMessage('Verify at https://css.pitc.com.pk/bill.');
    expect(sentencePunct.verdict).toBe('SAFE_OFFICIAL');
    expect(sentencePunct.allowlistedHostMatched).toBe('css.pitc.com.pk');

    const parenPunct = verifySubsidyUrlOrMessage('Check (https://www.ke.com.pk/tariff), thanks!');
    expect(parenPunct.verdict).toBe('SAFE_OFFICIAL');
    expect(parenPunct.allowlistedHostMatched).toBe('www.ke.com.pk');

    // Embedded credentials & lookalike hosts rejected
    expect(verifySubsidyUrlOrMessage('https://css.pitc.com.pk@evil.com/bill').verdict).toBe(
      'SUSPICIOUS_SCAM'
    );
    expect(verifySubsidyUrlOrMessage('https://user:pass@css.pitc.com.pk/bill').verdict).toBe(
      'SUSPICIOUS_SCAM'
    );
    expect(verifySubsidyUrlOrMessage('https://css.pitc.com.pk.evil.com/bill').verdict).toBe(
      'SUSPICIOUS_SCAM'
    );

    // SECOND_METER_REGULATION reads directly from NEPRA_DATA.csmRules.secondMeter
    expect(SECOND_METER_REGULATION.affidavitStampDutyPaisa).toBe(
      NEPRA_DATA.csmRules.secondMeter.affidavitStampDutyPaisa
    );
    expect(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase).toBe(
      NEPRA_DATA.csmRules.secondMeter.urgentFeesPaisa.singlePhase
    );
    expect(SECOND_METER_REGULATION.urgentFeesPaisa.threePhase).toBe(
      NEPRA_DATA.csmRules.secondMeter.urgentFeesPaisa.threePhase
    );
    expect(SECOND_METER_REGULATION.statutoryEligibilityRules.map((r) => r.clause)).toEqual([
      'CSM 2.8.2(a)(i)',
      'CSM 2.8.2(a)(ii)',
      'CSM 2.8.2(a)(iii)',
      'CSM 2.8.2(a)(iv)',
      'CSM 2.8.2(a)(v)'
    ]);
  });
});

