import {
  VisionExtractedBillSchema,
  toAsciiDigits,
  type VisionExtractedBill
} from '@haqguard/core';

export const MAX_UPLOAD_BYTES = 340_000;

export interface VisionExtractOutcome {
  ok: boolean;
  source: 'worker_vision' | 'byok_vision' | 'manual_fallback';
  extracted?: VisionExtractedBill;
  messageEn: string;
  messageUr: string;
}

export async function compressImageFileUnderLimit(
  file: Blob,
  maxBytes = MAX_UPLOAD_BYTES
): Promise<Uint8Array> {
  if (file.size <= maxBytes && (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp')) {
    return new Uint8Array(await file.arrayBuffer());
  }

  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    const raw = new Uint8Array(await file.arrayBuffer());
    return raw.slice(0, maxBytes);
  }

  const bitmap = await createImageBitmap(file);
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
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const DEFAULT_VISION_TIMEOUT_MS = 15_000;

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

export async function extractBillViaOptionalVision(params: {
  imageBytes: Uint8Array;
  workerEndpoint?: string;
  byokApiKey?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
}): Promise<VisionExtractOutcome> {
  if (params.imageBytes.byteLength > 350_000) {
    return {
      ok: false,
      source: 'manual_fallback',
      messageEn: 'Compressed image exceeded 350 KB limit; switched to Zero-AI manual entry.',
      messageUr: 'تصویر 350KB حد سے بڑی تھی؛ زیرو-اے آئی دستی اندراج استعمال کریں۔'
    };
  }

  const endpoint = params.workerEndpoint?.trim();
  const byokKey = params.byokApiKey?.trim();
  const timeoutMs = params.timeoutMs ?? DEFAULT_VISION_TIMEOUT_MS;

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
        timeoutMs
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
        const parsed = VisionExtractedBillSchema.safeParse(json.extracted);
        if (parsed.success) {
          return {
            ok: true,
            source: 'worker_vision',
            extracted: parsed.data,
            messageEn: 'Fields extracted via HaqGuard Vision Worker; please verify before audit.',
            messageUr: 'ورکر وژن سے بل کے اعداد اخذ ہو گئے؛ براہ کرم جانچ لیں۔'
          };
        }
      }
      return {
        ok: false,
        source: 'manual_fallback',
        messageEn:
          json.error ??
          `Vision proxy returned HTTP ${res.status}; Zero-AI manual audit active.`,
        messageUr: 'وژن سروس دستیاب نہیں؛ آف لائن دستی اندراج فعال ہے۔'
      };
    } catch {
      return {
        ok: false,
        source: 'manual_fallback',
        messageEn: 'Offline, timed out (15s), or worker unreachable; Zero-AI manual mode active.',
        messageUr: 'انٹرنیٹ بند، وقت ختم یا ورکر دستیاب نہیں؛ مکمل آف لائن موڈ فعال ہے۔'
      };
    }
  }

  if (byokKey) {
    try {
      const base64 = uint8ToBase64(params.imageBytes);
      const res = await fetchWithTimeout(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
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
                    text: 'Extract Pakistani electricity bill numerical & tariff fields (utility, referenceNumber, billingDays, sanctionedLoadKw, phase, billedUnits, previousReading, billCurrentReading, fpaPkrPerUnit, qtaPkrPerUnit, billedTotalPaisa, billedPtvFeePaisa, meterStatusCode). Never output CNICs or names.'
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
        timeoutMs
      );

      if (!res.ok) {
        return {
          ok: false,
          source: 'manual_fallback',
          messageEn: `BYOK Gemini returned HTTP ${res.status}; switched to Zero-AI manual mode.`,
          messageUr: 'جیمنائی اے پی آئی سے جواب نہ ملا؛ آف لائن دستی اندراج فعال ہے۔'
        };
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const rawJson = JSON.parse(rawText) as Record<string, unknown>;
      if (typeof rawJson.referenceNumber === 'string') {
        rawJson.referenceNumber = toAsciiDigits(rawJson.referenceNumber).replace(/[^0-9A-Za-z-]/g, '');
      }
      const parsed = VisionExtractedBillSchema.safeParse(rawJson);
      if (parsed.success) {
        return {
          ok: true,
          source: 'byok_vision',
          extracted: parsed.data,
          messageEn: 'Fields extracted via your BYOK Gemini key; verify numbers below.',
          messageUr: 'آپ کی BYOK جیمنائی کلید سے بل پڑھ لیا گیا ہے؛ براہ کرم تصدیق کریں۔'
        };
      }
    } catch {
      return {
        ok: false,
        source: 'manual_fallback',
        messageEn: 'BYOK request failed, timed out (15s), or offline; Zero-AI manual mode active.',
        messageUr: 'آف لائن، وقت ختم یا نیٹ ورک خرابی؛ زیرو-اے آئی دستی موڈ فعال ہے۔'
      };
    }
  }

  return {
    ok: false,
    source: 'manual_fallback',
    messageEn: 'No Worker URL or BYOK key configured — using 100% offline Zero-AI manual entry.',
    messageUr: 'ورکر لنک یا کلید درج نہیں — 100% آف لائن دستی نظام استعمال ہو رہا ہے۔'
  };
}
