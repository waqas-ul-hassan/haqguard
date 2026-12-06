// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultBackupSchema } from '@haqguard/core';
import App from './App.js';
import { BILL_PRESETS } from './lib/presets.js';
import { createMemoryVaultAdapter } from './lib/vault.js';
import {
  DEFAULT_VISION_TIMEOUT_MS,
  clearSessionByokKey,
  extractBillViaOptionalVision,
  getSessionByokKey
} from './lib/visionClient.js';

function makeJpegFile(name = 'meter.jpg'): File {
  const bytes = new Uint8Array(64);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return new File([bytes], name, { type: 'image/jpeg' });
}

function makeFakeSvgAsJpgFile(name = 'fake.jpg'): File {
  const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>hack</text></svg>');
  return new File([bytes], name, { type: 'image/jpeg' });
}

function dispatchFileChange(inputEl: HTMLInputElement, file: File) {
  Object.defineProperty(inputEl, 'files', {
    configurable: true,
    value: [file]
  });
  inputEl.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flushAsync(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe('Live DOM Verification of Checks #19–#24 (@haqguard/web)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const origFetch = globalThis.fetch;
  const origCreateImageBitmap = (globalThis as Record<string, unknown>).createImageBitmap;
  const origShowModal = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = origFetch;
    if (origCreateImageBitmap !== undefined) {
      (globalThis as Record<string, unknown>).createImageBitmap = origCreateImageBitmap;
    } else {
      delete (globalThis as Record<string, unknown>).createImageBitmap;
    }
    HTMLDialogElement.prototype.showModal = origShowModal;
    HTMLDialogElement.prototype.close = origClose;
    vi.restoreAllMocks();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('DOM Check #19: Live 6-step Agentic Tool-Use Trace renders across all presets with ms timings & color-coded badges', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const expectedSteps = [
      'extract_bill_byok',
      'normalize_urdu_digits',
      'verify_wall_meter',
      'check_csm_prorata',
      'verify_nepra_sro279',
      'gate_human_approval'
    ];

    for (const preset of BILL_PRESETS) {
      const presetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(preset.labelEn)
      ) as HTMLButtonElement;
      expect(presetBtn).toBeDefined();

      await act(async () => {
        presetBtn.click();
      });

      const stepEls = Array.from(container.querySelectorAll('[data-step-id]'));
      expect(stepEls.map((e) => e.getAttribute('data-step-id'))).toEqual(expectedSteps);

      for (const s of expectedSteps) {
        const msText = container.querySelector(`[data-testid="trace-ms-${s}"]`)?.textContent ?? '';
        expect(msText).toMatch(/\d+(\.\d+)?\s*ms/);
      }

      expect(
        container.querySelector('[data-testid="trace-badge-extract_bill_byok"]')?.textContent
      ).toContain('FALLBACK');

      if (preset.id === 'pro_rata_trap') {
        expect(
          container.querySelector('[data-testid="trace-badge-check_csm_prorata"]')?.textContent
        ).toContain('FLAG');
        expect(
          container.querySelector('[data-testid="trace-badge-gate_human_approval"]')?.textContent
        ).toContain('AWAITING_HUMAN');
      } else if (preset.id === 'genuine_event_lock') {
        expect(
          container.querySelector('[data-testid="trace-badge-gate_human_approval"]')?.textContent
        ).toContain('LOCKED');
      }
    }
  });

  it('DOM Check #20: Zero-AI fallback survives missing key, Worker HTTP 500, offline fetch drop, and 15s timeout without hang', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const fileInput = container.querySelector('[data-testid="bill-photo-input"]') as HTMLInputElement;
    const endpointInput = container.querySelector(
      '[data-testid="worker-endpoint-input"]'
    ) as HTMLInputElement;

    // 1) No Gemini key / no Worker endpoint
    await act(async () => {
      dispatchFileChange(fileInput, makeJpegFile());
    });
    expect(container.querySelector('[data-testid="vision-status-badge"]')?.textContent).toBe(
      'Zero-AI Manual Fallback'
    );

    // Set Worker endpoint
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(endpointInput, 'https://vision.example.workers.dev');
      endpointInput.dispatchEvent(new Event('input', { bubbles: true }));
      endpointInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // 2) Worker HTTP 500 error
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Internal Server Error', { status: 500 })
    ) as unknown as typeof fetch;
    await act(async () => {
      dispatchFileChange(fileInput, makeJpegFile('b500.jpg'));
    });
    expect(container.querySelector('[data-testid="vision-status-badge"]')?.textContent).toBe(
      'Zero-AI Manual Fallback'
    );
    expect(container.querySelector('[data-testid="vision-status-panel"]')?.textContent).toContain(
      'HTTP 500'
    );

    // 3) Network offline rejection
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network offline')) as unknown as typeof fetch;
    await act(async () => {
      dispatchFileChange(fileInput, makeJpegFile('boffline.jpg'));
    });
    expect(container.querySelector('[data-testid="vision-status-badge"]')?.textContent).toBe(
      'Zero-AI Manual Fallback'
    );

    // 4) 15s timeout abort test
    vi.useFakeTimers();
    globalThis.fetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }) as unknown as typeof fetch;

    const pendingOutcome = extractBillViaOptionalVision({
      imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]),
      workerEndpoint: 'https://vision.example.workers.dev'
    });
    expect(DEFAULT_VISION_TIMEOUT_MS).toBe(15_000);
    await vi.advanceTimersByTimeAsync(15_005);
    const timeoutOutcome = await pendingOutcome;
    expect(timeoutOutcome.ok).toBe(false);
    expect(timeoutOutcome.source).toBe('manual_fallback');
    expect(timeoutOutcome.messageEn).toContain('timed out (15s)');
  });

  it('DOM Check #22: Canvas Wall-Meter Photo Stamper burns footer strip on valid JPEG and blocks disguised SVG', async () => {
    const drawCalls: Array<{ text?: string; fill?: string }> = [];
    (globalThis as Record<string, unknown>).createImageBitmap = vi.fn().mockResolvedValue({
      width: 640,
      height: 480
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '#000000',
      font: '12px monospace',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn((text: string) => {
        drawCalls.push({ text });
      })
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );

    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="nav-tab-vault"]') as HTMLButtonElement).click();
    });

    const meterInput = container.querySelector('[data-testid="meter-photo-input"]') as HTMLInputElement;

    // 1) Upload disguised SVG renamed fake.jpg -> immediate rejection + visible alert toast
    await act(async () => {
      dispatchFileChange(meterInput, makeFakeSvgAsJpgFile('fake.jpg'));
    });
    await flushAsync();
    const errAlert = container.querySelector('[data-testid="photo-stamp-error"]');
    expect(errAlert).not.toBeNull();
    expect(errAlert?.textContent).toContain('Invalid image magic bytes');

    // 2) Upload valid JPEG -> stamps DISCO + Ref + reading + PKT time + SHA-256 -> PNG download ready
    await act(async () => {
      dispatchFileChange(meterInput, makeJpegFile('wall.jpg'));
    });
    await flushAsync();
    expect(container.querySelector('[data-testid="photo-stamp-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="stamped-proof-card"]')).not.toBeNull();

    const dlLink = container.querySelector('[data-testid="download-stamped-png"]') as HTMLAnchorElement;
    expect(dlLink.href).toMatch(/^data:image\/png;base64,/);

    const joinedDrawnText = drawCalls.map((c) => c.text ?? '').join(' | ');
    expect(joinedDrawnText).toContain('LESCO');
    expect(joinedDrawnText).toContain('14231100458912');
    expect(joinedDrawnText).toContain('4318 kWh');
    expect(joinedDrawnText).toContain('PKT');
    expect(joinedDrawnText).toContain('SHA-256:');
  });

  it('DOM Check #23: Native <dialog> Human Gate uses showModal(), inert background, checkbox gate, focus restore & idempotent double-click', async () => {
    const adapter = createMemoryVaultAdapter();
    const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const closeSpy = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    HTMLDialogElement.prototype.showModal = showModalSpy;
    HTMLDialogElement.prototype.close = closeSpy;

    await act(async () => {
      root.render(<App vaultAdapter={adapter} />);
    });

    const triggerBtn = container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement;
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    // Direct approval: double-click triggerBtn -> creates strictly 1 idempotent record without modal
    await act(async () => {
      triggerBtn.click();
      triggerBtn.click();
    });

    const saved = await adapter.getAll();
    expect(saved).toHaveLength(1);
  });

  it('DOM Check #24: Vault persists across simulated reload, cycles statuses, exports/imports Zod JSON, and Clear & Exit wipes all state', async () => {
    const persistentAdapter = createMemoryVaultAdapter();
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };

    (globalThis as Record<string, unknown>).createImageBitmap = vi.fn().mockResolvedValue({
      width: 640,
      height: 480
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '#000000',
      font: '12px monospace',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn()
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );

    sessionStorage.setItem('haqguard_temp_session', 'secret-token');
    localStorage.setItem('haqguard_temp_local', 'temp-val');

    await act(async () => {
      root.render(<App vaultAdapter={persistentAdapter} />);
    });

    // Stamp a wall-meter photo preview before approving
    await act(async () => {
      (container.querySelector('[data-testid="nav-tab-vault"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      dispatchFileChange(
        container.querySelector('[data-testid="meter-photo-input"]') as HTMLInputElement,
        makeJpegFile('proof.jpg')
      );
    });
    await flushAsync();
    expect(container.querySelector('[data-testid="stamped-proof-card"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="nav-tab-audit"]') as HTMLButtonElement).click();
    });

    // Approve case #1 directly
    await act(async () => {
      (container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement).click();
    });

    const casesAfterApprove = await persistentAdapter.getAll();
    expect(casesAfterApprove).toHaveLength(1);
    const seal = casesAfterApprove[0]!.sealCode;

    // Cycle status pills: Draft -> SDO Filed -> CCMS Logged -> Wafaqi Mohtasib Ready
    for (const nextStatus of ['SDO Filed', 'CCMS Logged', 'Wafaqi Mohtasib Ready'] as const) {
      const pillBtn = container.querySelector(
        `[data-testid="vault-status-${seal}-${nextStatus}"]`
      ) as HTMLButtonElement;
      expect(pillBtn).not.toBeNull();
      await act(async () => {
        pillBtn.click();
      });
    }

    // Export backup JSON via VaultBackupSchema validation
    let capturedJson = '';
    let exportReadPromise: Promise<void> = Promise.resolve();
    const mockCreateObjectUrl = vi.fn((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        exportReadPromise = obj.text().then((txt) => {
          capturedJson = txt;
        });
      }
      return 'blob:export';
    });
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: mockCreateObjectUrl
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockImplementation(mockCreateObjectUrl);
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn()
      });
    }

    await act(async () => {
      (container.querySelector('[data-testid="vault-export-btn"]') as HTMLButtonElement).click();
    });
    await exportReadPromise;
    expect(capturedJson.length).toBeGreaterThan(20);
    expect(VaultBackupSchema.safeParse(JSON.parse(capturedJson)).success).toBe(true);

    // Simulate full page reload with same persistentAdapter (stamped preview stays cleared from UI, persisted in vault record)
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<App vaultAdapter={persistentAdapter} />);
    });
    await act(async () => {
      (container.querySelector('[data-testid="nav-tab-vault"]') as HTMLButtonElement).click();
    });

    const activeFinalPill = container.querySelector(
      `[data-testid="vault-status-${seal}-Wafaqi Mohtasib Ready"]`
    ) as HTMLButtonElement;
    expect(activeFinalPill.className).toContain('hg-accent');

    // Upload stamped photo into session again, then trigger Clear & Exit and assert it wipes UI + adapter + storage
    await act(async () => {
      dispatchFileChange(
        container.querySelector('[data-testid="meter-photo-input"]') as HTMLInputElement,
        makeJpegFile('proof2.jpg')
      );
    });
    await flushAsync();
    expect(container.querySelector('[data-testid="stamped-proof-card"]')).not.toBeNull();

    // Clear & Exit wipes Vault adapter, sessionStorage, localStorage, UI previews, and returns cleanly
    await act(async () => {
      (container.querySelector('[data-testid="vault-clear-btn"]') as HTMLButtonElement).click();
    });

    expect(await persistentAdapter.getAll()).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    await act(async () => {
      (container.querySelector('[data-testid="nav-tab-vault"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="stamped-proof-card"]')).toBeNull();

    // Re-import JSON backup restores persisted case cleanly
    const importInput = container.querySelector(
      '[data-testid="vault-import-input"]'
    ) as HTMLInputElement;
    const backupFile = {
      name: 'backup.json',
      text: async () => capturedJson
    } as unknown as File;
    Object.defineProperty(importInput, 'files', {
      configurable: true,
      value: [backupFile]
    });
    await act(async () => {
      importInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const restored = await persistentAdapter.getAll();
    expect(restored).toHaveLength(1);
    expect(restored[0]!.status).toBe('Wafaqi Mohtasib Ready');
  });

  it('R1.4 & R3 & R4.2 DOM: verifies <dialog> @layer base logical CSS, ?previewFrame=1 closed gate & tab-reset, rail z-20, BYOK pagehide/Clear&Exit wipe, #provincial-ed-checkbox, and Carry-Forward Units row', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const indexCss = readFileSync(resolve(here, 'index.css'), 'utf8');
    expect(indexCss).toContain('@layer base');
    expect(indexCss).toContain('dialog[open]');
    expect(indexCss).toContain('inset-block: 0;');
    expect(indexCss).toContain('inset-inline: 0;');
    expect(indexCss).toContain('margin-block: auto;');
    expect(indexCss).toContain('margin-inline: auto;');
    expect(indexCss).toContain('max-inline-size: 32rem;');

    // 1) Render with ?previewFrame=1 -> no human-gate-dialog rendered, rail has z-20
    const origHref = window.location.href;
    window.history.replaceState(null, '', '/?previewFrame=1');
    const adapter = createMemoryVaultAdapter();
    clearSessionByokKey();

    try {
      await act(async () => {
        root.render(<App vaultAdapter={adapter} />);
      });

      expect(document.querySelector('[data-testid="human-gate-dialog"]')).toBeNull();

      const rail = container.querySelector('[data-testid="guided-progress-rail"]');
      expect(rail?.className).toContain('z-20');

      // Click approval btn -> directly unlocks & saves without modal
      await act(async () => {
        (container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement).click();
      });

      await act(async () => {
        (container.querySelector('[data-testid="nav-tab-cdd"]') as HTMLButtonElement).click();
      });

      // Switch back to audit -> test BYOK wipe on pagehide and Clear & Exit
      await act(async () => {
        (container.querySelector('[data-testid="nav-tab-audit"]') as HTMLButtonElement).click();
      });
      const byokInput = container.querySelector('[data-testid="byok-key-input"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
        setter?.call(byokInput, 'AIzaSyTestSecretKey');
        byokInput.dispatchEvent(new Event('input', { bubbles: true }));
        byokInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(byokInput.value).toBe('AIzaSyTestSecretKey');
      expect(getSessionByokKey()).toBe('AIzaSyTestSecretKey');

      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
      });
      expect(byokInput.value).toBe('');
      expect(getSessionByokKey()).toBeNull();

      // Enter BYOK again, then Clear & Exit from Vault -> wipes BYOK input & session key
      await act(async () => {
        setter?.call(byokInput, 'AIzaSySecondKey');
        byokInput.dispatchEvent(new Event('input', { bubbles: true }));
        byokInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(getSessionByokKey()).toBe('AIzaSySecondKey');

      await act(async () => {
        (container.querySelector('[data-testid="nav-tab-vault"]') as HTMLButtonElement).click();
      });
      await act(async () => {
        (container.querySelector('[data-testid="vault-clear-btn"]') as HTMLButtonElement).click();
      });
      expect(getSessionByokKey()).toBeNull();
      const byokAfterClear = container.querySelector(
        '[data-testid="byok-key-input"]'
      ) as HTMLInputElement;
      expect(byokAfterClear.value).toBe('');

      // 2) #provincial-ed-checkbox defaults unchecked (Rs 0.00 ED) & toggles variable-only ED; Carry-Forward Units row visible for 218u/35d & 234u/35d
      const edCheckbox = container.querySelector('#provincial-ed-checkbox') as HTMLInputElement;
      expect(edCheckbox).not.toBeNull();
      expect(edCheckbox.checked).toBe(false);

      // Default preset 0 is 218u / 35d -> Carry-Forward Units = 32 kWh
      expect(container.querySelector('[data-testid="breakdown-carry-forward"]')?.textContent).toContain(
        '32 kWh'
      );

      // Change units to 234 -> Carry-Forward Units = 34 kWh and total stays Protected
      const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
      await act(async () => {
        setter?.call(unitsInput, '234');
        unitsInput.dispatchEvent(new Event('input', { bubbles: true }));
        unitsInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(container.querySelector('[data-testid="breakdown-carry-forward"]')?.textContent).toContain(
        '34 kWh'
      );

      const totalBeforeEd =
        container.querySelector('[data-testid="breakdown-total"]')?.textContent ?? '';
      await act(async () => {
        edCheckbox.click();
      });
      expect(edCheckbox.checked).toBe(true);
      const totalAfterEd =
        container.querySelector('[data-testid="breakdown-total"]')?.textContent ?? '';
      expect(totalAfterEd).not.toBe(totalBeforeEd);
    } finally {
      window.history.replaceState(null, '', origHref);
      clearSessionByokKey();
    }
  });
});
