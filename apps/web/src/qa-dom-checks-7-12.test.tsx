// @vitest-environment happy-dom
import { act, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NEPRA_DATA,
  SECOND_METER_REGULATION,
  evaluateEventBreakEvenAndSecondMeterRoi,
  formatPaisaAsPkr,
  runHaqGuardAudit,
  type BillAuditInput
} from '@haqguard/core';
import { BillAuditorView } from './components/BillAuditorView.js';
import { CddShieldView } from './components/CddShieldView.js';
import { EventFirewallView } from './components/EventFirewallView.js';
import { VaultAndPacketView } from './components/VaultAndPacketView.js';
import { BILL_PRESETS } from './lib/presets.js';

function setReactInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function GenuineLockAuditorHarness({ initialInput }: { initialInput: BillAuditInput }) {
  const [input, setInput] = useState<BillAuditInput>(initialInput);
  const [approved, setApproved] = useState(false);
  const audit = useMemo(
    () => runHaqGuardAudit(input, { humanApproved: approved }),
    [input, approved]
  );

  return (
    <BillAuditorView
      locale="en"
      input={input}
      audit={audit}
      onChangeInput={setInput}
      onNavigateTab={() => {}}
      onOpenApprovalGate={() => setApproved(true)}
    />
  );
}

describe('Live DOM Verification of Checks #7–#12 (@haqguard/web)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('DOM Check #7: 12-month U_base/k_heat calibration, Open-Meteo online sync, and silent offline fallback', async () => {
    act(() => {
      root.render(
        <CddShieldView
          key="dom-7"
          locale="en"
          utility="IESCO"
          referenceNumber="09112233445566"
          sanctionedLoadKw={2}
          isFiler={true}
        />
      );
    });

    const historyInput = container.querySelector('#cdd-history') as HTMLInputElement;
    act(() => {
      setReactInputValue(
        historyInput,
        '120, 125, 132, 155, 205, 258, 248, 236, 202, 162, 134, 122'
      );
    });

    const calReadout = container.querySelector('[data-testid="thermal-calibration-readout"]');
    expect(calReadout?.textContent).toContain('U_base = 120 kWh');
    expect(calReadout?.textContent).toContain('k_heat =');

    // Online Open-Meteo sync succeeds
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          temperature_2m_max: Array.from({ length: 16 }, () => 40),
          temperature_2m_min: Array.from({ length: 16 }, () => 28)
        }
      })
    }) as unknown as typeof fetch;

    const syncBtn = container.querySelector('[data-testid="sync-weather-btn"]') as HTMLButtonElement;
    await act(async () => {
      syncBtn.click();
    });

    expect(container.querySelector('[data-testid="weather-source-badge"]')?.textContent).toContain(
      'Live Open-Meteo Synced'
    );
    expect(container.textContent).toContain('6.1 kWh/day');
    expect(container.textContent).not.toContain('-0h/day');
    const headlineKwh = container.querySelector('[data-testid="cdd-projected-total"]')?.textContent?.trim();
    expect(headlineKwh).toBeTruthy();
    expect(container.textContent).toContain(`Weather CDD${headlineKwh}`);

    // Offline / fetch rejection switches seamlessly to fallback with zero console errors
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network unavailable')) as unknown as typeof fetch;

    await act(async () => {
      syncBtn.click();
    });

    expect(container.querySelector('[data-testid="weather-source-badge"]')?.textContent).toContain(
      'Offline Seasonal Model Active'
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('DOM Check #8: Mid-month R1 Day-14 weather-weighted fusion vs naive linear + fixed-height Chart container', () => {
    const heatwaveSeries = [
      ...Array.from({ length: 14 }, () => 28),
      ...Array.from({ length: 16 }, () => 38)
    ];

    act(() => {
      root.render(
        <CddShieldView
          key="dom-8"
          locale="en"
          utility="IESCO"
          referenceNumber="09112233445566"
          sanctionedLoadKw={2}
          isFiler={true}
          initialDailyTemps={heatwaveSeries}
        />
      );
    });

    act(() => {
      setReactInputValue(
        container.querySelector('#cdd-history') as HTMLInputElement,
        '120, 125, 132, 155, 205, 258, 248, 236, 202, 162, 134, 122'
      );
      setReactInputValue(container.querySelector('#cdd-r0') as HTMLInputElement, '5000');
      setReactInputValue(container.querySelector('#cdd-r1') as HTMLInputElement, '5098');
      setReactInputValue(container.querySelector('#cdd-days') as HTMLInputElement, '14');
    });

    const projectedText = container.querySelector('[data-testid="cdd-projected-total"]')?.textContent ?? '';
    const naiveText = container.querySelector('[data-testid="cdd-naive-linear"]')?.textContent ?? '';
    const deltaText = container.querySelector('[data-testid="cdd-linear-delta"]')?.textContent ?? '';

    const projectedNum = Number(projectedText.replace(/[^0-9.]/g, ''));
    const naiveNum = Number(naiveText.replace(/[^0-9.]/g, ''));

    expect(naiveNum).toBe(210);
    expect(projectedNum).toBeGreaterThan(naiveNum);
    expect(deltaText).toContain('vs. Linear');
    expect(deltaText).toContain(`+${(projectedNum - naiveNum).toFixed(1)} kWh`);

    const chartBox = container.querySelector('[data-testid="cdd-chart-container"]') as HTMLDivElement;
    expect(chartBox).not.toBeNull();
    expect(chartBox.className).toContain('relative');
    expect(chartBox.className).toContain('h-48');
    expect(chartBox.querySelector('canvas')).not.toBeNull();
  });

  it('DOM Check #9: 6-month Protected-loss cliff SVG chart updates M1-M6 and shows Rs 23,533 (2kW/180u) -> Rs 25,409 (2kW/200u)', () => {
    const mildTemps = Array.from({ length: 30 }, () => 26);

    act(() => {
      root.render(
        <CddShieldView
          key="dom-9"
          locale="en"
          utility="IESCO"
          referenceNumber="09112233445566"
          sanctionedLoadKw={2}
          isFiler={true}
          initialDailyTemps={mildTemps}
        />
      );
    });

    const loadSelect = container.querySelector('#cliff-load-select') as HTMLSelectElement;
    const recoverySlider = container.querySelector('#cliff-recovery-slider') as HTMLInputElement;
    const svg = container.querySelector('[data-testid="cliff-svg"]') as SVGSVGElement;

    // Set mild mid-month reading (90u by day 15 -> projected <= 200u) so Month 1 evaluates exact 201u cliff crossing
    act(() => {
      setReactInputValue(
        container.querySelector('#cdd-history') as HTMLInputElement,
        '120, 125, 132, 155, 180, 200, 195, 190, 175, 155, 134, 122'
      );
      setReactInputValue(container.querySelector('#cdd-r0') as HTMLInputElement, '5000');
      setReactInputValue(container.querySelector('#cdd-r1') as HTMLInputElement, '5090');
      setReactInputValue(container.querySelector('#cdd-days') as HTMLInputElement, '15');
      setReactInputValue(loadSelect, '2');
      setReactInputValue(recoverySlider, '180');
    });

    for (const label of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']) {
      expect(svg.textContent).toContain(label);
    }
    expect(container.querySelector('[data-testid="cliff-base-gst-penalty"]')?.textContent).toBe(
      'Rs 23,532.86'
    );
    const total180 = container.querySelector('[data-testid="cliff-total-penalty"]')?.textContent ?? '';
    expect(total180).toContain('Rs ');

    act(() => {
      setReactInputValue(recoverySlider, '200');
    });
    expect(container.querySelector('[data-testid="cliff-base-gst-penalty"]')?.textContent).toBe(
      'Rs 25,409.06'
    );

    // Changing sanctioned load 1 kW -> 4 kW updates full penalty upward
    act(() => {
      setReactInputValue(loadSelect, '1');
    });
    const penalty1kw = Number(
      (container.querySelector('[data-testid="cliff-base-gst-penalty"]')?.textContent ?? '').replace(
        /[^0-9.]/g,
        ''
      )
    );
    act(() => {
      setReactInputValue(loadSelect, '4');
    });
    const penalty4kw = Number(
      (container.querySelector('[data-testid="cliff-base-gst-penalty"]')?.textContent ?? '').replace(
        /[^0-9.]/g,
        ''
      )
    );
    expect(penalty4kw).toBeGreaterThan(penalty1kw);
  });

  it('DOM Check #10: All 6 Pakistani appliance sliders live-cut projected units to SAFE and export valid RFC-5545 .ics', () => {
    const summerTemps = Array.from({ length: 30 }, () => 35);
    const icsSpy = vi.fn<(content: string) => void>();

    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        configurable: true,
        value: vi.fn(() => 'blob:haqguard-test')
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:haqguard-test');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        configurable: true,
        value: vi.fn()
      });
    }

    act(() => {
      root.render(
        <CddShieldView
          key="dom-10"
          locale="en"
          utility="IESCO"
          referenceNumber="09112233445566"
          sanctionedLoadKw={2}
          isFiler={true}
          initialDailyTemps={summerTemps}
          onIcsGenerated={icsSpy}
        />
      );
    });

    // Zero all 6 sliders -> projected > 200u -> DANGER pill
    act(() => {
      for (const app of NEPRA_DATA.cddDefaults.appliances) {
        const slider = container.querySelector(
          `[data-testid="appliance-slider-${app.id}"]`
        ) as HTMLInputElement;
        expect(slider).not.toBeNull();
        setReactInputValue(slider, '0');
      }
    });

    expect(container.querySelector('[data-testid="appliance-status-pill"]')?.textContent).toBe('DANGER');

    // Apply strong cuts across all 6 appliances to drop well below 198u -> SAFE pill
    const cutTargets: Record<string, string> = {
      inverter_ac_1_5t: '3',
      electric_iron: '1',
      water_motor_1hp: '1',
      air_cooler: '6',
      ceiling_fan: '6',
      led_bulb: '8'
    };

    act(() => {
      for (const [id, hours] of Object.entries(cutTargets)) {
        const slider = container.querySelector(
          `[data-testid="appliance-slider-${id}"]`
        ) as HTMLInputElement;
        setReactInputValue(slider, hours);
      }
    });

    expect(container.querySelector('[data-testid="appliance-status-pill"]')?.textContent).toBe('SAFE');
    const summaryText =
      container.querySelector('[data-testid="appliance-projected-after"]')?.textContent ?? '';
    const matchAfter = summaryText.match(/->\s*(\d+)\s*kWh/);
    expect(matchAfter).not.toBeNull();
    expect(Number(matchAfter?.[1])).toBeLessThanOrEqual(198);

    // Click .ICS Reminder button
    const icsBtn = container.querySelector('[data-testid="download-ics-btn"]') as HTMLButtonElement;
    act(() => {
      icsBtn.click();
    });

    expect(icsSpy).toHaveBeenCalledTimes(1);
    const icsContent = icsSpy.mock.calls[0]?.[0] ?? '';
    expect(icsContent).toContain('BEGIN:VCALENDAR');
    expect(icsContent).toContain('VERSION:2.0');
    expect(icsContent).toContain('Power Smart App');
    expect(icsContent).toContain('END:VCALENDAR');
  });

  it('DOM Check #11: Genuine home event locks complaint approval buttons in Auditor & Vault and shows Event Break-Even net savings', () => {
    const presetInput: BillAuditInput = {
      ...BILL_PRESETS[1]!.input,
      sanctionedLoadKw: 2
    };
    const presetAudit = runHaqGuardAudit(presetInput, { humanApproved: false });

    // 1) BillAuditorView: approval button strictly disabled
    act(() => {
      root.render(<GenuineLockAuditorHarness key="dom-11-auditor" initialInput={presetInput} />);
    });

    const auditorApproveBtn = container.querySelector(
      '[data-testid="complaint-approval-btn"]'
    ) as HTMLButtonElement;
    expect(auditorApproveBtn).not.toBeNull();
    expect(auditorApproveBtn.disabled).toBe(true);
    expect(container.textContent).toContain('Genuine');
    expect(container.textContent).toContain('Installments');

    // 2) VaultAndPacketView: approval button strictly disabled
    act(() => {
      root.render(
        <VaultAndPacketView
          key="dom-11-vault"
          locale="en"
          input={presetInput}
          audit={presetAudit}
          stampedPhoto={null}
          vaultCases={[]}
          onStampedPhotoChange={() => {}}
          onOpenApprovalGate={() => {}}
          onUpdateCaseStatus={async () => {}}
          onLoadCase={() => {}}
          onExportBackup={async () => '[]'}
          onImportBackup={async () => 0}
          onClearAndExit={async () => {}}
        />
      );
    });

    const vaultApproveBtn = container.querySelector(
      '[data-testid="vault-approve-btn"]'
    ) as HTMLButtonElement;
    expect(vaultApproveBtn).not.toBeNull();
    expect(vaultApproveBtn.disabled).toBe(true);

    // 3) EventFirewallView: Rs 4,000 backup vs 6m penalty net savings
    act(() => {
      root.render(<EventFirewallView key="dom-11-fw" locale="en" input={presetInput} audit={presetAudit} />);
    });

    act(() => {
      setReactInputValue(container.querySelector('#fw-typical') as HTMLInputElement, '180');
      setReactInputValue(container.querySelector('#fw-spike') as HTMLInputElement, '245');
      setReactInputValue(container.querySelector('#fw-backup') as HTMLInputElement, '4000');
    });

    const cliffLossText = container.querySelector('[data-testid="fw-cliff-loss"]')?.textContent ?? '';
    const netSavingsText = container.querySelector('[data-testid="fw-net-savings"]')?.textContent ?? '';

    const toPaisa = (pkrText: string) => Math.round(Number(pkrText.replace(/[^0-9.]/g, '')) * 100);
    const cliffPaisa = toPaisa(cliffLossText);
    const netPaisa = toPaisa(netSavingsText);
    expect(cliffPaisa).toBeGreaterThan(2_350_000);
    expect(cliffPaisa - netPaisa).toBe(400_000);
  });

  it('DOM Check #12: 2nd Legal Meter ROI splits 260u -> 130u + 130u with exact savings, payback & June 2025 citation', () => {
    const presetInput = BILL_PRESETS[1]!.input;
    const presetAudit = runHaqGuardAudit(presetInput, { humanApproved: false });

    act(() => {
      root.render(<EventFirewallView key="dom-12" locale="en" input={presetInput} audit={presetAudit} />);
    });

    act(() => {
      setReactInputValue(container.querySelector('#roi-combined') as HTMLInputElement, '260');
      setReactInputValue(container.querySelector('#roi-conn') as HTMLInputElement, '32000');
    });

    expect(container.textContent).toContain('Two Legal Meters (130u + 130u)');
    expect(container.textContent).toContain('Power Division Clarification (June 2025) & CSM 2.8.2');

    const singleText = container.querySelector('[data-testid="roi-single-meter"]')?.textContent ?? '';
    const twoText = container.querySelector('[data-testid="roi-two-meters"]')?.textContent ?? '';
    const monthlyText =
      container.querySelector('[data-testid="roi-monthly-savings"]')?.textContent ?? '';
    const annualText = container.querySelector('[data-testid="roi-annual-savings"]')?.textContent ?? '';
    const paybackText = container.querySelector('[data-testid="roi-payback"]')?.textContent ?? '';

    const toPaisa = (pkrText: string) => Math.round(Number(pkrText.replace(/[^0-9.]/g, '')) * 100);
    const singlePaisa = toPaisa(singleText);
    const twoPaisa = toPaisa(twoText);
    const monthlyPaisa = toPaisa(monthlyText);
    const annualPaisa = toPaisa(annualText);

    expect(singlePaisa).toBeGreaterThan(twoPaisa);
    expect(monthlyPaisa).toBe(singlePaisa - twoPaisa);
    expect(annualPaisa).toBe(monthlyPaisa * 12);
    expect(formatPaisaAsPkr(monthlyPaisa, true)).toBe(monthlyText);
    const expectedPaybackMonths = Math.ceil(3_200_000 / monthlyPaisa);
    expect(paybackText).toMatch(/^\d+\s*months$/);
    expect(Number(paybackText.replace(/[^0-9.]/g, ''))).toBe(expectedPaybackMonths);
  });

  it('R2 & R4.4 DOM: verifies CddShieldView 0 sliders / 0h/day (0 kWh) / cache: no-store sync AND EventFirewallView 7-Bill Impact, 7.3x (632% Net ROI), 5 CSM 2.8.2(a) rules & roi-cost-breakdown', async () => {
    // Part A: CddShieldView initial slider 0 state, 0h/day (0 kWh), 6.1 kWh/day, canonical projectedTotalUnits, and forceRefresh no-store sync
    const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          daily: {
            temperature_2m_mean: Array.from({ length: 16 }, () => 35),
            temperature_2m_max: Array.from({ length: 16 }, () => 40),
            temperature_2m_min: Array.from({ length: 16 }, () => 30)
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    act(() => {
      root.render(
        <CddShieldView
          key="r2-cdd-dom"
          locale="en"
          utility="LESCO"
          referenceNumber="14112233445566"
          sanctionedLoadKw={2}
          isFiler={true}
        />
      );
    });

    // All 6 appliance sliders mount at '0' and render '0h/day (0 kWh)' (never -0h/day or -0 kWh in slider rows)
    for (const app of NEPRA_DATA.cddDefaults.appliances) {
      const slider = container.querySelector(
        `[data-testid="appliance-slider-${app.id}"]`
      ) as HTMLInputElement;
      expect(slider.value).toBe('0');
      const cardText = slider.closest('.hg-surface-alt')?.textContent ?? '';
      expect(cardText).toContain('0h/day (0 kWh)');
      expect(cardText).not.toContain('-0h/day');
      expect(cardText).not.toContain('-0 kWh');
    }
    expect(container.textContent).toContain('6.1 kWh/day');

    // Canonical 1-decimal projectedTotalUnits matches between headline card and Weather CDD bar
    const headlineTotal =
      container.querySelector('[data-testid="cdd-projected-total"]')?.textContent?.trim() ?? '';
    expect(headlineTotal).toMatch(/^\d+(\.\d)? kWh$/);
    expect(container.textContent).toContain(`Weather CDD${headlineTotal}`);

    const syncBtn = container.querySelector('[data-testid="sync-weather-btn"]') as HTMLButtonElement;
    await act(async () => {
      syncBtn.click();
    });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.url).toContain('forecast_days=16');
    expect(fetchCalls[0]?.init?.cache).toBe('no-store');
    expect(container.querySelector('[data-testid="weather-source-badge"]')?.textContent).toContain(
      'Live Open-Meteo Synced'
    );

    // Click again -> forceRefresh: true always calls live Open-Meteo instead of returning stale cache
    await act(async () => {
      syncBtn.click();
    });
    expect(fetchCalls).toHaveLength(2);

    // Part B: EventFirewallView labels, 7.3x (632% Net ROI), 5 CSM 2.8.2(a) rules, and Demand Notice vs Optional Urgent Surcharge
    const presetInput: BillAuditInput = {
      ...BILL_PRESETS[1]!.input,
      utility: 'LESCO',
      sanctionedLoadKw: 1,
      isFiler: true
    };
    const presetAudit = runHaqGuardAudit(presetInput, { humanApproved: false });

    act(() => {
      root.render(
        <EventFirewallView key="r4-fw-dom" locale="en" input={presetInput} audit={presetAudit} />
      );
    });

    // Default EventFirewallView inputs (185 typical, +45 spike -> 230u, Rs 4,000 backup, 1 kW)
    const expectedRoi = evaluateEventBreakEvenAndSecondMeterRoi({
      utility: 'LESCO',
      sanctionedLoadKw: 1,
      isFiler: true,
      typicalMonthlyUnits: 185,
      eventSpikeUnits: 45,
      backupCostPaisa: 400_000,
      combinedMonthlyUnits: 320,
      secondMeterConnectionCostPaisa: 3_200_000
    });
    const expectedRatioStr = (
      expectedRoi.sixMonthCliffPenaltyPaisa / expectedRoi.backupEventCostPaisa
    ).toFixed(1);
    const expectedNetRoiPct = Math.round(
      (expectedRoi.netBreakEvenSavingsPaisa / expectedRoi.backupEventCostPaisa) * 100
    );
    expect(container.textContent).toContain('7-Bill Impact (Breach + 6-Month Lock-In)');
    const ratioBadgeText =
      container.querySelector('[data-testid="fw-roi-ratio-badge"]')?.textContent ?? '';
    expect(ratioBadgeText).toBe(
      `${expectedRatioStr}x Savings-to-Cost Ratio (${expectedNetRoiPct}% Net ROI)`
    );

    // Switch to 2nd Legal Meter panel and verify Demand Notice vs Optional Urgent Surcharge + 5 CSM 2.8.2(a) criteria
    act(() => {
      (
        container.querySelector('[data-testid="firewall-subtab-second-meter"]') as HTMLButtonElement
      ).click();
    });

    expect(container.textContent).toContain('Standard Demand Notice (PKR)');
    expect(container.textContent).toContain('Optional Urgent Surcharge');
    const urgentSelect = container.querySelector('#roi-urgent-tier') as HTMLSelectElement;
    const optionTexts = Array.from(urgentSelect.options).map((o) => o.textContent ?? '');
    expect(
      optionTexts.some((txt) =>
        txt.includes(
          `+${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase, false)} Urgent Surcharge`
        )
      )
    ).toBe(true);
    expect(
      optionTexts.some((txt) =>
        txt.includes(
          `+${formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.threePhase, false)} Urgent Surcharge`
        )
      )
    ).toBe(true);

    const breakdown = container.querySelector('[data-testid="roi-cost-breakdown"]');
    expect(breakdown).not.toBeNull();
    expect(breakdown?.textContent).toContain('Standard Demand Notice');
    expect(breakdown?.textContent).toContain('Optional Urgent Surcharge');
    expect(breakdown?.textContent).toContain('Total Upfront Cost');
    expect(breakdown?.textContent).toContain('Rs 32,000');

    act(() => {
      setReactInputValue(urgentSelect, 'single_phase_15k');
    });
    expect(breakdown?.textContent).toContain(
      formatPaisaAsPkr(SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase, false)
    );
    expect(breakdown?.textContent).toContain(
      formatPaisaAsPkr(3_200_000 + SECOND_METER_REGULATION.urgentFeesPaisa.singlePhase, false)
    );

    // Expand CSM 2.8.2(a) 5-point eligibility checklist and verify all 5 rules including Rs 50 affidavit
    act(() => {
      (container.querySelector('[data-testid="csm-282-checklist-toggle"]') as HTMLButtonElement).click();
    });
    const checklistBody = container.querySelector('#csm-282-checklist-body');
    expect(checklistBody?.querySelectorAll('input[type="checkbox"]')).toHaveLength(5);
    expect(checklistBody?.textContent).toContain(
      `${formatPaisaAsPkr(SECOND_METER_REGULATION.affidavitStampDutyPaisa, false)} Non-Judicial Stamp Paper Affidavit`
    );
    for (const rule of SECOND_METER_REGULATION.statutoryEligibilityRules) {
      expect(checklistBody?.textContent).toContain(rule.clause);
    }
  });
});
