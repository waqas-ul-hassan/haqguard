// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmsHandoffModal, generateQrMatrix, resolveSmsShortcode } from '../components/SmsHandoffModal.js';
import {
  BLOB_REVOKE_DELAY_MS,
  MAX_HANDOFF_URL_LENGTH,
  PITC_PRIMARY_EMAIL,
  PITC_QA_CC_EMAIL,
  buildEmailHandoff,
  buildSmsUri,
  buildWhatsAppUrl,
  copyTextToClipboard,
  detectDevicePlatform,
  openGmailCompose,
  openMailtoSafe,
  openWhatsAppHandoff,
  resolveSmsHandoff,
  triggerSafeBlobDownload,
  triggerSmsHandoff
} from './protocolLinks.js';

describe('protocolLinks — Email Handoff & PITC Routing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults PITC routing to ccms@pitc.com.pk (To) and qaccms@pitc.com.pk (CC) with %20 mailto spaces', () => {
    const res = buildEmailHandoff({
      subject: 'Overbilling Complaint Ref 12345678901234',
      body: 'Line one\nLine two with spaces'
    });

    expect(res.to).toBe(PITC_PRIMARY_EMAIL);
    expect(res.cc).toBe(PITC_QA_CC_EMAIL);
    expect(res.gmailUrl).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1/);
    expect(res.gmailUrl).toContain(`to=${encodeURIComponent(PITC_PRIMARY_EMAIL)}`);
    expect(res.gmailUrl).toContain(`cc=${encodeURIComponent(PITC_QA_CC_EMAIL)}`);
    expect(res.mailtoUrl).toMatch(/^mailto:ccms@pitc\.com\.pk\?cc=qaccms%40pitc\.com\.pk/);
    expect(res.mailtoUrl).toContain('Line%20two%20with%20spaces');
    expect(res.mailtoUrl).not.toContain('+');
    expect(res.wasCapped).toBe(false);
  });

  it('caps Gmail Web Compose URL at <= 1800 chars and auto-copies full email text when capped', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock }
    });

    const longBody = 'NEPRA S.R.O. 279(I)/2026 Overcharge Evidence '.repeat(120);
    const opener = vi.fn();

    const res = await openGmailCompose(
      {
        subject: 'Urgent Billing Audit',
        body: longBody
      },
      opener
    );

    expect(res.wasCapped).toBe(true);
    expect(res.gmailUrl.length).toBeLessThanOrEqual(MAX_HANDOFF_URL_LENGTH);
    expect(res.copiedToClipboard).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith(res.fullText);
    expect(opener).toHaveBeenCalledWith(res.gmailUrl);

    // Ensure no partial %XX escape at the end of the capped Gmail URL
    const bodyParam = res.gmailUrl.split('&body=')[1] ?? '';
    expect(() => decodeURIComponent(bodyParam)).not.toThrow();
  });

  it('navigates mailto in-place without target="_blank" and falls back to textarea execCommand for copy', async () => {
    const navSpy = vi.fn();
    openMailtoSafe('mailto:ccms@pitc.com.pk?subject=Test%20Subject', navSpy);
    expect(navSpy).toHaveBeenCalledWith('mailto:ccms@pitc.com.pk?subject=Test%20Subject');

    // Force clipboard API failure to exercise <textarea> + execCommand('copy') fallback
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
    });
    const execSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execSpy
    });

    const copied = await copyTextToClipboard('Full complaint packet text');
    expect(copied).toBe(true);
    expect(execSpy).toHaveBeenCalledWith('copy');
  });
});

describe('protocolLinks — Smart SMS 8118 / 8119 Handoff', () => {
  it('detects iOS (including iPadOS desktop-mode), Android, and Desktop accurately', () => {
    expect(
      detectDevicePlatform({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        maxTouchPoints: 5
      })
    ).toBe('ios');

    expect(
      detectDevicePlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5
      })
    ).toBe('ios');

    expect(
      detectDevicePlatform({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
        maxTouchPoints: 5
      })
    ).toBe('android');

    expect(
      detectDevicePlatform({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0.0.0',
        platform: 'Linux x86_64',
        maxTouchPoints: 0
      })
    ).toBe('desktop');
  });

  it('builds OS-correct sms:8118 and sms:8119 URIs and triggers mobile nav vs desktop modal', () => {
    expect(buildSmsUri('8118', 'BILL 12345678901234', 'ios')).toBe(
      'sms:8118&body=BILL%2012345678901234'
    );
    expect(buildSmsUri('8119', 'KE 0400012345678', 'android')).toBe(
      'sms:8119?body=KE%200400012345678'
    );

    const mobileNav = vi.fn();
    const mobileModal = vi.fn();
    const mobileState = triggerSmsHandoff('8118', 'METER 12345', {
      detectPlatform: () => 'ios',
      navigate: mobileNav,
      onOpenDesktopModal: mobileModal
    });
    expect(mobileState.shouldOpenModal).toBe(false);
    expect(mobileNav).toHaveBeenCalledWith('sms:8118&body=METER%2012345');
    expect(mobileModal).not.toHaveBeenCalled();

    const desktopNav = vi.fn();
    const desktopModal = vi.fn();
    const desktopState = resolveSmsHandoff('8119', 'KE 98765', () => 'desktop');
    expect(desktopState.shouldOpenModal).toBe(true);

    triggerSmsHandoff('8119', 'KE 98765', {
      detectPlatform: () => 'desktop',
      navigate: desktopNav,
      onOpenDesktopModal: desktopModal
    });
    expect(desktopNav).not.toHaveBeenCalled();
    expect(desktopModal).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: '8119',
        body: 'KE 98765',
        platform: 'desktop',
        shouldOpenModal: true
      })
    );
  });
});

