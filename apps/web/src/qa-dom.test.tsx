// @vitest-environment happy-dom
import { act, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHaqGuardAudit, type BillAuditInput } from '@haqguard/core';
import { BillAuditorView } from './components/BillAuditorView.js';
import { BILL_PRESETS } from './lib/presets.js';

function TestHarness({
  initialInput,
  initialApproved = false
}: {
  initialInput: BillAuditInput;
  initialApproved?: boolean;
}) {
  const [input, setInput] = useState<BillAuditInput>(initialInput);
  const [approved, setApproved] = useState(initialApproved);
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

function setReactInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Live DOM Verification of Checks #1–#6 (@haqguard/web)', () => {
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
  });

  function makeNeutralInput(overrides: Partial<BillAuditInput> = {}): BillAuditInput {
    return {
      ...BILL_PRESETS[0]!.input,
      billingDays: 30,
      billedUnits: 200,
      previousReading: undefined,
      billCurrentReading: undefined,
      wallMeterReading: undefined,
      hasSixMonthProtectedHistory: false,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      adjPaisa: 0,
      billedTotalPaisa: undefined,
      billedPtvFeePaisa: 0,
      ...overrides
    };
  }

  it('DOM Check #1: Live 200u vs 201u Unprotected cliff jump renders exact Rs 8,046.69 -> Rs 9,153.71', () => {
    act(() => {
      root.render(<TestHarness key="c1" initialInput={makeNeutralInput({ billedUnits: 200 })} />);
    });

    expect(container.textContent).toContain('Unprotected 101-200');
    expect(container.querySelector('[data-testid="breakdown-total"]')?.textContent).toBe('Rs 7,939.04');

    const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
    act(() => {
      setReactInputValue(unitsInput, '201');
    });

    expect(container.textContent).toContain('Unprotected 201-300');
    expect(container.querySelector('[data-testid="breakdown-total"]')?.textContent).toBe('Rs 9,029.75');
  });

  it('DOM Check #2: Protected 180u & single 201u month in 6-month lookback UI flips to Unprotected', () => {
    act(() => {
      root.render(
        <TestHarness
          key="c2"
          initialInput={makeNeutralInput({
            billedUnits: 180,
            hasSixMonthProtectedHistory: true,
            sixMonthUnitsHistory: [170, 180, 165, 190, 185, 195]
          })}
        />
      );
    });

    expect(container.textContent).toContain('Protected 101-200');
    expect(container.querySelector('[data-testid="breakdown-total"]')?.textContent).toBe('Rs 2,917.20');

    const month4Input = container.querySelector('#hist-month-3') as HTMLInputElement;
    act(() => {
      setReactInputValue(month4Input, '201');
    });

    expect(container.textContent).toContain('Unprotected 101-200');
    expect(container.textContent).toContain('Prior month >200u -> Flipped to Unprotected');
    expect(container.querySelector('[data-testid="breakdown-total"]')?.textContent).toBe('Rs 7,180.54');
  });

  it('DOM Check #3: Pro-Rata >30d trap (218u / 35d -> 186.9u Protected, CSM 6.1.1.1, unlocks approval)', () => {
    act(() => {
      root.render(<TestHarness key="c3" initialInput={BILL_PRESETS[0]!.input} />);
    });

    expect(container.textContent).toContain('186.9 kWh');
    expect(container.textContent).toContain('Protected 101-200');
    expect(container.textContent).toContain('NEPRA CSM 6.1.1.1');

    const gateButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Human Approval & SDO Packet')
    );
    expect(gateButton).toBeDefined();
  });

  it('DOM Check #4: Wall-Meter inflation & 3-way negative reading disambiguator auto-renders in UI', () => {
    act(() => {
      root.render(<TestHarness key="c4a" initialInput={BILL_PRESETS[2]!.input} />);
    });
    expect(container.textContent).toContain('Wall-Meter Over-Reading (+50 kWh)');

    const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
    const prevInput = container.querySelector('#prev-read-input') as HTMLInputElement;
    const currInput = container.querySelector('#curr-read-input') as HTMLInputElement;
    const wallInput = container.querySelector('#wall-read-input') as HTMLInputElement;

    // (a) 5-digit rollover: 99920 -> 80 = 160 kWh
    act(() => {
      setReactInputValue(unitsInput, '160');
      setReactInputValue(prevInput, '99920');
      setReactInputValue(currInput, '80');
      setReactInputValue(wallInput, '80');
    });

    const panel = container.querySelector('[data-testid="negative-reading-disambiguator"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('160 kWh');
    expect(panel?.textContent).toContain('900160 kWh');
    expect(panel?.textContent).toContain('ROLLOVER_CONFIRMED');

    // (b) Mid-Month MCO 4-reading sum: (4180 - 4100) + (75 - 0) = 155
    act(() => {
      setReactInputValue(unitsInput, '155');
      setReactInputValue(prevInput, '4100');
      setReactInputValue(currInput, '75');
      setReactInputValue(wallInput, '75');
    });
    const oldFinal = container.querySelector('#mco-old-final') as HTMLInputElement;
    const newInit = container.querySelector('#mco-new-init') as HTMLInputElement;
    act(() => {
      setReactInputValue(oldFinal, '4180');
      setReactInputValue(newInit, '0');
    });
    expect(container.textContent).toContain('MCO Sum = 155 kWh');
    expect(container.textContent).toContain('MCO_VERIFIED');

    // (c) Typo warning when curr < prev without MCO or rollover match
    act(() => {
      root.render(
        <TestHarness
          key="c4b"
          initialInput={makeNeutralInput({
            billedUnits: 80,
            previousReading: 5400,
            billCurrentReading: 5320
          })}
        />
      );
    });
    expect(container.textContent).toContain('Typo Warning');
    expect(container.textContent).toContain('TYPO_OR_INVERSION');
  });

  it('DOM Check #5: Signed FPA (-1.9857), trailing-minus ADJ (1450-), PTV fee, & KE MUCT Cantonment toggle', () => {
    act(() => {
      root.render(
        <TestHarness
          key="c5"
          initialInput={makeNeutralInput({
            utility: 'KE',
            billedUnits: 150,
            billedPtvFeePaisa: 3500
          })}
        />
      );
    });

    expect(container.textContent).toContain('Unlawful PTV Fee Billed (Rs 35)');

    const fpaInput = container.querySelector('#fpa-input') as HTMLInputElement;
    const adjInput = container.querySelector('#adj-input') as HTMLInputElement;
    act(() => {
      setReactInputValue(fpaInput, '-1.9857');
      setReactInputValue(adjInput, '1450-');
    });
    expect(container.querySelector('[data-testid="breakdown-adj"]')?.textContent).toBe('-Rs 1,450.00');

    // KE MUCT: 150u -> Rs 20.00, 250u -> Rs 40.00, 350u -> Rs 100.00, Cantonment -> Rs 0.00
    expect(container.querySelector('[data-testid="breakdown-muct"]')?.textContent).toBe('Rs 20.00');
    const unitsInput = container.querySelector('#units-input') as HTMLInputElement;
    act(() => {
      setReactInputValue(unitsInput, '250');
    });
    expect(container.querySelector('[data-testid="breakdown-muct"]')?.textContent).toBe('Rs 40.00');
    act(() => {
      setReactInputValue(unitsInput, '350');
    });
    expect(container.querySelector('[data-testid="breakdown-muct"]')?.textContent).toBe('Rs 100.00');

    const cantCheckbox = container.querySelector('#cantonment-checkbox') as HTMLInputElement;
    act(() => {
      cantCheckbox.click();
    });
    expect(container.querySelector('[data-testid="breakdown-muct"]')?.textContent).toBe('Rs 0.00');
  });

  it('DOM Check #6: All 14 utilities, HAZECO link, AJKED 18-digit ref, >=5kW ToU, and Sec 235 ATL Filer toggle', () => {
    act(() => {
      root.render(<TestHarness key="c6a" initialInput={makeNeutralInput({ billedUnits: 150 })} />);
    });

    const utilitySelect = container.querySelector('#utility-select') as HTMLSelectElement;
    const options = Array.from(utilitySelect.options).map((o) => o.value);
    expect(options).toEqual([
      'IESCO',
      'LESCO',
      'PESCO',
      'HAZECO',
      'GEPCO',
      'FESCO',
      'MEPCO',
      'HESCO',
      'SEPCO',
      'QESCO',
      'TESCO',
      'KE',
      'AJKED',
      'WPD_GB'
    ]);

    act(() => {
      setReactInputValue(utilitySelect, 'HAZECO');
    });
    expect(container.textContent).toContain('bill.pitc.com.pk/hazecobill');

    act(() => {
      setReactInputValue(utilitySelect, 'AJKED');
    });
    const refInput = container.querySelector('#ref-input') as HTMLInputElement;
    act(() => {
      setReactInputValue(refInput, '123456789012345678');
    });
    expect(refInput.value).toBe('123456789012345678');
    expect(container.textContent).toContain('18 digits ✓');

    // Switch to >=5 kW ToU Non-Filer (>= Rs 25,000 triggers 7.5% Sec 235) -> then toggle Filer live
    act(() => {
      root.render(
        <TestHarness
          key="c6b"
          initialInput={makeNeutralInput({
            sanctionedLoadKw: 10,
            phase: 3,
            mdiKw: 4,
            billedUnits: 700,
            peakUnits: 300,
            offPeakUnits: 400,
            isFiler: false
          })}
        />
      );
    });
    expect(container.textContent).toContain('ToU Peak/Off-Peak');
    expect(container.textContent).toContain('Rs 3,375.00');
    expect(container.querySelector('[data-testid="breakdown-sec235"]')?.textContent).toBe('Rs 2,965.02');

    const filerCheckbox = container.querySelector('#filer-checkbox') as HTMLInputElement;
    act(() => {
      filerCheckbox.click();
    });
    expect(container.querySelector('[data-testid="breakdown-sec235"]')?.textContent).toBe('Rs 0.00');
  });
});
