// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runHaqGuardAudit } from '@haqguard/core';
import App from './App.js';
import { CsmToolsView } from './components/CsmToolsView.js';
import { VaultAndPacketView } from './components/VaultAndPacketView.js';
import { BILL_PRESETS } from './lib/presets.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = readFileSync(resolve(HERE, 'index.css'), 'utf8');
const VAULT_TSX = readFileSync(resolve(HERE, 'components/VaultAndPacketView.tsx'), 'utf8');

function setReactInputValue(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Live DOM Verification of Checks #25–#30 (@haqguard/web)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('DOM Check #25: Bilingual A4 @media print packet includes English+Urdu Copy 1, Copy 2 Diary Stamp box, black-on-white seal, & Day-14 checklist', async () => {
    // 1) Print CSS uses A4, overflow-wrap: anywhere, black-on-white seal, and zero word-break: break-all
    expect(INDEX_CSS).toContain('size: A4;');
    expect(INDEX_CSS).toContain('overflow-wrap: anywhere;');
    expect(INDEX_CSS).toContain('word-break: normal !important;');
    expect(INDEX_CSS).toContain('Noto Naskh Arabic');
    expect(INDEX_CSS).not.toContain('word-break: break-all');
    expect(VAULT_TSX).not.toContain('break-all');

    const audit = runHaqGuardAudit(BILL_PRESETS[0]!.input, { humanApproved: true, highContrast: true });
    await act(async () => {
      root.render(
        <VaultAndPacketView
          locale="en"
          sunlight={true}
          input={BILL_PRESETS[0]!.input}
          audit={audit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '{}'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });

    const packet = container.querySelector('[data-testid="bilingual-print-packet"]');
    expect(packet).not.toBeNull();
    expect(packet?.textContent).toContain('Copy 1 — Application to Sub-Divisional Officer (SDO)');
    expect(packet?.textContent).toContain('کاپی 1 — درخواست برائے ایس ڈی او');
    expect(packet?.textContent).toContain('Diary No. & Receiving Stamp / ڈائری نمبر اور وصولی مہر');
    expect(packet?.textContent).toContain('28 regional offices');
    expect(packet?.textContent).toContain('>93% implementation');
    expect(packet?.textContent).toContain('Rs 0');

    // R5.4: Citizen-Prepared Draft disclaimer appears in Copy 1 (EN + UR) AND Copy 2
    const enNotice = 'Citizen-Prepared Draft — Consumer Verification Required Before Submission';
    const urNotice = 'شہری کا تیار کردہ مسودہ — جمع کرانے سے پہلے صارف کی تصدیق لازمی ہے';
    const packetTextEn = packet?.textContent ?? '';
    expect(packetTextEn.split(enNotice).length - 1).toBeGreaterThanOrEqual(2);
    expect(packetTextEn).toContain(urNotice);

    // Also verify Urdu locale renders both Urdu & English draft notices in Copy 1 + Copy 2
    await act(async () => {
      root.render(
        <VaultAndPacketView
          locale="ur"
          sunlight={true}
          input={BILL_PRESETS[0]!.input}
          audit={audit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '{}'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });
    const packetTextUr =
      container.querySelector('[data-testid="bilingual-print-packet"]')?.textContent ?? '';
    expect(packetTextUr.split(enNotice).length - 1).toBeGreaterThanOrEqual(2);
    expect(packetTextUr.split(urNotice).length - 1).toBeGreaterThanOrEqual(2);

    const sealSvg = packet?.querySelector('[data-testid="integrity-seal-svg"]');
    expect(sealSvg?.textContent).toContain(audit.sealCode);
    expect(sealSvg?.querySelector('rect')?.getAttribute('fill')).toBe('#ffffff');
    expect(sealSvg?.querySelector('rect')?.getAttribute('stroke')).toBe('#000000');
  });

  it('DOM Check #26: Official SMS/mailto/wa.me handoff links route KE, PESCO, & LESCO cleanly + Copy Text uses execCommand fallback', async () => {
    const lescoAudit = runHaqGuardAudit(BILL_PRESETS[0]!.input, { humanApproved: true });
    await act(async () => {
      root.render(
        <VaultAndPacketView
          key="h-lesco"
          locale="en"
          input={BILL_PRESETS[0]!.input}
          audit={lescoAudit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '{}'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });

    const smsLink = container.querySelector('[data-testid="handoff-sms-link"]') as HTMLAnchorElement;
    const emailLink = container.querySelector('[data-testid="handoff-email-link"]') as HTMLAnchorElement;
    const waLink = container.querySelector('[data-testid="handoff-wa-link"]') as HTMLAnchorElement;

    expect(smsLink.href).toMatch(/^sms:8118\?body=/);
    expect(decodeURIComponent(smsLink.href.split('?body=')[1] ?? '').length).toBeLessThanOrEqual(160);
    expect(emailLink.href).toContain('mailto:qaccms@pitc.com.pk?cc=ccms@pitc.com.pk');
    expect(waLink.href).toMatch(/^https:\/\/wa\.me\/\?text=/);

    // Simulate clipboard unavailable -> triggers document.execCommand('copy') fallback cleanly
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined
    });
    const execSpy = vi.fn(() => true);
    (document as unknown as { execCommand: (cmd: string) => boolean }).execCommand = execSpy;

    await act(async () => {
      (container.querySelector('[data-testid="copy-packet-text-btn"]') as HTMLButtonElement).click();
    });
    expect(execSpy).toHaveBeenCalledWith('copy');
    expect(container.querySelector('[data-testid="copy-packet-status"]')?.textContent).toContain(
      'copied'
    );

    // Check KE handoffs: sms:8119, mailto:customer.care@ke.com.pk, wa.me/923480000118
    const keInput = { ...BILL_PRESETS[0]!.input, utility: 'KE' as const, referenceNumber: '1234567890123' };
    const keAudit = runHaqGuardAudit(keInput, { humanApproved: true });
    await act(async () => {
      root.render(
        <VaultAndPacketView
          key="h-ke"
          locale="en"
          input={keInput}
          audit={keAudit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '{}'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });
    expect((container.querySelector('[data-testid="handoff-sms-link"]') as HTMLAnchorElement).href).toMatch(
      /^sms:8119\?body=/
    );
    expect((container.querySelector('[data-testid="handoff-email-link"]') as HTMLAnchorElement).href).toContain(
      'mailto:customer.care@ke.com.pk?cc=ccms@pitc.com.pk'
    );
    expect((container.querySelector('[data-testid="handoff-wa-link"]') as HTMLAnchorElement).href).toMatch(
      /^https:\/\/wa\.me\/923480000118\?text=/
    );

    // Check PESCO handoff: wa.me/923701341078
    const pescoAudit = runHaqGuardAudit(BILL_PRESETS[3]!.input, { humanApproved: true });
    await act(async () => {
      root.render(
        <VaultAndPacketView
          key="h-pesco"
          locale="en"
          input={BILL_PRESETS[3]!.input}
          audit={pescoAudit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '{}'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });
    expect((container.querySelector('[data-testid="handoff-wa-link"]') as HTMLAnchorElement).href).toMatch(
      /^https:\/\/wa\.me\/923701341078\?text=/
    );
  });

  it('DOM Check #27 & #28: CSM Tools covers (a)-(e) live UI + Subsidy QR Scam Verifier + Solar Net-Billing helper', async () => {
    await act(async () => {
      root.render(<CsmToolsView locale="en" input={BILL_PRESETS[0]!.input} />);
    });

    // (a) CSM 6.8.2 Installment Markup: 1st on time -> Rs 0.00; 2nd -> 14% p.a. pro-rata & flat overcharge flag
    expect(container.querySelector('[data-testid="csm-installment-result"]')?.textContent).toContain(
      'Legal Expected Markup: Rs 0.00 | Overcharge: Rs 2,520.00'
    );
    await act(async () => {
      setReactInputValue(container.querySelector('#inst-num') as HTMLInputElement, '2');
    });
    expect(container.querySelector('[data-testid="csm-installment-result"]')?.textContent).toContain(
      'Legal Expected Markup: Rs 207.12'
    );
    expect(container.querySelector('[data-testid="csm-installment-result"]')?.textContent).toContain(
      'flat 14% clerk overcharge detected'
    );

    // (b) CSM 8.5.3 RCO Fee Tiers: Rs 0 without ERO, Rs 500 <=5k, Rs 10,000 >1M
    expect(container.querySelector('[data-testid="csm-rco-result"]')?.textContent).toContain(
      'Statutory RCO Fee: Rs 0'
    );
    await act(async () => {
      setReactInputValue(container.querySelector('#rco-arrear') as HTMLInputElement, '4500');
      (container.querySelector('#rco-ero-checkbox') as HTMLInputElement).click();
    });
    expect(container.querySelector('[data-testid="csm-rco-result"]')?.textContent).toContain(
      'Statutory RCO Fee: Rs 500'
    );
    await act(async () => {
      setReactInputValue(container.querySelector('#rco-arrear') as HTMLInputElement, '1500000');
    });
    expect(container.querySelector('[data-testid="csm-rco-result"]')?.textContent).toContain(
      'Statutory RCO Fee: Rs 10,000'
    );

    // (c) CSM 10.3.1(d) Bank/Wallet PKT Cutoff 72h alert
    await act(async () => {
      setReactInputValue(container.querySelector('#pay-channel') as HTMLSelectElement, 'bank_branch');
      setReactInputValue(container.querySelector('#pay-hour') as HTMLInputElement, '18');
    });
    expect(container.querySelector('[data-testid="csm-cutoff-result"]')?.textContent).toContain(
      'DO NOT DOUBLE-PAY'
    );
    expect(container.querySelector('[data-testid="csm-cutoff-result"]')?.textContent).toContain(
      '72-hour LPS waiver'
    );

    // (d) CSM 4.3.6 Vacant / "SS" Shield & (e) CSM 8.2.9 Tenant Disconnection Protection
    await act(async () => {
      (container.querySelector('#csm-vacant-checkbox') as HTMLInputElement).click();
      setReactInputValue(container.querySelector('#csm-vacant-arrears') as HTMLInputElement, '4500');
    });
    expect(container.querySelector('[data-testid="csm-vacant-result"]')?.textContent).toContain(
      'Rs 4,500'
    );

    await act(async () => {
      (container.querySelector('#csm-tenant-checkbox') as HTMLInputElement).click();
      (container.querySelector('#csm-pending-complaint-checkbox') as HTMLInputElement).click();
    });
    expect(container.querySelector('[data-testid="csm-tenant-result"]')?.textContent).toContain(
      'NEPRA CSM 8.2.9'
    );

    // Check #28: Subsidy Scam Verifier & Solar Net-Billing Helper
    const scamArea = container.querySelector('#scam-verifier-input') as HTMLTextAreaElement;
    await act(async () => {
      setReactInputValue(scamArea, 'https://css.pitc.com.pk/check-eligibility');
    });
    expect(container.querySelector('[data-testid="csm-scam-result"]')?.textContent).toContain(
      'SAFE_OFFICIAL'
    );

    await act(async () => {
      setReactInputValue(scamArea, 'bit.ly/free-subsidy');
    });
    expect(container.querySelector('[data-testid="csm-scam-result"]')?.textContent).toContain(
      'SUSPICIOUS_SCAM'
    );

    await act(async () => {
      setReactInputValue(scamArea, 'Send CNIC OTP via EasyPaisa 03001234567');
    });
    const scamText = container.querySelector('[data-testid="csm-scam-result"]')?.textContent ?? '';
    expect(scamText).toContain('SUSPICIOUS_SCAM');
    expect(scamText).toContain('CNIC');
    expect(scamText).toContain('OTP');

    const solarText = container.querySelector('[data-testid="csm-solar-result"]')?.textContent ?? '';
    expect(solarText).toContain('Rs 675/kW');
    expect(solarText).toContain('Evening Peak import');
    expect(solarText).toContain('S.R.O. 251(I)/2026 & S.R.O. 547(I)/2026');
  });

  it('DOM Check #29: 60s Judge Tour steps 1 -> 2 -> 3 -> 4 -> Prev -> Close cleanly without stuck modals or stuck Parent Mode', async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="tour-toggle-btn"]') as HTMLButtonElement).click();
    });

    // Step 1: Pro-Rata Trap on Bill Auditor
    expect(container.textContent).toContain('CSM 6.1.1.1 Pro-Rata >30-Day Trap');
    expect(container.querySelector('#units-input')).not.toBeNull();

    // Step 1 -> 2: Genuine Lock on Event Firewall
    await act(async () => {
      (container.querySelector('[data-testid="tour-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Evidence-Gated Anti-Abuse Lock & 2nd Meter ROI');
    expect(container.querySelector('#fw-typical')).not.toBeNull();

    // Step 2 -> 3: CDD Weather Shield
    await act(async () => {
      (container.querySelector('[data-testid="tour-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Weather-Adjusted CDD Shield & 6-Mo Penalty SVG');
    expect(container.querySelector('#cdd-city')).not.toBeNull();

    // Step 3 -> 4: Simple Parent Mode
    await act(async () => {
      (container.querySelector('[data-testid="tour-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="parent-mode-view"]')).not.toBeNull();

    // Step 4 -> Prev (3): exits Parent Mode cleanly back to CDD
    await act(async () => {
      (container.querySelector('[data-testid="tour-prev-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="parent-mode-view"]')).toBeNull();
    expect(container.querySelector('#cdd-city')).not.toBeNull();

    // Step 3 -> 4 -> Close (Finish Tour): exits BOTH Tour Banner & Parent Mode cleanly with 0 open dialogs
    await act(async () => {
      (container.querySelector('[data-testid="tour-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="parent-mode-view"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="tour-finish-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="parent-mode-view"]')).toBeNull();
    expect(container.querySelector('[data-testid="nav-tab-audit"]')).not.toBeNull();
    expect(document.querySelector('dialog[open]')).toBeNull();
  });
});