describe('protocolLinks — URL-Length-Capped wa.me', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps wa.me URL at <= 1800 chars without splitting UTF-16 surrogates or %XX escapes and auto-copies', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock }
    });

    // Mix of emoji (surrogate pairs) and Urdu multi-byte characters
    const heavyText = '⚡ حق گارڈ بل آڈٹ 📄 '.repeat(120);
    const opener = vi.fn();

    const result = await openWhatsAppHandoff('923480000118', heavyText, { opener });

    expect(result.wasCapped).toBe(true);
    expect(result.url.length).toBeLessThanOrEqual(MAX_HANDOFF_URL_LENGTH);
    expect(result.url).toMatch(/^https:\/\/wa\.me\/923480000118\?text=/);
    expect(result.copiedToClipboard).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith(heavyText);
    expect(opener).toHaveBeenCalledWith(result.url);

    // Decoding the text query param must never throw URIError and must not end with lone surrogate
    const encodedPart = result.url.split('?text=')[1] ?? '';
    const decoded = decodeURIComponent(encodedPart);
    expect(decoded.length).toBeGreaterThan(0);
    const lastCodeUnit = decoded.charCodeAt(decoded.length - 1);
    expect(lastCodeUnit < 0xd800 || lastCodeUnit > 0xdbff).toBe(true);
  });

  it('does not cap short wa.me messages', () => {
    const res = buildWhatsAppUrl('923701341078', 'PESCO Ref 12345678901234');
    expect(res.wasCapped).toBe(false);
    expect(res.url).toBe('https://wa.me/923701341078?text=PESCO%20Ref%2012345678901234');
  });
});

describe('protocolLinks — 10-Second Delayed URL.revokeObjectURL()', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('delays URL.revokeObjectURL by exactly 10000ms (not at 0ms or 9999ms)', () => {
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:https://haqguard.local/test-ics');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const blob = new Blob(['BEGIN:VCALENDAR\nEND:VCALENDAR'], { type: 'text/calendar' });
    const createdUrl = triggerSafeBlobDownload(blob, 'haqguard-hearing.ics');

    expect(BLOB_REVOKE_DELAY_MS).toBe(10_000);
    expect(createdUrl).toBe('blob:https://haqguard.local/test-ics');
    expect(createSpy).toHaveBeenCalledTimes(1);

    // 0ms: must NOT be revoked
    expect(revokeSpy).not.toHaveBeenCalled();

    // 9999ms: must STILL NOT be revoked
    vi.advanceTimersByTime(9999);
    expect(revokeSpy).not.toHaveBeenCalled();

    // 10000ms: MUST be revoked now
    vi.advanceTimersByTime(1);
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith('blob:https://haqguard.local/test-ics');
  });
});

