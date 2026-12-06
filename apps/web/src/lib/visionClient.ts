import {
  VisionExtractedBillSchema,
  toAsciiDigits,
  type VisionExtractedBill
} from '@haqguard/core';

export const GEMINI_VISION_MODEL = 'gemini-3.1-flash-lite' as const;
export const MAX_UPLOAD_BYTES = 340_000;
export const WORKER_PROXY_TIMEOUT_MS = 12_000;
export const DEFAULT_VISION_TIMEOUT_MS = 15_000;

export type VisionMode = 'WORKER_PROXY' | 'BYOK_SESSION' | 'ZERO_AI_OFFLINE';
export type VisionFieldSource = 'AI_RAW' | 'USER_EDITED';

export interface VisionTrackedField<T = unknown> {
  value: T;
  source: VisionFieldSource;
  aiRawValue?: T;
  confidence: number;
  editedAtIso?: string;
}

export type VisionFieldAuditMap = Partial<Record<keyof VisionExtractedBill, VisionTrackedField>>;

export interface VisionExtractOutcome {
  ok: boolean;
  source: 'worker_vision' | 'byok_vision' | 'manual_fallback';
  mode?: VisionMode;
  model?: typeof GEMINI_VISION_MODEL;
  confidence?: number;
  extracted?: VisionExtractedBill;
  fieldAudit?: VisionFieldAuditMap;
  messageEn: string;
  messageUr: string;
}

export type OfflineDemoPresetId = 'iesco_overbill' | 'lesco_fair_match' | 'ke_anomaly';

export interface OfflineDemoPreset {
  id: OfflineDemoPresetId;
  labelEn: string;
  labelUr: string;
  descriptionEn: string;
  descriptionUr: string;
  extracted: VisionExtractedBill;
}

// Session-only in-memory BYOK key storage (never persisted to localStorage/sessionStorage, never logged).
let sessionByokApiKey: string | null = null;

export function setSessionByokKey(key: string | null): void {
  const trimmed = key?.trim() ?? '';
  sessionByokApiKey = trimmed.length > 0 ? trimmed : null;
}

export function getSessionByokKey(): string | null {
  return sessionByokApiKey;
}

export function clearSessionByokKey(): void {
  sessionByokApiKey = null;
}

export function buildVisionFieldAudit(extracted: VisionExtractedBill): VisionFieldAuditMap {
  const audit: VisionFieldAuditMap = {};
  const confidence = typeof extracted.confidence === 'number' ? extracted.confidence : 0.9;
  const keys = Object.keys(extracted) as Array<keyof VisionExtractedBill>;
  for (const key of keys) {
    if (key === 'confidence') continue;
    const val = extracted[key];
    if (val !== undefined) {
      audit[key] = {
        value: val,
        source: 'AI_RAW',
        aiRawValue: val,
        confidence
      };
    }
  }
  return audit;
}

export function applyUserFieldEdit<K extends keyof VisionExtractedBill>(
  audit: VisionFieldAuditMap,
  field: K,
  nextValue: VisionExtractedBill[K],
  nowIso = new Date().toISOString()
): VisionFieldAuditMap {
  const existing = audit[field];
  const aiRawValue = existing ? (existing.aiRawValue ?? existing.value) : undefined;
  return {
    ...audit,
    [field]: {
      value: nextValue,
      source: 'USER_EDITED',
      ...(aiRawValue !== undefined ? { aiRawValue } : {}),
      confidence: 1,
      editedAtIso: nowIso
    }
  };
}

