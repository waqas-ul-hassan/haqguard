import { describe, expect, it } from 'vitest';
import { runHaqGuardAudit } from '@haqguard/core';
import { JUDGE_TOUR_STEPS } from './components/JudgeTourBanner.js';
import { computeSha256Hex, formatPktTimestamp, verifyImageMagicBytes } from './lib/photoStamper.js';
import { BILL_PRESETS } from './lib/presets.js';
import {
  VAULT_STATUSES,
  createMemoryVaultAdapter,
  createVaultService
} from './lib/vault.js';

describe('@haqguard/web Phase 5 gate, Dexie vault, stamper & handoffs', () => {
  it('enforces Human Approval Gate lock/unlock and blocks false complaints even if approved=true', () => {
    const proRataInput = BILL_PRESETS[0]!.input;
    const beforeApproval = runHaqGuardAudit(proRataInput, { humanApproved: false });
    expect(beforeApproval.canUnlockEscalationPacket).toBe(false);
    expect(beforeApproval.trace.find((s) => s.step === 'gate_human_approval')?.status).toBe('ready');

    const afterApproval = runHaqGuardAudit(proRataInput, { humanApproved: true });
    expect(afterApproval.canUnlockEscalationPacket).toBe(true);
    expect(afterApproval.trace.find((s) => s.step === 'gate_human_approval')?.status).toBe('pass');

    // Rule 7 locked genuine spike stays locked even when humanApproved=true
    const lockedInput = BILL_PRESETS[1]!.input;
    const lockedAudit = runHaqGuardAudit(lockedInput, { humanApproved: true });
    expect(lockedAudit.complaintGate.complaintLocked).toBe(true);
    expect(lockedAudit.canUnlockEscalationPacket).toBe(false);
    expect(lockedAudit.trace.find((s) => s.step === 'gate_human_approval')?.status).toBe('locked');
  });

  it('persists approved packets idempotently in vault, updates statuses, exports/imports JSON, and wipes', async () => {
    const vault = createVaultService(createMemoryVaultAdapter());
    const input = BILL_PRESETS[0]!.input;
    const audit = runHaqGuardAudit(input, { humanApproved: true });

    await vault.saveApprovedCaseIdempotently({
      audit,
      input,
      nowIso: '2026-06-15T10:00:00Z'
    });
    // Repeat save with stamped proof must update in place without duplicating
    await vault.saveApprovedCaseIdempotently({
      audit,
      input,
      stampedPhotoSha256: 'abc123deadbeef',
      nowIso: '2026-06-15T10:05:00Z'
    });

    let cases = await vault.listCases();
    expect(cases).toHaveLength(1);
    expect(cases[0]!.status).toBe('Draft');
    expect(cases[0]!.stampedPhotoSha256).toBe('abc123deadbeef');

    for (const nextStatus of VAULT_STATUSES.slice(1)) {
      const updated = await vault.updateStatus(audit.sealCode, nextStatus);
      expect(updated?.status).toBe(nextStatus);
    }

    const backupJson = await vault.exportBackupJson('2026-06-15T10:10:00Z');
    await vault.clearAndWipeAll();
    expect(await vault.listCases()).toHaveLength(0);

    const restoredCount = await vault.importBackupJson(backupJson);
    expect(restoredCount).toBe(1);
    cases = await vault.listCases();
    expect(cases[0]!.status).toBe('Wafaqi Mohtasib Ready');
  });

  it('generates deterministic SVG integrity seal and exact SMS / mailto CC / WhatsApp handoff URIs', () => {
    const lescoAudit = runHaqGuardAudit(BILL_PRESETS[0]!.input, { humanApproved: true });
    expect(lescoAudit.sealCode).toMatch(/^HQG-LESCO-[0-9A-F]{8}$/);
    expect(lescoAudit.sealSvg).toContain(lescoAudit.sealCode);
    expect(lescoAudit.escalation.smsUri).toMatch(/^sms:8118\?body=/);
    expect(lescoAudit.escalation.mailtoUri).toContain(
      'mailto:qaccms@pitc.com.pk?cc=ccms@pitc.com.pk'
    );
    expect(lescoAudit.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/\?text=/);

    const keAudit = runHaqGuardAudit({ ...BILL_PRESETS[0]!.input, utility: 'KE' }, { humanApproved: true });
    expect(keAudit.escalation.smsUri).toMatch(/^sms:8119\?body=/);
    expect(keAudit.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/923480000118\?text=/);

    const pescoAudit = runHaqGuardAudit(BILL_PRESETS[3]!.input, { humanApproved: true });
    expect(pescoAudit.escalation.smsUri).toMatch(/^sms:8118\?body=/);
    expect(pescoAudit.escalation.whatsappUri).toMatch(/^https:\/\/wa\.me\/923701341078\?text=/);
  });

  it('verifies image magic bytes, computes SHA-256 digest, formats PKT timestamp, and exposes 4 Judge Tour steps', async () => {
    const png = new Uint8Array(16);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    expect(verifyImageMagicBytes(png)).toBe('image/png');
    expect(verifyImageMagicBytes(new TextEncoder().encode('not-an-image'))).toBeNull();

    const sha = await computeSha256Hex(png);
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(formatPktTimestamp(new Date('2026-06-15T10:00:00Z'))).toBe('2026-06-15 15:00:00 PKT');
    expect(JUDGE_TOUR_STEPS).toHaveLength(4);
  });
});
