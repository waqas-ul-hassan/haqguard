import { Buffer } from 'node:buffer';
import {
  APP_INFO,
  VisionExtractedBillSchema,
  toAsciiDigits,
  type VisionExtractedBill
} from '@haqguard/core';

export const MAX_BODY_BYTES = 350_000;
export const GEMINI_TIMEOUT_MS = 25_000;
const DEFAULT_RATE_LIMIT_MAX = 12;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{1,128}$/;

const PROD_ORIGIN_PATTERN =
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?haqguard\.pages\.dev$/;
const DEV_ORIGIN_PATTERNS = [
  /^http:\/\/localhost:5173$/,
  /^http:\/\/127\.0\.0\.1:5173$/
];

export interface WorkerEnv {
  ENVIRONMENT?: string;
  GEMINI_MODEL?: string;
  MAX_BODY_BYTES?: string;
  GEMINI_API_KEY?: string;
  TURNSTILE_SECRET?: string;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_MS?: string;
  ALLOWED_ORIGINS?: string;
}

export interface WorkerDeps {
  fetchFn?: typeof fetch;
  nowMs?: () => number;
  rateLimiter?: Map<string, number[]>;
  inFlightDedupe?: Map<string, Promise<DedupePayload>>;
  cache?: Cache | null;
  geminiTimeoutMs?: number;
}

interface DedupePayload {
  status: number;
  body: Record<string, unknown>;
}

const FULL_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    utility: {
      type: 'string',
      enum: [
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
      ]
    },
    referenceNumber: { type: 'string' },
    billingDays: { type: 'integer' },
    sanctionedLoadKw: { type: 'number' },
    phase: { type: 'integer', enum: [1, 3] },
    billedUnits: { type: 'number' },
    peakUnits: { type: 'number' },
    offPeakUnits: { type: 'number' },
    previousReading: { type: 'number' },
    billCurrentReading: { type: 'number' },
    fpaPkrPerUnit: { type: 'number' },
    qtaPkrPerUnit: { type: 'number' },
    billedTotalPaisa: { type: 'integer' },
    billedPtvFeePaisa: { type: 'integer' },
    meterStatusCode: { type: 'string', enum: ['NORMAL', 'SS', 'DEFECTIVE', 'LOCKED', 'MCO'] },
    confidence: { type: 'number' }
  }
} as const;

const COMPACT_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    utility: { type: 'string' },
    referenceNumber: { type: 'string' },
    billingDays: { type: 'integer' },
    sanctionedLoadKw: { type: 'number' },
    billedUnits: { type: 'number' },
    previousReading: { type: 'number' },
    billCurrentReading: { type: 'number' },
    billedTotalPaisa: { type: 'integer' },
    billedPtvFeePaisa: { type: 'integer' },
    meterStatusCode: { type: 'string' }
  }
} as const;

const FULL_PROMPT = [
  'Extract Pakistani electricity bill numerical & tariff fields into strict JSON.',
  'PRIVACY: Never extract or output CNIC, customer name, address, or phone number.',
  'Convert all PKR amounts (total payable, PTV fee) to integer paisa (1 PKR = 100 paisa).',
  'Normalize reference digits cleanly. Set confidence between 0 and 1.'
].join(' ');

const COMPACT_PROMPT =
  'Return compact JSON with ONLY utility, referenceNumber, billingDays, sanctionedLoadKw, billedUnits, previousReading, billCurrentReading, billedTotalPaisa (integer), billedPtvFeePaisa (integer), meterStatusCode. No CNICs or names.';

const globalRateLimiter = new Map<string, number[]>();
const globalInFlightDedupe = new Map<string, Promise<DedupePayload>>();

export function isOriginAllowed(origin: string | null, env: WorkerEnv): boolean {
  if (!origin) return true;
  if (PROD_ORIGIN_PATTERN.test(origin)) {
    return true;
  }
  if (
    env.ENVIRONMENT !== 'production' &&
    DEV_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))
  ) {
    return true;
  }
  if (env.ALLOWED_ORIGINS) {
    const extra = env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return extra.includes(origin);
  }
  return false;
}