describe('SmsHandoffModal & Offline ISO/IEC 18004 QR Generator', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('generates valid ISO/IEC 18004 QR matrices with 7x7 finder patterns', () => {
    const matrix = generateQrMatrix('SMSTO:8118:REF 12345678901234');
    const n = matrix.length;
    expect(n).toBeGreaterThanOrEqual(21);
    expect((n - 17) % 4).toBe(0);

    // Top-left finder pattern outer border & center 3x3
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[0]?.[6]).toBe(true);
    expect(matrix[6]?.[0]).toBe(true);
    expect(matrix[1]?.[1]).toBe(false);
    expect(matrix[3]?.[3]).toBe(true);

    // Top-right & bottom-left finder centers
    expect(matrix[3]?.[n - 4]).toBe(true);
    expect(matrix[n - 4]?.[3]).toBe(true);
  });

  it('renders SmsHandoffModal with >=4 module quiet zone SVG, <bdi dir="ltr"> shortcode, and safe fallback sms: link', async () => {
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(SmsHandoffModal, {
          isOpen: true,
          recipient: '8118',
          body: 'OVERBILL REF 12345678901234',
          locale: 'ur',
          onClose
        })
      );
    });

    const dialog = container.querySelector('[data-testid="sms-handoff-modal"]');
    expect(dialog).not.toBeNull();

    const svg = container.querySelector('[data-testid="sms-handoff-qr-svg"]');
    expect(svg).not.toBeNull();
    const viewBox = svg?.getAttribute('viewBox') ?? '';
    const [, , vbWidth, vbHeight] = viewBox.split(' ').map(Number);
    const expectedMatrixSize = generateQrMatrix('SMSTO:8118:OVERBILL REF 12345678901234').length;
    expect(vbWidth).toBe(expectedMatrixSize + 8); // >=4 module quiet zone on each side
    expect(vbHeight).toBe(expectedMatrixSize + 8);

    const bgRect = svg?.querySelector('rect');
    const qrPath = svg?.querySelector('path');
    expect(bgRect?.getAttribute('fill')).toBe('#ffffff');
    expect(qrPath?.getAttribute('fill')).toBe('#000000');

    const bdi = container.querySelector('bdi[dir="ltr"]');
    expect(bdi?.textContent).toBe('8118');

    const fallbackLink = container.querySelector('a[href^="sms:8118?body="]');
    expect(fallbackLink).not.toBeNull();
    expect(fallbackLink?.getAttribute('target')).toBeNull();

    // Escape key closes modal
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R3 & R5.3: switches SMS shortcode 8119 (KE) vs 8118 (PITC), uses sm:inset-0 sm:m-auto, and keeps <dialog> mounted without JSX open attribute', async () => {
    expect(resolveSmsShortcode('KE')).toBe('8119');
    expect(resolveSmsShortcode('IESCO')).toBe('8118');
    expect(resolveSmsShortcode('PESCO')).toBe('8118');

    const origShowModal = HTMLDialogElement.prototype.showModal;
    const origClose = HTMLDialogElement.prototype.close;
    const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const closeSpy = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    HTMLDialogElement.prototype.showModal = showModalSpy;
    HTMLDialogElement.prototype.close = closeSpy;

    try {
      await act(async () => {
        root.render(
          createElement(SmsHandoffModal, {
            isOpen: false,
            recipient: '8118',
            utility: 'KE',
            body: 'KE 0400012345678',
            locale: 'en',
            onClose: () => {}
          })
        );
      });

      const dialog = container.querySelector('[data-testid="sms-handoff-modal"]') as HTMLDialogElement;
      expect(dialog).not.toBeNull();
      expect(dialog.hasAttribute('open')).toBe(false);
      expect(dialog.className).toContain('sm:inset-0');
      expect(dialog.className).toContain('sm:m-auto');
      expect(dialog.className).not.toContain('sm:inset-auto');

      // Open with KE utility -> resolves 8119 (even if fallback recipient was 8118)
      await act(async () => {
        root.render(
          createElement(SmsHandoffModal, {
            isOpen: true,
            recipient: '8118',
            utility: 'KE',
            body: 'KE 0400012345678',
            locale: 'en',
            onClose: () => {}
          })
        );
      });
      expect(showModalSpy).toHaveBeenCalledTimes(1);
      expect(container.querySelector('bdi[dir="ltr"]')?.textContent).toBe('8119');
      expect(container.querySelector('a[href^="sms:8119?body="]')).not.toBeNull();

      // Switch to IESCO -> resolves 8118
      await act(async () => {
        root.render(
          createElement(SmsHandoffModal, {
            isOpen: true,
            recipient: '8119',
            utility: 'IESCO',
            body: 'BILL 12345678901234',
            locale: 'en',
            onClose: () => {}
          })
        );
      });
      expect(container.querySelector('bdi[dir="ltr"]')?.textContent).toBe('8118');
      expect(container.querySelector('a[href^="sms:8118?body="]')).not.toBeNull();

      // Close -> invokes close()
      await act(async () => {
        root.render(
          createElement(SmsHandoffModal, {
            isOpen: false,
            recipient: '8118',
            utility: 'IESCO',
            body: 'BILL 12345678901234',
            locale: 'en',
            onClose: () => {}
          })
        );
      });
      expect(closeSpy).toHaveBeenCalled();
    } finally {
      HTMLDialogElement.prototype.showModal = origShowModal;
      HTMLDialogElement.prototype.close = origClose;
    }
  });
});