export const OFFLINE_DEMO_PRESETS: readonly OfflineDemoPreset[] = Object.freeze([
  {
    id: 'iesco_overbill',
    labelEn: 'IESCO Overbill (Pro-Rata / Slab Trap)',
    labelUr: 'آئیسکو زائد بل (32 دن / سلیب ٹریپ)',
    descriptionEn: '32-day billing cycle pushing 204 units over the 200-unit Protected cliff.',
    descriptionUr: '32 دن کا بلنگ سائیکل جس نے 204 یونٹس کو 200 یونٹ محفوظ حد سے اوپر کر دیا۔',
    extracted: VisionExtractedBillSchema.parse({
      utility: 'IESCO',
      referenceNumber: '14141100987654',
      billingDays: 32,
      sanctionedLoadKw: 2,
      phase: 1,
      billedUnits: 204,
      previousReading: 5100,
      billCurrentReading: 5304,
      fpaPkrPerUnit: -1.9857,
      qtaPkrPerUnit: 0.45,
      billedTotalPaisa: 1_045_000,
      billedPtvFeePaisa: 7000,
      meterStatusCode: 'NORMAL',
      confidence: 0.94
    })
  },
  {
    id: 'lesco_fair_match',
    labelEn: 'LESCO Fair Match (NEPRA SRO 279 Valid)',
    labelUr: 'لیسکو درست بل (نیپرا SRO 279 کے مطابق)',
    descriptionEn: '30-day cycle, 165 units, readings and tariff match NEPRA SRO 279/2026.',
    descriptionUr: '30 دن کا سائیکل، 165 یونٹس، میٹر ریڈنگ اور ٹیرف نیپرا قانون کے مطابق درست ہیں۔',
    extracted: VisionExtractedBillSchema.parse({
      utility: 'LESCO',
      referenceNumber: '14231100458912',
      billingDays: 30,
      sanctionedLoadKw: 2,
      phase: 1,
      billedUnits: 165,
      previousReading: 4120,
      billCurrentReading: 4285,
      fpaPkrPerUnit: 0,
      qtaPkrPerUnit: 0,
      billedTotalPaisa: 525_000,
      billedPtvFeePaisa: 3500,
      meterStatusCode: 'NORMAL',
      confidence: 0.97
    })
  },
  {
    id: 'ke_anomaly',
    labelEn: 'K-Electric Anomaly (Defective Meter / SS)',
    labelUr: 'کے-الیکٹرک بے ضابطگی (خراب میٹر / SS)',
    descriptionEn: 'Defective meter code with estimated 340 units and inflated payable total.',
    descriptionUr: 'خراب میٹر کوڈ کے ساتھ تخمینہ شدہ 340 یونٹس اور زائد بل۔',
    extracted: VisionExtractedBillSchema.parse({
      utility: 'KE',
      referenceNumber: '04000192837465',
      billingDays: 30,
      sanctionedLoadKw: 3,
      phase: 1,
      billedUnits: 340,
      previousReading: 8200,
      billCurrentReading: 8540,
      fpaPkrPerUnit: 1.25,
      qtaPkrPerUnit: 0.65,
      billedTotalPaisa: 1_980_000,
      billedPtvFeePaisa: 3500,
      meterStatusCode: 'DEFECTIVE',
      confidence: 0.89
    })
  }
]);

export function loadOfflineDemoPreset(presetId: OfflineDemoPresetId): VisionExtractOutcome {
  const preset =
    OFFLINE_DEMO_PRESETS.find((item) => item.id === presetId) ?? OFFLINE_DEMO_PRESETS[0]!;
  return {
    ok: true,
    source: 'manual_fallback',
    mode: 'ZERO_AI_OFFLINE',
    confidence: preset.extracted.confidence,
    extracted: preset.extracted,
    fieldAudit: buildVisionFieldAudit(preset.extracted),
    messageEn: `Loaded offline demo preset: ${preset.labelEn}.`,
    messageUr: `آف لائن ڈیمو بل لوڈ ہو گیا: ${preset.labelUr}۔`
  };
}

