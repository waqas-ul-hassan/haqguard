import { describe, expect, it } from 'vitest';
import {
  I18N_DICTIONARY,
  auditInstallmentMarkup,
  auditPaymentCutoff,
  auditRcoFee,
  buildIntegritySealSvg,
  calibrateHouseholdThermalModel,
  computeSixMonthProtectedCliff,
  createIntegritySealCode,
  evaluateEventBreakEvenAndSecondMeterRoi,
  evaluateSolarNetBilling,
  formatPaisaAsPkr,
  generatePowerSmartIcs,
  parseNumericInput,
  parseSpokenUrduNumber,
  predictMonthUnitsWithCdd,
  runHaqGuardAudit,
  simulateApplianceCuts,
  toAsciiDigits,
  verifySubsidyUrlOrMessage
} from './index.js';

describe('CSM Nov 2025 Edge-Case Rules, CDD Fusion, Firewall & i18n Parity', () => {
  it('catches Pro-Rata >30-Day Trap (CSM 6.1.1.1): 218u over 35 days = 186.9u Protected', () => {
    const result = runHaqGuardAudit({
      utility: 'LESCO',
      referenceNumber: '۱۲۳۴۵۶۷۸۹۰۱۲۳۴',
      billingMonth: '2026-06',
      billingDays: 35,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 218,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 3500,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual'
    });

    expect(result.input.referenceNumber).toBe('12345678901234');
    expect(result.comparison.expected.normalizedUnits30d).toBe(186.9);
    expect(result.comparison.expected.carryForwardUnits).toBe(32);
    expect(result.comparison.expected.includeProvincialED).toBe(false);
    expect(result.comparison.expected.category).toBe('protected');
    expect(result.comparison.protectedStatusLostByDaysTrap).toBe(true);
    expect(result.comparison.proRataOverchargePaisa).toBeGreaterThan(400_000);
    expect(result.comparison.ptvViolationPaisa).toBe(3500);
    expect(result.complaintGate.complaintLocked).toBe(false);
    const proRataStep = result.trace.find((t) => t.step === 'check_csm_prorata');
    expect(proRataStep?.status).toBe('flag');
    expect(proRataStep?.output.carryForwardUnits).toBe(32);
    expect(
      result.findings.find((f) => f.ruleId === 'CSM_6_1_1_1_PRO_RATA')?.summaryEn
    ).toContain('32 carry-forward units');
  });

  it('disambiguates Wall-Meter Inflation, 5/6-digit Rollover, Mid-Month MCO, and Typo', () => {
    const base = {
      utility: 'IESCO' as const,
      referenceNumber: '11223344556677',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1 as const,
      sanctionedLoadKw: 1,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'NORMAL' as const,
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual' as const
    };

    // Wall-meter error (R_bill > R_meter + 2)
    const wallError = runHaqGuardAudit({
      ...base,
      billedUnits: 240,
      previousReading: 5000,
      billCurrentReading: 5240,
      wallMeterReading: 5190
    });
    expect(wallError.wallCheck.wallMeterError).toBe(true);
    expect(wallError.wallCheck.wallMeterExcessUnits).toBe(50);

    // 5-digit dial rollover: 99920 -> 00080 = 160u
    const rollover5 = runHaqGuardAudit({
      ...base,
      billedUnits: 160,
      previousReading: 99920,
      billCurrentReading: 80
    });
    expect(rollover5.wallCheck.disambiguationKind).toBe('ROLLOVER_CONFIRMED');
    expect(rollover5.wallCheck.rolloverDigits).toBe(5);

    // 6-digit dial rollover: 999900 -> 000050 = 150u
    const rollover6 = runHaqGuardAudit({
      ...base,
      billedUnits: 150,
      previousReading: 999900,
      billCurrentReading: 50
    });
    expect(rollover6.wallCheck.disambiguationKind).toBe('ROLLOVER_CONFIRMED');
    expect(rollover6.wallCheck.rolloverDigits).toBe(6);

    // Mid-Month MCO 4-reading sum
    const mco = runHaqGuardAudit({
      ...base,
      billedUnits: 155,
      previousReading: 4100,
      billCurrentReading: 75,
      meterStatusCode: 'MCO',
      mcoReadings: {
        oldMeterPrev: 4100,
        oldMeterFinal: 4180,
        newMeterInitial: 0,
        newMeterCurrent: 75
      }
    });
    expect(mco.wallCheck.disambiguationKind).toBe('MCO_VERIFIED');
    expect(mco.wallCheck.computedUnits).toBe(155);

    // Typo / inversion
    const typo = runHaqGuardAudit({
      ...base,
      billedUnits: 80,
      previousReading: 5400,
      billCurrentReading: 5320
    });
    expect(typo.wallCheck.disambiguationKind).toBe('TYPO_OR_INVERSION');
  });

  it('audits Vacant/SS Shield (CSM 4.3.6) and Tenant Disconnection Protection (CSM 8.2.9)', () => {
    const audit = runHaqGuardAudit({
      utility: 'PESCO',
      referenceNumber: '99887766554433',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 0,
      hasSixMonthProtectedHistory: false,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'SS',
      isVacantPremises: true,
      billedDetectionOrAveragePaisa: 450_000,
      isTenantWithoutLandlordCnic: true,
      hasPendingWrittenComplaint: true,
      isGenuineHomeEventSpike: false,
      extractionSource: 'manual'
    });

    const ssFinding = audit.findings.find((f) => f.ruleId === 'CSM_4_3_6_VACANT_SS_SHIELD');
    expect(ssFinding?.estimatedImpactPaisa).toBe(450_000);
    expect(ssFinding?.checklistEn?.length).toBeGreaterThanOrEqual(3);

    const tenantFinding = audit.findings.find(
      (f) => f.ruleId === 'CSM_8_2_9_TENANT_DISCONNECTION_SHIELD'
    );
    expect(tenantFinding).toBeDefined();
    expect(audit.escalation.whatsappUri).toContain('923701341078');
  });

  it('checks Bank/Wallet PKT cutoff (CSM 10.3.1(d)), Installment Markup (CSM 6.8.2), RCO Fee (CSM 8.5.3), Scam QR & Solar', () => {
    // 18:30 PKT (13:30 UTC) on due date via bank branch -> past 16:00 PKT bank cutoff, DO NOT DOUBLE-PAY
    const payment = auditPaymentCutoff({
      paidAtIso: '2026-06-15T13:30:00Z',
      dueDateIso: '2026-06-15',
      channel: 'bank_branch',
      consumerRef: '12345678901234'
    });
    expect(payment.pktHour).toBe(18);
    expect(payment.afterCutoffOrSettlementLag).toBe(true);
    expect(payment.doNotDoublePay).toBe(true);
    expect(payment.slaWaiverHours).toBe(72);

    // 1st installment on time = 0% markup
    const inst1 = auditInstallmentMarkup({
      principalPaisa: 1_000_000,
      totalInstallments: 3,
      installmentNumber: 1,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 50_000,
      paidOnTime: true,
      computerizedRevisedBillIssued: false
    });
    expect(inst1.expectedMarkupPaisa).toBe(0);
    expect(inst1.overchargePaisa).toBe(50_000);
    expect(inst1.requiresComputerizedRevisedBill).toBe(true);

    // 2nd installment pro-rata 14% p.a. vs flat 14% clerk overcharge
    const inst2 = auditInstallmentMarkup({
      principalPaisa: 1_000_000,
      totalInstallments: 3,
      installmentNumber: 2,
      daysElapsedInInstallment: 30,
      chargedMarkupPaisa: 140_000,
      paidOnTime: true,
      computerizedRevisedBillIssued: true
    });
    expect(inst2.expectedMarkupPaisa).toBe(Math.round((1_000_000 * 1400 * 30) / (10000 * 365)));
    expect(inst2.flatOverchargeDetected).toBe(true);

    // RCO statutory slabs + Rs 0 when meter not removed with ERO
    expect(
      auditRcoFee({ arrearAmountPaisa: 400_000, meterRemovedWithEro: true, chargedRcoFeePaisa: 100_000 })
        .statutoryFeePaisa
    ).toBe(50_000);
    expect(
      auditRcoFee({ arrearAmountPaisa: 1_500_000, meterRemovedWithEro: true, chargedRcoFeePaisa: 80_000 })
        .statutoryFeePaisa
    ).toBe(80_000);
    expect(
      auditRcoFee({ arrearAmountPaisa: 5_000_000, meterRemovedWithEro: true, chargedRcoFeePaisa: 200_000 })
        .statutoryFeePaisa
    ).toBe(200_000);
    expect(
      auditRcoFee({ arrearAmountPaisa: 50_000_000, meterRemovedWithEro: true, chargedRcoFeePaisa: 400_000 })
        .statutoryFeePaisa
    ).toBe(400_000);
    expect(
      auditRcoFee({ arrearAmountPaisa: 150_000_000, meterRemovedWithEro: true, chargedRcoFeePaisa: 1_000_000 })
        .statutoryFeePaisa
    ).toBe(1_000_000);
    expect(
      auditRcoFee({ arrearAmountPaisa: 5_000_000, meterRemovedWithEro: false, chargedRcoFeePaisa: 200_000 })
        .statutoryFeePaisa
    ).toBe(0);

    // Scam verifier
    expect(verifySubsidyUrlOrMessage('https://css.pitc.com.pk/subsidy').verdict).toBe('SAFE_OFFICIAL');
    expect(verifySubsidyUrlOrMessage('https://css.pitc.com.pk@evil-phish.pk/subsidy').verdict).toBe(
      'SUSPICIOUS_SCAM'
    );
    expect(
      verifySubsidyUrlOrMessage('Claim subsidy https://bit.ly/free-bijli send CNIC and JazzCash 0300-1234567 OTP')
        .verdict
    ).toBe('SUSPICIOUS_SCAM');

    // Solar Net-Billing
    const solar = evaluateSolarNetBilling({
      sanctionedLoadKw: 10,
      mdiKw: 4,
      peakImportUnits: 100,
      offPeakImportUnits: 300,
      offPeakExportUnits: 250,
      isExistingGrandfatheredSystem: true,
      plannedCapacityModification: false
    });
    expect(solar.sros).toEqual(['S.R.O. 251(I)/2026', 'S.R.O. 547(I)/2026']);
    expect(solar.fixedChargePaisa).toBe(5 * 67500);
    expect(solar.grandfatheredProtected).toBe(true);
  });

  it('fuses Weather-Adjusted CDD ahead of naive linear math, computes 6m cliff, simulates appliance cuts, and generates ICS', () => {
    const model = calibrateHouseholdThermalModel(
      [130, 135, 145, 160, 185, 220, 240, 230, 195, 165, 140, 132],
      'lahore'
    );
    expect(model.uBase).toBe(130);
    expect(model.kHeat).toBeGreaterThan(0);

    // Mild first 15 days (26C = 0 CDD) followed by intense 38C heatwave on days 16-30
    const temps = [
      ...Array.from({ length: 15 }, () => 26),
      ...Array.from({ length: 15 }, () => 38)
    ];
    const prediction = predictMonthUnitsWithCdd({
      uBase: 130,
      kHeat: 1.1,
      dailyAvgTempC: temps,
      meterStartReading: 1000,
      midMonthReading: 1070,
      daysElapsed: 15
    });
    expect(prediction.elapsedUnits).toBe(70);
    expect(prediction.naiveLinearUnits).toBe(140);
    // Heatwave remaining days push weather-adjusted projection dramatically higher than naive linear 140u
    expect(prediction.projectedTotalUnits).toBeGreaterThan(200);
    expect(prediction.protectedRiskLevel).toBe('DANGER');

    const cliff = computeSixMonthProtectedCliff({
      utility: 'LESCO',
      sanctionedLoadKw: 1,
      typicalMonthlyUnits: 185,
      spikeMonthUnits: 201
    });
    expect(cliff.totalPenaltyPaisa).toBeGreaterThan(2_350_000);

    const sim = simulateApplianceCuts({
      projectedUnits: 222,
      hasSixMonthProtectedHistory: true,
      cuts: [
        { applianceId: 'inverter_ac_1_5t', cutHoursPerDay: 2, daysRemaining: 15 },
        { applianceId: 'electric_iron', cutHoursPerDay: 0.5, daysRemaining: 15 }
      ]
    });
    expect(sim.totalSavedKwh).toBe(37.5);
    expect(sim.projectedAfterUnits).toBe(185);
    expect(sim.savedProtectedCliff).toBe(true);
    expect(sim.sixMonthPenaltyAvoidedPaisa).toBeGreaterThan(2_350_000);

    const ics = generatePowerSmartIcs({
      reminderDateIso: '2026-06-30',
      utility: 'LESCO',
      referenceNumber: '12345678901234'
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260630');
    expect(ics).toContain('Power Smart App');
  });

  it('locks false complaints on genuine usage match and computes Event Break-Even + 2nd Meter ROI', () => {
    const genuineAudit = runHaqGuardAudit({
      utility: 'IESCO',
      referenceNumber: '12345678901234',
      billingMonth: '2026-06',
      billingDays: 30,
      phase: 1,
      sanctionedLoadKw: 1,
      billedUnits: 245,
      previousReading: 5000,
      billCurrentReading: 5245,
      wallMeterReading: 5245,
      hasSixMonthProtectedHistory: true,
      isFiler: true,
      isCantonment: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedPtvFeePaisa: 0,
      meterStatusCode: 'NORMAL',
      isVacantPremises: false,
      billedDetectionOrAveragePaisa: 0,
      isTenantWithoutLandlordCnic: false,
      hasPendingWrittenComplaint: false,
      isGenuineHomeEventSpike: true,
      extractionSource: 'manual'
    });

    expect(genuineAudit.complaintGate.complaintLocked).toBe(true);
    expect(genuineAudit.canUnlockEscalationPacket).toBe(false);
    expect(genuineAudit.trace.find((t) => t.step === 'gate_human_approval')?.status).toBe('locked');

    const roi = evaluateEventBreakEvenAndSecondMeterRoi({
      typicalMonthlyUnits: 185,
      eventSpikeUnits: 40,
      combinedMonthlyUnits: 320
    });
    expect(roi.backupJustified).toBe(true);
    expect(roi.netBreakEvenSavingsPaisa).toBeGreaterThan(1_900_000);
    expect(roi.secondMeter.viable).toBe(true);
    expect(roi.secondMeter.monthlySavingsPaisa).toBeGreaterThan(500_000);
    expect(roi.secondMeter.paybackMonths).toBeLessThanOrEqual(8);
  });

  it('parses Urdu/Roman-Urdu numbers, creates deterministic SVG seals, and maintains 100% EN/UR i18n parity', () => {
    expect(toAsciiDigits('۲۰۸٫۵')).toBe('208.5');
    expect(parseNumericInput('١٢٬٣٤٥٫٦٧')).toBe(12345.67);
    expect(parseNumericInput('-۱٫۹۸۵۷')).toBe(-1.9857);
    expect(parseSpokenUrduNumber('do sau aath')).toBe(208);
    expect(parseSpokenUrduNumber('دو سو آٹھ')).toBe(208);
    expect(parseSpokenUrduNumber('aik hazar do sau pachas')).toBe(1250);
    expect(parseSpokenUrduNumber('two hundred and eight')).toBe(208);
    expect(formatPaisaAsPkr(2353000)).toBe('Rs 23,530');

    const seal1 = createIntegritySealCode({
      utility: 'LESCO',
      referenceNumber: '12345678901234',
      billedUnits: 218,
      expectedPayablePaisa: 345_600,
      billingMonth: '2026-06'
    });
    const seal2 = createIntegritySealCode({
      utility: 'LESCO',
      referenceNumber: '12345678901234',
      billedUnits: 218,
      expectedPayablePaisa: 345_600,
      billingMonth: '2026-06'
    });
    expect(seal1).toBe(seal2);
    expect(seal1).toMatch(/^HQG-LESCO-[0-9A-F]{8}$/);
    const svg = buildIntegritySealSvg({
      sealCode: seal1,
      sroCode: 'S.R.O. 279(I)/2026',
      issuedDate: '2026-06'
    });
    expect(svg).toContain(seal1);

    const enKeys = Object.keys(I18N_DICTIONARY.en).sort();
    const urKeys = Object.keys(I18N_DICTIONARY.ur).sort();
    expect(enKeys).toEqual(urKeys);
    for (const key of enKeys) {
      expect(I18N_DICTIONARY.en[key as keyof typeof I18N_DICTIONARY.en].trim().length).toBeGreaterThan(0);
      expect(I18N_DICTIONARY.ur[key as keyof typeof I18N_DICTIONARY.ur].trim().length).toBeGreaterThan(0);
    }
  });
});
