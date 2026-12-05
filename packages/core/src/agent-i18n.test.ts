import { describe, expect, it } from 'vitest';
import {
  I18N_DICTIONARY,
  runHaqGuardAudit,
  type BillAuditInput,
  type ExtractionMode,
  type FieldMetadata,
  type FieldProvenance,
  type NeuroSymbolicAuditResult,
  type TraceLayer,
  type TraceStep,
  type TranslationKey
} from './index.js';

const BASE_INPUT: BillAuditInput = {
  utility: 'LESCO',
  referenceNumber: '۱۲۳۴۵۶۷۸۹۰۱۲۳۴',
  billingMonth: '2026-06',
  billingDays: 34,
  phase: 1,
  sanctionedLoadKw: 1,
  billedUnits: 215,
  previousReading: 1000,
  billCurrentReading: 1215,
  wallMeterReading: 1215,
  hasSixMonthProtectedHistory: true,
  isFiler: true,
  isCantonment: false,
  fpaPkrPerUnit: 0,
  qtaPkrPerUnit: 0,
  billedPtvFeePaisa: 0,
  meterStatusCode: 'NORMAL',
  isVacantPremises: false,
  billedDetectionOrAveragePaisa: 0,
  isTenantWithoutLandlordCnic: false,
  hasPendingWrittenComplaint: false,
  isGenuineHomeEventSpike: false,
  extractionSource: 'manual'
};

describe('Neuro-Symbolic Agent Engine (agent.ts)', () => {
  it('emits all 6 deterministic, inspectable steps with layers, ruleRefs, durationMs, and JSON-serializable I/O', () => {
    const provenance: Partial<Record<keyof BillAuditInput, FieldMetadata<unknown>>> = {
      billedUnits: {
        value: 215,
        provenance: 'USER_EDITED',
        confidence: 0.94,
        originalAiValue: 210
      }
    };

    const audit = runHaqGuardAudit(BASE_INPUT, {
      humanApproved: true,
      extractionFallbackReason: 'Bearer secret_token_123 failed https://example.com?key=AIzaSyDummySecret123456',
      fieldProvenance: provenance
    });

    const ns: NeuroSymbolicAuditResult = audit.neuroSymbolic;
    expect(ns.extractionMode).toBe('ZERO_AI_OFFLINE' satisfies ExtractionMode);
    expect(ns.sroCode).toBe('S.R.O. 279(I)/2026');
    expect(ns.totalDurationMs).toBeGreaterThan(0);
    expect(ns.steps).toHaveLength(6);

    const expectedSteps: Array<{ step: TraceStep['step']; layer: TraceLayer }> = [
      { step: 'extract_bill_byok', layer: 'HYBRID' },
      { step: 'normalize_urdu_digits', layer: 'SYMBOLIC' },
      { step: 'verify_wall_meter', layer: 'SYMBOLIC' },
      { step: 'check_csm_prorata', layer: 'SYMBOLIC' },
      { step: 'verify_nepra_sro279', layer: 'SYMBOLIC' },
      { step: 'gate_human_approval', layer: 'SYMBOLIC' }
    ];

    ns.steps.forEach((step, idx) => {
      expect(step.step).toBe(expectedSteps[idx]!.step);
      expect(step.layer).toBe(expectedSteps[idx]!.layer);
      expect(step.durationMs).toBeGreaterThan(0);
      expect(step.ruleRefs.length).toBeGreaterThan(0);
      expect(() => JSON.stringify(step.input)).not.toThrow();
      expect(() => JSON.stringify(step.output)).not.toThrow();
    });

    // Sanitized fallback reason must strip secrets & URLs
    const extractStep = ns.steps[0]!;
    expect(extractStep.stepOutcome).toBe('fallback');
    expect(extractStep.fallbackReason).toBeDefined();
    expect(extractStep.fallbackReason).not.toContain('secret_token_123');
    expect(extractStep.fallbackReason).not.toContain('AIzaSyDummySecret123456');
    expect(extractStep.fallbackReason).not.toContain('https://example.com');

    // Urdu digits normalized in step 2
    expect(audit.input.referenceNumber).toBe('12345678901234');
    expect(ns.steps[1]!.output.is14DigitRef).toBe(true);

    // Diff & FieldProvenance
    expect(ns.diff.normalizedUnits30d).toBeLessThanOrEqual(200);
    expect(ns.diff.protectedStatusLostByDaysTrap).toBe(true);
    expect(ns.diff.isOvercharged).toBe(true);
    expect(ns.fieldProvenance.billedUnits?.provenance).toBe('USER_EDITED' satisfies FieldProvenance);
    expect(ns.humanApproved).toBe(true);
    expect(ns.checklistEn.length).toBe(3);
    expect(ns.checklistUr.length).toBe(3);
  });

  it('marks extract_bill_byok as NEURAL success when vision extraction succeeds without fallback', () => {
    const audit = runHaqGuardAudit({
      ...BASE_INPUT,
      extractionSource: 'worker_vision'
    });
    expect(audit.neuroSymbolic.extractionMode).toBe('WORKER_GEMINI');
    expect(audit.neuroSymbolic.steps[0]!.layer).toBe('NEURAL');
    expect(audit.neuroSymbolic.steps[0]!.stepOutcome).toBe('success');
    expect(audit.neuroSymbolic.steps[0]!.fallbackReason).toBeUndefined();
  });
});

describe('100% EN<->UR i18n Parity (i18n.ts)', () => {
  it('has identical keys in en and ur with non-empty natural Urdu translations', () => {
    const enKeys = Object.keys(I18N_DICTIONARY.en).sort() as TranslationKey[];
    const urKeys = Object.keys(I18N_DICTIONARY.ur).sort() as TranslationKey[];
    expect(urKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThanOrEqual(65);

    for (const key of enKeys) {
      expect(I18N_DICTIONARY.en[key].trim().length).toBeGreaterThan(0);
      expect(I18N_DICTIONARY.ur[key].trim().length).toBeGreaterThan(0);
    }

    // Spot-check newly added sections for Urdu script presence
    const urduSections: TranslationKey[] = [
      'heroTitle',
      'progressRailTitle',
      'voiceUnsupportedToast',
      'diffBarTitle',
      'applianceLabTitle',
      'solarComparatorTitle',
      'complianceDrawerTitle'
    ];
    for (const key of urduSections) {
      expect(I18N_DICTIONARY.ur[key]).toMatch(/[\u0600-\u06FF]/);
    }
  });
});