export async function compressImageFileUnderLimit(
  file: Blob,
  maxBytes = MAX_UPLOAD_BYTES
): Promise<Uint8Array> {
  if (
    file.size <= maxBytes &&
    (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp')
  ) {
    return new Uint8Array(await file.arrayBuffer());
  }

  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    const raw = new Uint8Array(await file.arrayBuffer());
    return raw.slice(0, maxBytes);
  }

  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return new Uint8Array(await file.arrayBuffer());
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    let quality = 0.82;
    while (quality >= 0.35) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality)
      );
      if (blob && blob.size <= maxBytes) {
        return new Uint8Array(await blob.arrayBuffer());
      }
      quality -= 0.12;
    }

    const fallbackBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.3)
    );
    if (fallbackBlob) {
      return new Uint8Array(await fallbackBlob.arrayBuffer());
    }
    return new Uint8Array(await file.arrayBuffer());
  } finally {
    if (typeof (bitmap as { close?: () => void }).close === 'function') {
      (bitmap as { close: () => void }).close();
    }
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeExtractedPayload(raw: unknown): VisionExtractedBill | null {
  if (!raw || typeof raw !== 'object') return null;
  const clone = { ...(raw as Record<string, unknown>) };
  if (typeof clone.referenceNumber === 'string') {
    clone.referenceNumber = toAsciiDigits(clone.referenceNumber).replace(/[^0-9A-Za-z-]/g, '');
  }
  const parsed = VisionExtractedBillSchema.safeParse(clone);
  return parsed.success ? parsed.data : null;
}

export async function extractBillViaOptionalVision(params: {
  imageBytes: Uint8Array;
  workerEndpoint?: string;
  byokApiKey?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
  workerTimeoutMs?: number;
}): Promise<VisionExtractOutcome> {
  try {
    if (!params?.imageBytes || params.imageBytes.byteLength > 350_000) {
      return {
        ok: false,
        source: 'manual_fallback',
        mode: 'ZERO_AI_OFFLINE',
        messageEn: 'Compressed image exceeded 350 KB limit; switched to Zero-AI manual entry.',
        messageUr: 'تصویر 350KB حد سے بڑی تھی؛ زیرو-اے آئی دستی اندراج استعمال کریں۔'
      };
    }

    const endpoint = params.workerEndpoint?.trim();
    const byokKey = params.byokApiKey?.trim() || getSessionByokKey() || undefined;
    const workerTimeoutMs = params.workerTimeoutMs ?? params.timeoutMs ?? DEFAULT_VISION_TIMEOUT_MS;
    const byokTimeoutMs = params.timeoutMs ?? DEFAULT_VISION_TIMEOUT_MS;

    let workerFailureReasonEn: string | null = null;
    let workerFailureReasonUr: string | null = null;

    if (endpoint) {
      try {
        const headers: Record<string, string> = {
          'content-type': 'image/jpeg'
        };
        if (byokKey) headers['x-gemini-api-key'] = byokKey;
        if (params.idempotencyKey) headers['x-idempotency-key'] = params.idempotencyKey;

        const bodyBuffer = new ArrayBuffer(params.imageBytes.byteLength);
        new Uint8Array(bodyBuffer).set(params.imageBytes);

        const res = await fetchWithTimeout(
          `${endpoint.replace(/\/$/, '')}/api/extract`,
          {
            method: 'POST',
            headers,
            body: bodyBuffer
          },
          workerTimeoutMs
        );

        let json: {
          ok?: boolean;
          extracted?: unknown;
          error?: string;
        } = {};
        try {
          json = (await res.json()) as {
            ok?: boolean;
            extracted?: unknown;
            error?: string;
          };
        } catch {
          json = {};
        }

        if (res.ok && json.ok && json.extracted) {
          const normalized = normalizeExtractedPayload(json.extracted);
          if (normalized) {
            return {
              ok: true,
              source: 'worker_vision',
              mode: 'WORKER_PROXY',
              model: GEMINI_VISION_MODEL,
              confidence: normalized.confidence,
              extracted: normalized,
              fieldAudit: buildVisionFieldAudit(normalized),
              messageEn: 'Fields extracted via HaqGuard Vision Worker; please verify before audit.',
              messageUr: 'ورکر وژن سے بل کے اعداد اخذ ہو گئے؛ براہ کرم جانچ لیں۔'
            };
          }
        }

        if (res.status === 503 && json.error === 'SERVER_KEY_UNCONFIGURED') {
          workerFailureReasonEn =
            'Vision server key is unconfigured (SERVER_KEY_UNCONFIGURED); enter a BYOK key or continue in Zero-AI manual mode.';
          workerFailureReasonUr =
            'وژن سرور کلید ترتیب نہیں دی گئی (SERVER_KEY_UNCONFIGURED)؛ اپنی BYOK کلید درج کریں یا زیرو-اے آئی دستی موڈ میں جاری رکھیں۔';
        } else {
          const errorDetail =
            typeof json.error === 'string' && json.error.trim().length > 0
              ? json.error.trim()
              : null;
          workerFailureReasonEn =
            errorDetail ??
            `Vision proxy returned HTTP ${res.status}; Zero-AI manual audit active.`;
        }
      } catch {
        const timeoutSecs = Math.round(workerTimeoutMs / 1000);
        workerFailureReasonEn = `Offline, timed out (${timeoutSecs}s), or worker unreachable; Zero-AI manual mode active.`;
      }

      if (!byokKey) {
        return {
          ok: false,
          source: 'manual_fallback',
          mode: 'ZERO_AI_OFFLINE',
          messageEn:
            workerFailureReasonEn ??
            'Vision proxy unavailable; Zero-AI manual mode active.',
          messageUr:
            workerFailureReasonUr ??
            'وژن سروس دستیاب نہیں یا وقت ختم؛ مکمل آف لائن دستی موڈ فعال ہے۔'
        };
      }
    }

    if (byokKey) {
      try {
        const base64 = uint8ToBase64(params.imageBytes);
        const res = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VISION_MODEL}:generateContent`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-goog-api-key': byokKey
            },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inline_data: { mime_type: 'image/jpeg', data: base64 } },
                    {
                      text: 'Extract Pakistani electricity bill numerical & tariff fields (utility, referenceNumber, billingDays, sanctionedLoadKw, phase, billedUnits, previousReading, billCurrentReading, fpaPkrPerUnit, qtaPkrPerUnit, billedTotalPaisa, billedPtvFeePaisa, meterStatusCode, confidence). Never output CNICs or names.'
                    }
                  ]
                }
              ],
              generationConfig: {
                maxOutputTokens: 2048,
                thinkingConfig: { thinkingBudget: 0 },
                temperature: 0,
                responseMimeType: 'application/json'
              }
            })
          },
          byokTimeoutMs
        );

        if (!res.ok) {
          return {
            ok: false,
            source: 'manual_fallback',
            mode: 'ZERO_AI_OFFLINE',
            messageEn: `BYOK Gemini returned HTTP ${res.status}; switched to Zero-AI manual mode.`,
            messageUr: 'جیمنائی اے پی آئی سے جواب نہ ملا؛ آف لائن دستی اندراج فعال ہے۔'
          };
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const rawJson = JSON.parse(rawText) as unknown;
        const normalized = normalizeExtractedPayload(rawJson);
        if (normalized) {
          return {
            ok: true,
            source: 'byok_vision',
            mode: 'BYOK_SESSION',
            model: GEMINI_VISION_MODEL,
            confidence: normalized.confidence,
            extracted: normalized,
            fieldAudit: buildVisionFieldAudit(normalized),
            messageEn: 'Fields extracted via your BYOK Gemini key; verify numbers below.',
            messageUr: 'آپ کی BYOK جیمنائی کلید سے بل پڑھ لیا گیا ہے؛ براہ کرم تصدیق کریں۔'
          };
        }
      } catch {
        const timeoutSecs = Math.round(byokTimeoutMs / 1000);
        return {
          ok: false,
          source: 'manual_fallback',
          mode: 'ZERO_AI_OFFLINE',
          messageEn: `BYOK request failed, timed out (${timeoutSecs}s), or offline; Zero-AI manual mode active.`,
          messageUr: 'آف لائن، وقت ختم یا نیٹ ورک خرابی؛ زیرو-اے آئی دستی موڈ فعال ہے۔'
        };
      }
    }

    return {
      ok: false,
      source: 'manual_fallback',
      mode: 'ZERO_AI_OFFLINE',
      messageEn: 'No Worker URL or BYOK key configured — using 100% offline Zero-AI manual entry.',
      messageUr: 'ورکر لنک یا کلید درج نہیں — 100% آف لائن دستی نظام استعمال ہو رہا ہے۔'
    };
  } catch {
    return {
      ok: false,
      source: 'manual_fallback',
      mode: 'ZERO_AI_OFFLINE',
      messageEn: 'Vision extraction unavailable; switched safely to Zero-AI manual entry.',
      messageUr: 'وژن سروس دستیاب نہیں؛ محفوظ آف لائن دستی اندراج فعال ہے۔'
    };
  }
}

export async function extractBillWithWorkerProxyFallback(params: {
  imageBytes: Uint8Array;
  workerEndpoint?: string;
  byokApiKey?: string;
  idempotencyKey?: string;
}): Promise<VisionExtractOutcome> {
  return extractBillViaOptionalVision({
    ...params,
    workerTimeoutMs: WORKER_PROXY_TIMEOUT_MS
  });
}