function buildCorsHeaders(origin: string | null, env: WorkerEnv): Headers {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'Origin'
  });

  if (origin && isOriginAllowed(origin, env)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'GET, POST, OPTIONS');
    headers.set(
      'access-control-allow-headers',
      'Content-Type, X-Gemini-Api-Key, X-Turnstile-Token, X-Idempotency-Key'
    );
    headers.set('access-control-max-age', '86400');
  }

  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  origin: string | null,
  env: WorkerEnv,
  extraHeaders?: Record<string, string>
): Response {
  const headers = buildCorsHeaders(origin, env);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

function checkRateLimit(
  ip: string,
  env: WorkerEnv,
  nowMs: number,
  store: Map<string, number[]>
): { allowed: boolean; retryAfterSec: number } {
  const maxReq = Number(env.RATE_LIMIT_MAX ?? DEFAULT_RATE_LIMIT_MAX);
  const windowMs = Number(env.RATE_LIMIT_WINDOW_MS ?? DEFAULT_RATE_LIMIT_WINDOW_MS);
  const cutoff = nowMs - windowMs;

  if (store.size > 500) {
    for (const [key, timestamps] of store.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) store.delete(key);
      else store.set(key, fresh);
    }
  }

  const recent = (store.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= maxReq) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    store.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(nowMs);
  store.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

async function readStreamBounded(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  if (!body) {
    return { ok: false, status: 400, error: 'Empty request body.' };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // Ignore stream cancel cleanup errors
      }
      return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} byte limit.` };
    }
    chunks.push(value);
  }

  if (total === 0) {
    return { ok: false, status: 400, error: 'Empty image payload.' };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}

async function readImageBytesBounded(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  const rawResult = await readStreamBounded(request.body, maxBytes);
  if (!rawResult.ok) {
    return rawResult;
  }

  if (contentType.includes('multipart/form-data')) {
    const cloneReq = new Request(request.url, {
      method: 'POST',
      headers: request.headers,
      body: rawResult.bytes as unknown as BodyInit
    });
    const form = await cloneReq.formData();
    const field = form.get('file') ?? form.get('image');
    if (!field || typeof field === 'string') {
      return { ok: false, status: 400, error: 'Missing image file in multipart form.' };
    }
    const fileBuf = new Uint8Array(await field.arrayBuffer());
    if (fileBuf.byteLength === 0) {
      return { ok: false, status: 400, error: 'Uploaded image file is empty.' };
    }
    if (fileBuf.byteLength > maxBytes) {
      return { ok: false, status: 413, error: `Image exceeds ${maxBytes} byte limit.` };
    }
    return { ok: true, bytes: fileBuf };
  }

  return rawResult;
}

async function verifyTurnstileToken(
  token: string | null,
  secret: string,
  ip: string,
  fetchFn: typeof fetch
): Promise<boolean> {
  if (!token) return false;
  const body = new URLSearchParams({
    secret,
    response: token,
    remoteip: ip
  });
  const res = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!res.ok) return false;
  const payload = (await res.json()) as { success?: boolean };
  return payload.success === true;
}

interface GeminiCandidate {
  finishReason?: string;
  content?: {
    parts?: Array<{ text?: string }>;
  };
}

interface GeminiResponseJson {
  candidates?: GeminiCandidate[];
  error?: { message?: string; code?: number };
}

async function callGeminiOnce(params: {
  apiKey: string;
  model: string;
  mimeType: string;
  base64Image: string;
  prompt: string;
  schema: Record<string, unknown>;
  fetchFn: typeof fetch;
  timeoutMs: number;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  finishReason?: string;
  text?: string;
  error?: string;
}> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  let response: Response;
  try {
    response = await params.fetchFn(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': params.apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                inline_data: {
                  mime_type: params.mimeType,
                  data: params.base64Image
                }
              },
              { text: params.prompt }
            ]
          }
        ],
        generationConfig: {
          maxOutputTokens: 2048,
          thinkingConfig: { thinkingBudget: 0 },
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: params.schema
        }
      })
    });
  } catch (err) {
    if (controller.signal.aborted && err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        httpStatus: 504,
        error: 'Gemini upstream request timed out.'
      };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: response.status,
      error: `Gemini upstream responded with HTTP ${response.status}.`
    };
  }

  const data = (await response.json()) as GeminiResponseJson;
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return {
    ok: true,
    httpStatus: 200,
    finishReason: candidate?.finishReason,
    text
  };
}

function parseAndValidateVisionJson(rawText: string): VisionExtractedBill | null {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (typeof parsed.referenceNumber === 'string') {
      parsed.referenceNumber = toAsciiDigits(parsed.referenceNumber).replace(/[^0-9A-Za-z-]/g, '');
    }
    const result = VisionExtractedBillSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

async function runExtractionWithFallback(params: {
  apiKey: string;
  model: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Uint8Array;
  fetchFn: typeof fetch;
  timeoutMs: number;
}): Promise<DedupePayload> {
  const base64Image = Buffer.from(params.bytes).toString('base64');

  const firstAttempt = await callGeminiOnce({
    apiKey: params.apiKey,
    model: params.model,
    mimeType: params.mimeType,
    base64Image,
    prompt: FULL_PROMPT,
    schema: FULL_EXTRACTION_SCHEMA,
    fetchFn: params.fetchFn,
    timeoutMs: params.timeoutMs
  });

  if (!firstAttempt.ok) {
    return {
      status: firstAttempt.httpStatus === 504 ? 504 : 502,
      body: {
        ok: false,
        fallbackMode: 'manual',
        error: firstAttempt.error ?? 'Gemini vision extraction failed.'
      }
    };
  }

  let usedCompactFallback = false;
  let validated = firstAttempt.text ? parseAndValidateVisionJson(firstAttempt.text) : null;

  if (firstAttempt.finishReason === 'MAX_TOKENS') {
    usedCompactFallback = true;
    const compactAttempt = await callGeminiOnce({
      apiKey: params.apiKey,
      model: params.model,
      mimeType: params.mimeType,
      base64Image,
      prompt: COMPACT_PROMPT,
      schema: COMPACT_EXTRACTION_SCHEMA,
      fetchFn: params.fetchFn,
      timeoutMs: params.timeoutMs
    });

    if (!compactAttempt.ok) {
      return {
        status: compactAttempt.httpStatus === 504 ? 504 : 502,
        body: {
          ok: false,
          fallbackMode: 'manual',
          error: compactAttempt.error ?? 'Gemini compact fallback failed.'
        }
      };
    }

    if (compactAttempt.finishReason === 'MAX_TOKENS') {
      return {
        status: 502,
        body: {
          ok: false,
          code: 'UPSTREAM_TRUNCATED',
          fallbackMode: 'manual',
          error: 'UPSTREAM_TRUNCATED: Gemini compact retry exceeded output token budget; switch to Zero-AI manual mode.'
        }
      };
    }

    validated = compactAttempt.text ? parseAndValidateVisionJson(compactAttempt.text) : null;
  }

  if (!validated) {
    return {
      status: 422,
      body: {
        ok: false,
        fallbackMode: 'manual',
        error: 'Unable to parse structured bill fields; switch to Zero-AI manual mode.'
      }
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      model: params.model,
      mimeType: params.mimeType,
      bytesReceived: params.bytes.byteLength,
      usedCompactFallback,
      extracted: validated
    }
  };
}

function getDefaultCache(deps: WorkerDeps): Cache | null {
  if (deps.cache !== undefined) {
    return deps.cache;
  }
  const maybeCaches = (globalThis as { caches?: { default?: Cache } }).caches;
  return maybeCaches?.default ?? null;
}

function buildIdempotencyCacheRequest(requestUrl: string, dedupeKey: string): Request {
  const cacheUrl = new URL(requestUrl);
  cacheUrl.pathname = `/__idempotency/${encodeURIComponent(dedupeKey)}`;
  cacheUrl.search = '';
  return new Request(cacheUrl.toString(), { method: 'GET' });
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv = {},
  deps: WorkerDeps = {}
): Promise<Response> {
  const origin = request.headers.get('origin');
  const fetchFn = deps.fetchFn ?? fetch;
  const nowMs = deps.nowMs ?? (() => Date.now());
  const rateLimiter = deps.rateLimiter ?? globalRateLimiter;
  const inFlightDedupe = deps.inFlightDedupe ?? globalInFlightDedupe;
  const cache = getDefaultCache(deps);
  const timeoutMs = deps.geminiTimeoutMs ?? GEMINI_TIMEOUT_MS;

  try {
    if (origin && !isOriginAllowed(origin, env)) {
      return jsonResponse({ ok: false, error: 'Origin not allowed.' }, 403, origin, env);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(origin, env)
      });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/api/health' || url.pathname === '/health')) {
      const maxBytes = Number(env.MAX_BODY_BYTES ?? MAX_BODY_BYTES);
      return jsonResponse(
        {
          status: 'ok',
          ok: true,
          service: 'haqguard-vision-worker',
          sro: APP_INFO.sro,
          model: env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite',
          hasServerKey: Boolean(env.GEMINI_API_KEY),
          maxBytes,
          maxBodyBytes: maxBytes,
          nodeCompatReady: typeof Buffer.from === 'function',
          turnstileEnabled: Boolean(env.TURNSTILE_SECRET)
        },
        200,
        origin,
        env
      );
    }

    if (request.method === 'POST' && url.pathname === '/api/extract') {
      const maxBytes = Number(env.MAX_BODY_BYTES ?? MAX_BODY_BYTES);
      const declaredLength = Number(request.headers.get('content-length') ?? '0');
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        return jsonResponse(
          { ok: false, fallbackMode: 'manual', error: `Payload exceeds ${maxBytes} byte limit.` },
          413,
          origin,
          env
        );
      }

      const clientIp =
        request.headers.get('cf-connecting-ip') ??
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
        'local';

      const rate = checkRateLimit(clientIp, env, nowMs(), rateLimiter);
      if (!rate.allowed) {
        return jsonResponse(
          { ok: false, fallbackMode: 'manual', error: 'Rate limit exceeded; use Zero-AI offline mode.' },
          429,
          origin,
          env,
          { 'retry-after': String(rate.retryAfterSec) }
        );
      }

      if (env.TURNSTILE_SECRET) {
        const turnstileToken =
          request.headers.get('x-turnstile-token') ??
          request.headers.get('cf-turnstile-response');
        const verified = await verifyTurnstileToken(
          turnstileToken,
          env.TURNSTILE_SECRET,
          clientIp,
          fetchFn
        );
        if (!verified) {
          return jsonResponse(
            { ok: false, fallbackMode: 'manual', error: 'Turnstile verification failed.' },
            403,
            origin,
            env
          );
        }
      }

      const bodyResult = await readImageBytesBounded(request, maxBytes);
      if (!bodyResult.ok) {
        return jsonResponse(
          { ok: false, fallbackMode: 'manual', error: bodyResult.error },
          bodyResult.status,
          origin,
          env
        );
      }

      const mimeType = detectImageMimeFromMagicBytes(bodyResult.bytes);
      if (!mimeType) {
        return jsonResponse(
          {
            ok: false,
            fallbackMode: 'manual',
            error: 'Invalid image magic bytes; only JPEG, PNG, and WebP are supported.'
          },
          415,
          origin,
          env
        );
      }

      const apiKey =
        request.headers.get('x-gemini-api-key')?.trim() || env.GEMINI_API_KEY?.trim() || '';
      if (!apiKey) {
        return jsonResponse(
          {
            ok: false,
            error: 'SERVER_KEY_UNCONFIGURED',
            fallback: 'BYOK_OR_MANUAL',
            fallbackMode: 'manual'
          },
          503,
          origin,
          env
        );
      }

      const model = env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite';
      const rawIdempotencyKey = request.headers.get('x-idempotency-key');

      if (rawIdempotencyKey !== null) {
        const idempotencyKey = rawIdempotencyKey.trim();
        if (!IDEMPOTENCY_KEY_REGEX.test(idempotencyKey)) {
          return jsonResponse(
            {
              ok: false,
              fallbackMode: 'manual',
              error: 'Invalid X-Idempotency-Key header format.'
            },
            400,
            origin,
            env
          );
        }

        const dedupeKey = `${clientIp}:${idempotencyKey}`;
        const cacheRequest = buildIdempotencyCacheRequest(request.url, dedupeKey);

        if (cache) {
          try {
            const cached = await cache.match(cacheRequest);
            if (cached) {
              const cachedBody = (await cached.json()) as Record<string, unknown>;
              return jsonResponse(cachedBody, cached.status, origin, env, {
                'x-idempotency-status': 'HIT'
              });
            }
          } catch {
            // Ignore cache read failures and fall through to live execution
          }
        }

        const existingPending = inFlightDedupe.get(dedupeKey);
        if (existingPending) {
          const payload = await existingPending;
          return jsonResponse(payload.body, payload.status, origin, env, {
            'x-idempotency-status': 'COALESCED'
          });
        }

        const pending = runExtractionWithFallback({
          apiKey,
          model,
          mimeType,
          bytes: bodyResult.bytes,
          fetchFn,
          timeoutMs
        })
          .then(async (payload) => {
            if (cache && payload.status >= 200 && payload.status < 300) {
              try {
                await cache.put(
                  cacheRequest,
                  new Response(JSON.stringify(payload.body), {
                    status: payload.status,
                    headers: {
                      'content-type': 'application/json; charset=utf-8',
                      'cache-control': 'public, max-age=300'
                    }
                  })
                );
              } catch {
                // Ignore cache write failures
              }
            }
            return payload;
          })
          .finally(() => {
            inFlightDedupe.delete(dedupeKey);
          });

        inFlightDedupe.set(dedupeKey, pending);
        const payload = await pending;
        return jsonResponse(payload.body, payload.status, origin, env, {
          'x-idempotency-status': 'MISS'
        });
      }

      const payload = await runExtractionWithFallback({
        apiKey,
        model,
        mimeType,
        bytes: bodyResult.bytes,
        fetchFn,
        timeoutMs
      });
      return jsonResponse(payload.body, payload.status, origin, env);
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404, origin, env);
  } catch {
    return jsonResponse(
      {
        ok: false,
        fallbackMode: 'manual',
        error: 'Internal worker error; switch to Zero-AI offline manual entry.'
      },
      500,
      origin,
      env
    );
  }
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  }
};
