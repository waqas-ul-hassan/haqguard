// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.js';
import { HeroBanner } from './components/HeroBanner.js';

describe('Wave 2 Shell Streamlining & Hero CTAs (@haqguard/web)', () => {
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

  it('keeps header uncluttered with grouped Tools menu mounted via CSS hidden and Escape/outside dismissal', async () => {
    await act(async () => {
      root.render(<App />);
    });

    const menuBtn = container.querySelector('[data-testid="header-tools-menu-btn"]') as HTMLButtonElement;
    const panel = container.querySelector('[data-testid="header-tools-panel"]') as HTMLDivElement;
    const sunlightBtn = container.querySelector('[data-testid="sunlight-toggle"]') as HTMLButtonElement;
    const devicesBtn = container.querySelector('[data-testid="devices-preview-btn"]') as HTMLButtonElement;
    const tourBtn = container.querySelector('[data-testid="tour-toggle-btn"]') as HTMLButtonElement;

    expect(menuBtn).not.toBeNull();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(panel.className).toContain('hidden');
    expect(sunlightBtn).not.toBeNull();
    expect(devicesBtn).not.toBeNull();
    expect(tourBtn).not.toBeNull();

    // Open menu via click
    await act(async () => {
      menuBtn.click();
    });
    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
    expect(panel.className).not.toContain('hidden');

    // Escape closes menu and restores focus
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(panel.className).toContain('hidden');
    expect(document.activeElement).toBe(menuBtn);

    // Direct click on mounted sunlight-toggle works even when menu is closed
    await act(async () => {
      sunlightBtn.click();
    });
    expect(document.documentElement.getAttribute('data-contrast')).toBe('sunlight');

    // Guided progress rail is capped at z-20 and tour step transition resets approval dialog
    const rail = container.querySelector('[data-testid="guided-progress-rail"]');
    expect(rail?.className).toContain('z-20');

    const origShowModal = HTMLDialogElement.prototype.showModal;
    const origClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    try {
      await act(async () => {
        (container.querySelector('[data-testid="complaint-approval-btn"]') as HTMLButtonElement).click();
      });
      expect(document.querySelector('[data-testid="human-gate-dialog"]')).toBeNull();

      await act(async () => {
        tourBtn.click();
      });
      expect(document.querySelector('[data-testid="human-gate-dialog"]')).toBeNull();
    } finally {
      HTMLDialogElement.prototype.showModal = origShowModal;
      HTMLDialogElement.prototype.close = origClose;
    }
  });

  it('wires HeroBanner CTAs to focus Bill Audit (#units-input) and navigate to CDD Predictor (#cdd-city) in EN & UR', async () => {
    vi.useFakeTimers();
    try {
      await act(async () => {
        root.render(<App />);
      });

      const hero = container.querySelector('[data-testid="hero-banner"]') as HTMLElement;
      expect(hero.className).toContain('py-6');
      expect(hero.className).toContain('sm:py-8');

      const checkBtn = container.querySelector('[data-testid="hero-check-bill-btn"]') as HTMLButtonElement;
      const protectBtn = container.querySelector('[data-testid="hero-protect-200-btn"]') as HTMLButtonElement;
      expect(checkBtn.textContent).toContain('Check My Bill Now');
      expect(protectBtn.textContent).toContain('Protect 200-Unit Limit');

      const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
      unitsInput.scrollIntoView = vi.fn();

      await act(async () => {
        checkBtn.click();
        vi.advanceTimersByTime(80);
      });
      expect(document.activeElement).toBe(unitsInput);

      // Switch to Urdu and verify bilingual hero CTA copy
      await act(async () => {
        (container.querySelector('[data-testid="language-toggle"]') as HTMLButtonElement).click();
      });
      expect(checkBtn.textContent).toContain('ابھی میرا بل چیک کریں');
      expect(protectBtn.textContent).toContain('200 یونٹ حد بچائیں');

      // Click Protect 200-Unit Limit -> navigates to CDD Predictor tab
      await act(async () => {
        protectBtn.click();
      });
      expect(container.querySelector('#cdd-city')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves backward-compatible HeroBanner onLoadSample prop fallback when onProtect200 is omitted', async () => {
    const onStartAudit = vi.fn();
    const onLoadSample = vi.fn();

    await act(async () => {
      root.render(
        <HeroBanner
          locale="en"
          onStartAudit={onStartAudit}
          onLoadSample={onLoadSample}
        />
      );
    });

    await act(async () => {
      (container.querySelector('[data-testid="hero-check-bill-btn"]') as HTMLButtonElement).click();
      (container.querySelector('[data-testid="hero-protect-200-btn"]') as HTMLButtonElement).click();
    });

    expect(onStartAudit).toHaveBeenCalledTimes(1);
    expect(onLoadSample).toHaveBeenCalledTimes(1);
  });
});
