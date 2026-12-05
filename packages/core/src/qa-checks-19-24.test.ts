import { describe, expect, it } from 'vitest';
import { VaultBackupSchema, runHaqGuardAudit, type BillAuditInput } from './index.js';

const BASE_INPUT: BillAuditInput = {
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

describe('QA Audit Checks #19 & #24 (@haqguard/core)', () => {
  it('Check #19: Trace emits all 6 tools in deterministic order with numeric durationMs & status transitions', () => {
    const manualPending = runHaqGuardAudit(BASE_INPUT, { humanApproved: false });
    expect(manualPending.trace.map((s) => s.step)).toEqual([
      'extract_bill_byok',
      'normalize_urdu_digits',
      'verify_wall_meter',
      'check_csm_prorata',
      'verify_nepra_sro279',
      'gate_human_approval'
    ]);
    for (const step of manualPending.trace) {
      expect(typeof step.durationMs).toBe('number');
      expect(step.durationMs).toBeGreaterThan(0);
    }
    expect(manualPending.trace[0]!.status).toBe('skipped'); // Zero-AI Fallback
    expect(manualPending.trace[3]!.status).toBe('flag'); // Pro-rata trap flag
    expect(manualPending.trace[4]!.status).toBe('flag'); // NEPRA SRO violation
    expect(manualPending.trace[5]!.status).toBe('ready'); // Awaiting human

    const visionApproved = runHaqGuardAudit(
      { ...BASE_INPUT, extractionSource: 'worker_vision' },
      { humanApproved: true }
    );
    expect(visionApproved.trace[0]!.status).toBe('pass');
    expect(visionApproved.trace[5]!.status).toBe('pass');

    const lockedGenuine = runHaqGuardAudit({
      ...BASE_INPUT,
      billingDays: 30,
      billedUnits: 245,
      billCurrentReading: 4345,
      wallMeterReading: 4345,
      billedTotalPaisa: undefined,
      billedPtvFeePaisa: 0,
      qtaPkrPerUnit: 0,
      isGenuineHomeEventSpike: true
    });
    expect(lockedGenuine.trace[5]!.status).toBe('locked');
  });

  it('Check #24: VaultBackupSchema validates round-trip export/import JSON contract', () => {
    const audit = runHaqGuardAudit(BASE_INPUT, { humanApproved: true });
    const parsed = VaultBackupSchema.safeParse({
      schemaVersion: 1,
      exportedAtIso: '2026-06-15T10:00:00Z',
      cases: [
        {
          sealCode: audit.sealCode,
          utility: BASE_INPUT.utility,
          referenceNumber: BASE_INPUT.referenceNumber,
          billingMonth: BASE_INPUT.billingMonth,
          billedUnits: BASE_INPUT.billedUnits,
          expectedPayablePaisa: audit.comparison.expected.totalPayablePaisa,
          identifiedOverchargePaisa: audit.totalIdentifiedOverchargePaisa,
          status: 'Wafaqi Mohtasib Ready',
          humanApprovedAtIso: '2026-06-15T09:50:00Z',
          updatedAtIso: '2026-06-15T10:00:00Z',
          input: BASE_INPUT
        }
      ]
    });
    expect(parsed.success).toBe(true);
  });
});
