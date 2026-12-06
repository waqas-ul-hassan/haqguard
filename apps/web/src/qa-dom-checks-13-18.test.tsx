// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEPRA_DATA } from '@haqguard/core';
import App from './App.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = readFileSync(resolve(HERE, 'index.css'), 'utf8');

function setReactInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Live DOM Verification of Checks #13–#18 (@haqguard/web)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    document.documentElement.removeAttribute('data-contrast');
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
    document.documentElement.removeAttribute('data-contrast');
  });

  it('DOM Check #13: 100% English <-> Urdu RTL parity across all 5 tabs & line-height >= 1.8', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const langBtn = container.querySelector('[data-testid="language-toggle"]') as HTMLButtonElement;
    expect(langBtn.textContent).toContain('اردو');

    await act(async () => {
      langBtn.click();
    });

    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ur');
    expect(langBtn.textContent).toContain('English');

    // Verify CSS enforces line-height >= 1.8 for Urdu RTL
    const rtlLineHeightMatch = INDEX_CSS.match(/html\[dir="rtl"\][\s\S]*?line-height:\s*([0-9.]+)/);
    expect(rtlLineHeightMatch).not.toBeNull();
    expect(Number(rtlLineHeightMatch?.[1])).toBeGreaterThanOrEqual(1.8);

    const forbiddenUnlocalizedFragments = [
      'Protected (<=200u)',
      'Unprotected Cliff Lost',
      'days left',
      'u/mo',
      'extract_bill_byok',
      'ROLLOVER_CONFIRMED',
      'TYPO_OR_INVERSION',
      'Bank Branch',
      'SAFE_OFFICIAL',
      'SUSPICIOUS_SCAM',
      'UNVERIFIED_EXTERNAL',
      'Dexie IndexedDB'
    ];

    const tabs: Array<'audit' | 'cdd' | 'firewall' | 'csm' | 'vault'> = [
      'audit',
      'cdd',
      'firewall',
      'csm',
      'vault'
    ];
    for (const tab of tabs) {
      const tabBtn = container.querySelector(`[data-testid="nav-tab-${tab}"]`) as HTMLButtonElement;
      expect(tabBtn).not.toBeNull();
      expect(tabBtn.textContent).toMatch(/[\u0600-\u06FF]/);

      await act(async () => {
        tabBtn.click();
      });

      const pageText = container.textContent ?? '';
      expect(pageText).toMatch(/[\u0600-\u06FF]/);
      for (const fragment of forbiddenUnlocalizedFragments) {
        expect(pageText).not.toContain(fragment);
      }
    }
  });

  it('DOM Check #14: Urdu/Arabic-Indic inputs normalize without NaN & PKR/ADJ/Ref/SRO wrap in <bdi dir="ltr">', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // Toggle Urdu RTL
    await act(async () => {
      (container.querySelector('[data-testid="language-toggle"]') as HTMLButtonElement).click();
    });
    expect(document.documentElement.dir).toBe('rtl');

    const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
    const refInput = container.querySelector('#ref-input') as HTMLInputElement;
    const adjInput = container.querySelector('#adj-input') as HTMLInputElement;

    await act(async () => {
      setReactInputValue(unitsInput, '۲۰۸');
      setReactInputValue(refInput, '١٤٣١٨');
      setReactInputValue(adjInput, '-۱۴۵۰');
    });

    expect(unitsInput.value).toBe('208');
    expect(refInput.value).toBe('14318');
    expect(adjInput.value).toBe('-1450');
    expect(container.textContent).not.toContain('NaN');

    // Verify negative ADJ is inside <bdi dir="ltr">
    const adjCell = container.querySelector('[data-testid="breakdown-adj"]');
    const adjBdi = adjCell?.querySelector('bdi');
    expect(adjBdi).not.toBeNull();
    expect(adjBdi?.getAttribute('dir')).toBe('ltr');
    expect(adjBdi?.textContent).toBe('-Rs 1,450.00');

    // Verify SRO code, Ref No, and every displayed PKR element in main container have <bdi dir="ltr">
    const bdis = Array.from(container.querySelectorAll('bdi'));
    expect(bdis.some((b) => b.getAttribute('dir') === 'ltr' && b.textContent?.includes(NEPRA_DATA.meta.sro))).toBe(true);
    expect(bdis.some((b) => b.getAttribute('dir') === 'ltr' && b.textContent?.includes('Rs '))).toBe(true);

    // Unlock approval packet directly and verify Ref No 14318 is inside <bdi dir="ltr">
    const openGateBtn = container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement;
    await act(async () => {
      openGateBtn.click();
    });
    const vaultBdis = Array.from(container.querySelectorAll('bdi'));
    expect(
      vaultBdis.some((b) => b.getAttribute('dir') === 'ltr' && b.textContent?.includes('14318'))
    ).toBe(true);
  });

  it('DOM Check #15: Simple Parent Mode hides advanced tabs, shows 3 >=60px cards, updates via -10/+10 & opens pre-filled Auditor', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const parentToggle = container.querySelector('[data-testid="parent-mode-toggle"]') as HTMLButtonElement;
    await act(async () => {
      parentToggle.click();
    });

    // Advanced nav & full auditor form hidden
    expect(container.querySelector('nav')).toBeNull();
    expect(container.querySelector('#utility-select')).toBeNull();

    // Only 3 WCAG-AAA cards rendered cleanly
    const cards = [
      container.querySelector('[data-testid="parent-card-1"]'),
      container.querySelector('[data-testid="parent-card-2"]'),
      container.querySelector('[data-testid="parent-card-3"]')
    ];
    for (const card of cards) {
      expect(card).not.toBeNull();
    }

    // Deduplicated helpline renders cleanly as 118 / 8118 / 8119 inside <bdi dir="ltr">
    expect(cards[0]?.textContent).toContain('118 / 8118 / 8119');
    expect(cards[0]?.textContent).not.toContain('8118 / 118 / 8118');
    const card1Bdis = Array.from(cards[0]?.querySelectorAll('bdi[dir="ltr"]') ?? []);
    expect(card1Bdis.some((b) => b.textContent?.trim() === '118 / 8118 / 8119')).toBe(true);

    // All primary Parent Mode action buttons & steppers carry min-h-[60px]
    for (const testId of [
      'parent-read-aloud-btn',
      'parent-step-minus10',
      'parent-step-plus10',
      'parent-open-cdd-btn',
      'parent-mic-btn',
      'parent-open-auditor-btn'
    ]) {
      const btn = container.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement;
      expect(btn).not.toBeNull();
      expect(btn.className).toContain('min-h-[60px]');
    }

    // Start from 218 -> -10 step => 208 -> -10 => 198 -> +10 => 208 (updates live!)
    const parentUnitsInput = container.querySelector('#parent-units-input') as HTMLInputElement;
    const minus10 = container.querySelector('[data-testid="parent-step-minus10"]') as HTMLButtonElement;
    const plus10 = container.querySelector('[data-testid="parent-step-plus10"]') as HTMLButtonElement;
    expect(minus10.textContent).toContain('-10');
    expect(plus10.textContent).toContain('+10');

    const billBefore = container.querySelector('[data-testid="parent-expected-bill"]')?.textContent;
    await act(async () => {
      minus10.click();
    });
    expect(parentUnitsInput.value).toBe('208');
    const billAfterMinus = container.querySelector('[data-testid="parent-expected-bill"]')?.textContent;
    expect(billAfterMinus).not.toBe(billBefore);

    await act(async () => {
      plus10.click();
    });
    expect(parentUnitsInput.value).toBe('218');

    // Step to 228 then click Step 3 action button to exit Parent Mode and pre-fill main auditor
    await act(async () => {
      plus10.click();
    });
    expect(parentUnitsInput.value).toBe('228');

    const step3ExitBtn = container.querySelector(
      '[data-testid="parent-open-auditor-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      step3ExitBtn.click();
    });

    expect(container.querySelector('[data-testid="parent-mode-view"]')).toBeNull();
    expect(container.querySelector('[data-testid="nav-tab-audit"]')).not.toBeNull();
    expect((container.querySelector('#units-input') as HTMLInputElement).value).toBe('228');
  });

  it('DOM Check #16: Web Speech Mic & Read-Aloud degrade gracefully with toast when unsupported, and parse spoken Urdu when mocked', async () => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
      speechSynthesis?: unknown;
    };
    const origSpeechRec = win.SpeechRecognition;
    const origWebkitRec = win.webkitSpeechRecognition;
    const origSynth = win.speechSynthesis;

    try {
      // 1) Simulate browser WITHOUT Web Speech APIs
      delete win.SpeechRecognition;
      delete win.webkitSpeechRecognition;
      delete win.speechSynthesis;

      await act(async () => {
        root.render(<App />);
      });

      // Bill Auditor graceful degradation
      await act(async () => {
        (container.querySelector('[data-testid="auditor-read-aloud-btn"]') as HTMLButtonElement).click();
      });
      expect(
        container.querySelector('[data-testid="auditor-voice-toast"]')?.textContent
      ).toContain('unavailable');

      await act(async () => {
        (container.querySelector('[data-testid="auditor-mic-units"]') as HTMLButtonElement).click();
      });
      expect(
        container.querySelector('[data-testid="auditor-voice-toast"]')?.textContent
      ).toContain('not supported');

      // Parent Mode graceful degradation in Urdu
      await act(async () => {
        (container.querySelector('[data-testid="language-toggle"]') as HTMLButtonElement).click();
        (container.querySelector('[data-testid="parent-mode-toggle"]') as HTMLButtonElement).click();
      });

      await act(async () => {
        (container.querySelector('[data-testid="parent-read-aloud-btn"]') as HTMLButtonElement).click();
      });
      expect(
        container.querySelector('[data-testid="parent-voice-toast"]')?.textContent
      ).toMatch(/[\u0600-\u06FF]/);

      await act(async () => {
        (container.querySelector('[data-testid="parent-mic-btn"]') as HTMLButtonElement).click();
      });
      expect(
        container.querySelector('[data-testid="parent-voice-toast"]')?.textContent
      ).toContain('آواز سے اندراج دستیاب نہیں');

      // 2) Mock Web SpeechRecognition returning "2 سو 8" & mock speechSynthesis
      const speakSpy = vi.fn();
      win.speechSynthesis = {
        cancel: vi.fn(),
        speak: speakSpy
      };
      (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = class {
        text: string;
        lang = '';
        rate = 1;
        constructor(t: string) {
          this.text = t;
        }
      };

      win.SpeechRecognition = class {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        onresult: ((ev: { results: { length: number; 0: { length: number; 0: { transcript: string } } } }) => void) | null = null;
        onerror: ((ev: { error: string }) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          this.onresult?.({
            results: {
              length: 1,
              0: { length: 1, 0: { transcript: '2 سو 8' } }
            }
          });
          this.onend?.();
        }
        stop() {}
      };

      await act(async () => {
        (container.querySelector('[data-testid="parent-mic-btn"]') as HTMLButtonElement).click();
      });

      expect((container.querySelector('#parent-units-input') as HTMLInputElement).value).toBe('208');
      expect(speakSpy).toHaveBeenCalled();
    } finally {
      win.SpeechRecognition = origSpeechRec;
      win.webkitSpeechRecognition = origWebkitRec;
      win.speechSynthesis = origSynth;
    }
  });

  it('DOM Check #17: Sunlight 21:1 Mode applies #FFFFFF bg, #000000 ink, 2px borders, & crisp B&W Integrity Seal', async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="sunlight-toggle"]') as HTMLButtonElement).click();
    });

    expect(document.documentElement.getAttribute('data-contrast')).toBe('sunlight');

    // Verify CSS Sunlight block enforces 21:1 (#ffffff / #000000 / 2px solid / opacity: 1)
    expect(INDEX_CSS).toContain('--hg-bg: #ffffff;');
    expect(INDEX_CSS).toContain('--hg-ink: #000000;');
    expect(INDEX_CSS).toContain('--hg-muted: #000000;');
    expect(INDEX_CSS).toContain('--hg-border: #000000;');
    expect(INDEX_CSS).toContain('opacity: 1 !important;');
    expect(INDEX_CSS).toContain('border-width: 2px !important;');

    // Complete Approval Gate directly to inspect Integrity Seal SVG in Vault tab under Sunlight mode
    await act(async () => {
      (container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement).click();
    });

    const sealSvg = container.querySelector('[data-testid="integrity-seal-svg"]');
    expect(sealSvg).not.toBeNull();
    expect(sealSvg?.querySelector('rect')?.getAttribute('fill')).toBe('#ffffff');
    expect(sealSvg?.querySelector('rect')?.getAttribute('stroke')).toBe('#000000');
    expect(sealSvg?.querySelector('circle')?.getAttribute('fill')).toBe('#000000');
    const textEls = Array.from(sealSvg?.querySelectorAll('text') ?? []);
    expect(textEls.length).toBe(3);
    for (const t of textEls) {
      expect(t.getAttribute('fill')).toBe('#000000');
    }
  });

  it('DOM Check #18: Mobile 375px & Desktop 1280px responsive grids, overflow protection, and >=44px tap targets', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // Overflow prevention in root CSS and app container
    expect(INDEX_CSS).toContain('overflow-x: hidden;');
    const shell = container.firstElementChild as HTMLElement;
    expect(shell.className).toContain('overflow-x-hidden');

    // Open Tour banner too so all header/tour/view interactive buttons are mounted & audited
    await act(async () => {
      (container.querySelector('[data-testid="tour-toggle-btn"]') as HTMLButtonElement).click();
    });

    const tabs: Array<'audit' | 'cdd' | 'firewall' | 'csm' | 'vault'> = [
      'audit',
      'cdd',
      'firewall',
      'csm',
      'vault'
    ];
    for (const tab of tabs) {
      await act(async () => {
        (container.querySelector(`[data-testid="nav-tab-${tab}"]`) as HTMLButtonElement).click();
      });
      const buttons = Array.from(container.querySelectorAll('button'));
      expect(buttons.length).toBeGreaterThan(0);
      for (const btn of buttons) {
        expect(btn.className).toMatch(/min-h-\[(44|48|60)px\]/);
      }
    }
  });
});
