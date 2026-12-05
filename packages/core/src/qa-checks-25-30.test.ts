import { describe, expect, it } from 'vitest';
import {
  NEPRA_DATA,
  evaluateSolarNetBilling,
  runHaqGuardAudit,
  verifySubsidyUrlOrMessage,
  type BillAuditInput,
  type UtilityCode
} from './index.js';

const BASE_AUDIT_INPUT: BillAuditInput = {
  utility: 'LESCO',
  referenceNumber: '14231100458912',
  billingMonth: '2026-06',
  billingDays: 35,
  phase: 1,
  sanctionedLoadKw: 1,
  billedUnits: 218,
  previousReading: 4100,
  billCurrentReading: 4318,
  wallMeterReading: 4318,
  hasSixMonthProtectedHistory: true,
  isFiler: true,
  isCantonment: false,
  fpaPkrPerUnit: 0,
  qtaPkrPerUnit: -1.9857,
  billedTotalPaisa: 1_120_000,
  billedPtvFeePaisa: 3500,
  meterStatusCode: 'NORMAL',
  isVacantPremises: false,
  billedDetectionOrAveragePaisa: 0,
  isTenantWithoutLandlordCnic: false,
  hasPendingWrittenComplaint: false,
  isGenuineHomeEventSpike: false,
  extractionSource: 'manual'
};

describe('QA Audit Checks #25–#30 (@haqguard/core)', () => {
  it('Check #25: FNV-1a Integrity Seal SVG highContrast renders black-on-white & Wafaqi Mohtasib constants match', () => {
    const audit = runHaqGuardAudit(BASE_AUDIT_INPUT, { humanApproved: true, highContrast: true });
    expect(audit.sealCode).toMatch(/^HQG-LESCO-[0-9A-F]{8}$/);
    expect(audit.sealSvg).toContain('fill="#ffffff" stroke="#000000"');
    expect(audit.sealSvg).toContain('fill="#000000"');
    expect(audit.escalation.wafaqiMohtasib).toEqual({
      escalationDayThreshold: 14,
      regionalOfficesCount: 28,
      implementationRatePercent: 93,
      feePaisa: 0
    });
  });

  it('Check #26: Official SMS <=160 ASCII, mailto PITC/KE routing, and wa.me routing across all utilities', () => {
    const xwdiscos: UtilityCode[] = [
      'IESCO',
      'LESCO',
      'HAZECO',
      'GEPCO',
      'FESCO',
      'MEPCO',
      'HESCO',
      'SEPCO',
      'QESCO',
      'TESCO'
    ];

    for (const u of xwdiscos) {
      const res = runHaqGuardAudit({ ...BASE_AUDIT_INPUT, utility: u }, { humanApproved: true });
      expect(res.escalation.smsUri).toMatch(/^sms:8118\?body=/);
      const decodedSms = decodeURIComponent(res.escalation.smsUri!.split('?body=')[1] ?? '');
      expect(decodedSms.length).toBeLessThanOrEqual(160);
      expect(decodedSms).toMatch(/^[\x20-\x7E]+$/);

      expect(res.escalation.mailtoUri).toContain('mailto:qaccms@pitc.com.pk?cc=ccms@pitc.com.pk');
      expect(res.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/\?text=/);
    }

    // PESCO: 8118 SMS + PITC mailto + official WhatsApp 923701341078
    const pesco = runHaqGuardAudit({ ...BASE_AUDIT_INPUT, utility: 'PESCO' }, { humanApproved: true });
    expect(pesco.escalation.smsUri).toMatch(/^sms:8118\?body=/);
    expect(pesco.escalation.mailtoUri).toContain('mailto:qaccms@pitc.com.pk?cc=ccms@pitc.com.pk');
    expect(pesco.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/923701341078\?text=/);

    // KE: 8119 SMS (<=160 ASCII) + customer.care@ke.com.pk + WhatsApp 923480000118
    const ke = runHaqGuardAudit(
      { ...BASE_AUDIT_INPUT, utility: 'KE', referenceNumber: '1234567890123' },
      { humanApproved: true }
    );
    expect(ke.escalation.smsUri).toMatch(/^sms:8119\?body=/);
    const keSms = decodeURIComponent(ke.escalation.smsUri!.split('?body=')[1] ?? '');
    expect(keSms.length).toBeLessThanOrEqual(160);
    expect(keSms).toMatch(/^[\x20-\x7E]+$/);
    expect(ke.escalation.mailtoUri).toContain('mailto:customer.care@ke.com.pk?cc=ccms@pitc.com.pk');
    expect(ke.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/923480000118\?text=/);

    // Non-PITC (AJKED, WPD_GB) still provide general wa.me/?text= share
    for (const u of ['AJKED', 'WPD_GB'] as const) {
      const regional = runHaqGuardAudit(
        { ...BASE_AUDIT_INPUT, utility: u, referenceNumber: '123456789012345678' },
        { humanApproved: true }
      );
      expect(regional.escalation.smsUri).toBeNull();
      expect(regional.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/\?text=/);
    }

    expect(NEPRA_DATA.utilities).toHaveLength(14);
  });

  it('Check #28: Subsidy Scam verifier & Solar Net-Billing (S.R.O. 251/547(I)/2026) contract', () => {
    const safe = verifySubsidyUrlOrMessage('https://css.pitc.com.pk/check-eligibility');
    expect(safe.verdict).toBe('SAFE_OFFICIAL');

    const bareShortener = verifySubsidyUrlOrMessage('bit.ly/free-subsidy');
    expect(bareShortener.verdict).toBe('SUSPICIOUS_SCAM');

    const phishing = verifySubsidyUrlOrMessage(
      'Claim free subsidy via JazzCash 0300-1234567 send CNIC 35202-1234567-1 and OTP'
    );
    expect(phishing.verdict).toBe('SUSPICIOUS_SCAM');
    expect(phishing.redFlagsEn.length).toBeGreaterThanOrEqual(3);

    const solar = evaluateSolarNetBilling({
      sanctionedLoadKw: 10,
      mdiKw: 4,
      peakImportUnits: 120,
      offPeakImportUnits: 260,
      offPeakExportUnits: 320,
      isExistingGrandfatheredSystem: true,
      plannedCapacityModification: false
    });
    expect(solar.sros).toEqual(['S.R.O. 251(I)/2026', 'S.R.O. 547(I)/2026']);
    expect(solar.fixedChargePaisa).toBe(5 * 67500);
    expect(solar.guidanceEn.join(' ')).toContain('Rs 675/kW');
    expect(solar.guidanceEn.join(' ')).toContain('Evening Peak import');
    expect(solar.grandfatheredProtected).toBe(true);
  });
});
