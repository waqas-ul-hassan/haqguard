import { afterEach, describe, expect, it } from 'vitest';
import {
  GEMINI_TIMEOUT_MS,
  MAX_BODY_BYTES,
  detectImageMimeFromMagicBytes,
  handleWorkerRequest,
  isOriginAllowed,
  type WorkerEnv
} from './index.js';

function createMockCache(): {
  cache: Cache;
  store: Map<string, Response>;
} {
  const store = new Map<string, Response>();
  const cache = {
    async match(req: RequestInfo | URL): Promise<Response | undefined> {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      const hit = store.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(req: RequestInfo | URL, res: Response): Promise<void> {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      store.set(key, res.clone());
    },
    async delete(req: RequestInfo | URL): Promise<boolean> {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;
      return store.delete(key);
    }
  } as unknown as Cache;
  return { cache, store };
}

afterEach(() => {
  delete (globalThis as { caches?: unknown }).caches;
});

function makeJpegBytes(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

function makePngBytes(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  return bytes;
}

function makeWebpBytes(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  return bytes;
}

describe('@haqguard/worker Phase 3 vision proxy contract', () => {
  it('serves GET /api/health with anchored CORS and Vary: Origin', async () => {
    const res = await handleWorkerRequest(
      new Request('https://worker.example/api/health', {
        headers: { origin: 'https://haqguard.pages.dev' }
      }),
      {}
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(res.headers.get('vary')).toBe('Origin');

    const body = (await res.json()) as {
      status: string;
      ok: boolean;
      sro: string;
      nodeCompatReady: boolean;
    };
    expect(body.status).toBe('ok');
    expect(body.ok).toBe(true);
    expect(body.sro).toBe('S.R.O. 279(I)/2026');
    expect(body.nodeCompatReady).toBe(true);
  });

  it('enforces anchored CORS allowlist for localhost and *.pages.dev only', async () => {
    const env: WorkerEnv = {};
    expect(isOriginAllowed('http://localhost:5173', env)).toBe(true);
    expect(isOriginAllowed('https://haqguard.pages.dev', env)).toBe(true);
    expect(isOriginAllowed('https://abc123.haqguard.pages.dev', env)).toBe(true);
    expect(isOriginAllowed('https://pages.dev.evil.com', env)).toBe(false);
    expect(isOriginAllowed('http://haqguard.pages.dev', env)).toBe(false);

    const blocked = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://pages.dev.evil.com' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      env
    );
    expect(blocked.status).toBe(403);
    expect(blocked.headers.get('access-control-allow-origin')).toBeNull();
    expect(blocked.headers.get('vary')).toBe('Origin');
  });

  it('extracts bill via Gemini REST with Buffer base64, thinkingBudget=0, maxOutputTokens=2048 & Urdu digit normalization', async () => {
    let capturedUrl = '';
    let capturedKey = '';
    const capturedBodies: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedKey = headers.get('x-goog-api-key') ?? '';
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      utility: 'LESCO',
                      referenceNumber: '۱۲۳۴۵۶۷۸۹۰۱۲۳۴',
                      billingDays: 35,
                      sanctionedLoadKw: 1,
                      billedUnits: 218,
                      billedTotalPaisa: 915000,
                      billedPtvFeePaisa: 3500,
                      confidence: 0.96
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const res = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:5173',
          'content-type': 'image/jpeg',
          'x-gemini-api-key': 'byok-test-key'
        },
        body: makeJpegBytes(128) as unknown as BodyInit
      }),
      { GEMINI_MODEL: 'gemini-3.1-flash-lite' },
      { fetchFn: mockFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(capturedUrl).toContain('/models/gemini-3.1-flash-lite:generateContent');
    expect(capturedUrl).not.toContain('byok-test-key');
    expect(capturedKey).toBe('byok-test-key');

    const genCfg = capturedBodies[0]?.generationConfig as {
      maxOutputTokens: number;
      thinkingConfig: { thinkingBudget: number };
    };
    expect(genCfg.maxOutputTokens).toBe(2048);
    expect(genCfg.thinkingConfig.thinkingBudget).toBe(0);

    const payload = (await res.json()) as {
      ok: boolean;
      usedCompactFallback: boolean;
      extracted: { utility: string; referenceNumber: string; billedUnits: number };
    };
    expect(payload.ok).toBe(true);
    expect(payload.usedCompactFallback).toBe(false);
    expect(payload.extracted.utility).toBe('LESCO');
    expect(payload.extracted.referenceNumber).toBe('12345678901234');
    expect(payload.extracted.billedUnits).toBe(218);
  });

  it('rejects HTTP 413 oversized payload both via Content-Length and streamed body', async () => {
    const byHeader = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'content-length': String(MAX_BODY_BYTES + 1)
        },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(byHeader.status).toBe(413);
    expect(byHeader.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');

    const oversized = makePngBytes(MAX_BODY_BYTES + 50);
    const byBody = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: oversized as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(byBody.status).toBe(413);
  });

  it('verifies JPEG/PNG/WebP magic bytes and rejects invalid magic bytes with HTTP 415', async () => {
    expect(detectImageMimeFromMagicBytes(makeJpegBytes())).toBe('image/jpeg');
    expect(detectImageMimeFromMagicBytes(makePngBytes())).toBe('image/png');
    expect(detectImageMimeFromMagicBytes(makeWebpBytes())).toBe('image/webp');
    expect(detectImageMimeFromMagicBytes(new TextEncoder().encode('<html>not image</html>'))).toBeNull();

    const res = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:5173',
          'content-type': 'image/jpeg'
        },
        body: '<!doctype html>spoofed payload'
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(res.status).toBe(415);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });

  it('performs 1-shot compact fallback when finishReason === MAX_TOKENS and handles Gemini upstream failure', async () => {
    let callCount = 0;
    const maxTokensThenSuccessFetch: typeof fetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: { parts: [{ text: '{"utility":"IESCO"' }] }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      utility: 'IESCO',
                      referenceNumber: '11223344556677',
                      billingDays: 30,
                      sanctionedLoadKw: 1,
                      billedUnits: 195
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const fallbackRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: makeWebpBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: maxTokensThenSuccessFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(fallbackRes.status).toBe(200);
    const fallbackBody = (await fallbackRes.json()) as {
      ok: boolean;
      usedCompactFallback: boolean;
      extracted: { billedUnits: number };
    };
    expect(callCount).toBe(2);
    expect(fallbackBody.usedCompactFallback).toBe(true);
    expect(fallbackBody.extracted.billedUnits).toBe(195);

    const upstreamErrorFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 503 });

    const errorRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: makePngBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: upstreamErrorFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(errorRes.status).toBe(502);
    expect(errorRes.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(errorRes.headers.get('vary')).toBe('Origin');
    const errJson = (await errorRes.json()) as { ok: boolean; fallbackMode: string };
    expect(errJson.ok).toBe(false);
    expect(errJson.fallbackMode).toBe('manual');

    // Top-level try/catch still preserves CORS + Vary: Origin on unexpected throw
    const throwingFetch: typeof fetch = async () => {
      throw new Error('simulated network drop');
    };
    const caughtRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'http://localhost:5173' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: throwingFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(caughtRes.status).toBe(500);
    expect(caughtRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(caughtRes.headers.get('vary')).toBe('Origin');
  });

  it('deduplicates concurrent in-flight X-Idempotency-Key requests and enforces per-IP rate limit + Turnstile', async () => {
    let geminiCalls = 0;
    const slowFetch: typeof fetch = async () => {
      geminiCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: JSON.stringify({ utility: 'KE', billedUnits: 140 }) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const dedupe = new Map();
    const rate = new Map();
    const makeReq = () =>
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          'cf-connecting-ip': '203.0.113.5',
          'x-idempotency-key': 'req-abc-123'
        },
        body: makeJpegBytes() as unknown as BodyInit
      });

    const [r1, r2] = await Promise.all([
      handleWorkerRequest(makeReq(), { GEMINI_API_KEY: 'srv-key' }, { fetchFn: slowFetch, rateLimiter: rate, inFlightDedupe: dedupe }),
      handleWorkerRequest(makeReq(), { GEMINI_API_KEY: 'srv-key' }, { fetchFn: slowFetch, rateLimiter: rate, inFlightDedupe: dedupe })
    ]);
    expect(geminiCalls).toBe(1);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    // Rate limit enforcement
    const rateRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.5' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key', RATE_LIMIT_MAX: '2' },
      { fetchFn: slowFetch, rateLimiter: rate, inFlightDedupe: dedupe }
    );
    expect(rateRes.status).toBe(429);

    // Turnstile failure
    const turnstileFailFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ success: false }), { status: 200 });
    const tsFail = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { 'x-turnstile-token': 'bad-token' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key', TURNSTILE_SECRET: 'ts-secret' },
      { fetchFn: turnstileFailFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(tsFail.status).toBe(403);
  });

  it('rejects 0-byte bodies with 400 and chunked streams exceeding MAX_BODY_BYTES with 413', async () => {
    const emptyRaw = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev', 'content-type': 'image/jpeg' },
        body: new Uint8Array(0) as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(emptyRaw.status).toBe(400);
    expect(emptyRaw.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(emptyRaw.headers.get('vary')).toBe('Origin');

    const emptyMultipart = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'content-type': 'multipart/form-data; boundary=----boundary'
        },
        body: new Uint8Array(0) as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(emptyMultipart.status).toBe(400);

    // Chunked stream without Content-Length exceeding MAX_BODY_BYTES
    const chunkedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(makePngBytes(200_000));
        controller.enqueue(new Uint8Array(160_000));
        controller.close();
      }
    });
    const chunkedRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev', 'content-type': 'image/png' },
        body: chunkedStream,
        duplex: 'half'
      } as RequestInit),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(chunkedRes.status).toBe(413);
    expect(chunkedRes.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(chunkedRes.headers.get('vary')).toBe('Origin');
  });

  it('enforces anchored pages.dev label regex, OPTIONS preflight, and zero secret/stack leaks on 500', async () => {
    const env: WorkerEnv = {};
    expect(isOriginAllowed('https://haqguard.pages.dev', env)).toBe(true);
    expect(isOriginAllowed('https://preview.haqguard.pages.dev', env)).toBe(true);
    expect(isOriginAllowed('https://pages.dev', env)).toBe(false);
    expect(isOriginAllowed('https://-bad.pages.dev', env)).toBe(false);
    expect(isOriginAllowed('https://bad-.pages.dev', env)).toBe(false);
    expect(isOriginAllowed('https://a.b.pages.dev', env)).toBe(false);

    const optRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'OPTIONS',
        headers: { origin: 'https://preview.haqguard.pages.dev' }
      }),
      env
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('access-control-allow-origin')).toBe(
      'https://preview.haqguard.pages.dev'
    );
    expect(optRes.headers.get('vary')).toBe('Origin');

    const secret = 'super-secret-gemini-key-999';
    const leakFetch: typeof fetch = async () => {
      throw new Error(`boom with ${secret} at stackFrame()`);
    };
    const res500 = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: secret },
      { fetchFn: leakFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(res500.status).toBe(500);
    expect(res500.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(res500.headers.get('vary')).toBe('Origin');
    const text500 = await res500.text();
    expect(text500).not.toContain(secret);
    expect(text500).not.toContain('stackFrame');
  });

  it('validates X-Idempotency-Key and runs 2-layer dedupe (caches.default max-age=300 2xx HIT + Map COALESCED/MISS + finally cleanup)', async () => {
    const { cache, store } = createMockCache();
    (globalThis as { caches?: { default: Cache } }).caches = { default: cache };

    // Invalid X-Idempotency-Key -> 400
    const badKey = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'x-idempotency-key': 'bad key with spaces'
        },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map() }
    );
    expect(badKey.status).toBe(400);

    let upstreamCalls = 0;
    const okFetch: typeof fetch = async () => {
      upstreamCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: JSON.stringify({ utility: 'LESCO', billedUnits: 180 }) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const dedupe = new Map();
    const rate = new Map();
    const makeReq = (key: string) =>
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'cf-connecting-ip': '198.51.100.10',
          'x-idempotency-key': key
        },
        body: makeJpegBytes() as unknown as BodyInit
      });

    // Concurrent in-flight coalescing: MISS + COALESCED
    const [r1, r2] = await Promise.all([
      handleWorkerRequest(makeReq('key-001'), { GEMINI_API_KEY: 'srv-key' }, { fetchFn: okFetch, rateLimiter: rate, inFlightDedupe: dedupe }),
      handleWorkerRequest(makeReq('key-001'), { GEMINI_API_KEY: 'srv-key' }, { fetchFn: okFetch, rateLimiter: rate, inFlightDedupe: dedupe })
    ]);
    expect(upstreamCalls).toBe(1);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect([r1.headers.get('x-idempotency-status'), r2.headers.get('x-idempotency-status')].sort()).toEqual([
      'COALESCED',
      'MISS'
    ]);
    expect(dedupe.size).toBe(0);

    // Cached entry has max-age=300
    const cachedEntry = Array.from(store.values())[0];
    expect(cachedEntry?.headers.get('cache-control')).toBe('public, max-age=300');

    // Subsequent request hits caches.default without calling fetch
    const r3 = await handleWorkerRequest(
      makeReq('key-001'),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: okFetch, rateLimiter: rate, inFlightDedupe: dedupe }
    );
    expect(r3.status).toBe(200);
    expect(r3.headers.get('x-idempotency-status')).toBe('HIT');
    expect(upstreamCalls).toBe(1);

    // Non-2xx response is NOT cached in caches.default
    const failFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: 'down' }), { status: 503 });
    const rFail = await handleWorkerRequest(
      makeReq('key-502'),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: failFetch, rateLimiter: rate, inFlightDedupe: dedupe }
    );
    expect(rFail.status).toBe(502);
    expect(store.size).toBe(1);
    expect(dedupe.size).toBe(0);

    // finally cleans up even when upstream throws
    const throwFetch: typeof fetch = async () => {
      throw new Error('boom');
    };
    const rThrow = await handleWorkerRequest(
      makeReq('key-err'),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: throwFetch, rateLimiter: rate, inFlightDedupe: dedupe }
    );
    expect(rThrow.status).toBe(500);
    expect(dedupe.size).toBe(0);
  });

  it('returns 502 UPSTREAM_TRUNCATED after max 2 calls on repeated MAX_TOKENS and enforces 25s timeout', async () => {
    expect(GEMINI_TIMEOUT_MS).toBe(25_000);

    let calls = 0;
    const alwaysTruncatedFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"utility":"LESCO"' }] } }]
        }),
        { status: 200 }
      );
    };

    const truncatedRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: alwaysTruncatedFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(calls).toBe(2);
    expect(truncatedRes.status).toBe(502);
    const truncatedBody = (await truncatedRes.json()) as { ok: boolean; code: string; fallbackMode: string };
    expect(truncatedBody.ok).toBe(false);
    expect(truncatedBody.code).toBe('UPSTREAM_TRUNCATED');
    expect(truncatedBody.fallbackMode).toBe('manual');

    // Timeout test using AbortSignal
    const hangingFetch: typeof fetch = async (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const timeoutRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: hangingFetch, rateLimiter: new Map(), inFlightDedupe: new Map(), geminiTimeoutMs: 15 }
    );
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(timeoutRes.headers.get('vary')).toBe('Origin');
  });

  it('R1: gates localhost/127.0.0.1 to dev only, rejects malformed/arbitrary pages.dev, emits Cache-Control: no-store & Vary: Origin, and enforces health + 503 contracts', async () => {
    const devEnv: WorkerEnv = {};
    const prodEnv: WorkerEnv = { ENVIRONMENT: 'production', GEMINI_API_KEY: 'prod-key' };

    // Dev allows localhost:5173 and 127.0.0.1:5173; production strictly rejects both
    expect(isOriginAllowed('http://localhost:5173', devEnv)).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:5173', devEnv)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', prodEnv)).toBe(false);
    expect(isOriginAllowed('http://127.0.0.1:5173', prodEnv)).toBe(false);

    // Leading/trailing hyphen subdomains & arbitrary *.pages.dev rejected in all environments
    for (const badOrigin of [
      'https://-bad.haqguard.pages.dev',
      'https://bad-.haqguard.pages.dev',
      'https://evil.pages.dev',
      'https://other-app.pages.dev',
      'https://pages.dev',
      'https://a.b.haqguard.pages.dev'
    ]) {
      expect(isOriginAllowed(badOrigin, devEnv)).toBe(false);
      expect(isOriginAllowed(badOrigin, prodEnv)).toBe(false);
    }
    expect(isOriginAllowed('https://haqguard.pages.dev', prodEnv)).toBe(true);
    expect(isOriginAllowed('https://preview-1.haqguard.pages.dev', prodEnv)).toBe(true);

    // Production 403 rejection on localhost origin still emits Vary: Origin & Cache-Control: no-store
    const prodLocalhostRejected = await handleWorkerRequest(
      new Request('https://worker.example/api/health', {
        headers: { origin: 'http://localhost:5173' }
      }),
      prodEnv
    );
    expect(prodLocalhostRejected.status).toBe(403);
    expect(prodLocalhostRejected.headers.get('access-control-allow-origin')).toBeNull();
    expect(prodLocalhostRejected.headers.get('vary')).toBe('Origin');
    expect(prodLocalhostRejected.headers.get('cache-control')).toBe('no-store');

    // GET /api/health exact contract (with and without server key)
    const healthNoKey = await handleWorkerRequest(
      new Request('https://worker.example/api/health', {
        headers: { origin: 'https://haqguard.pages.dev' }
      }),
      {}
    );
    expect(healthNoKey.status).toBe(200);
    expect(healthNoKey.headers.get('vary')).toBe('Origin');
    expect(healthNoKey.headers.get('cache-control')).toBe('no-store');
    expect(healthNoKey.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(await healthNoKey.json()).toMatchObject({
      ok: true,
      model: 'gemini-3.1-flash-lite',
      hasServerKey: false,
      maxBytes: 350000
    });

    const healthWithKey = await handleWorkerRequest(
      new Request('https://worker.example/api/health', {
        headers: { origin: 'https://haqguard.pages.dev' }
      }),
      prodEnv
    );
    expect(healthWithKey.status).toBe(200);
    expect(await healthWithKey.json()).toMatchObject({
      ok: true,
      model: 'gemini-3.1-flash-lite',
      hasServerKey: true,
      maxBytes: 350000
    });

    // POST /api/extract with missing server key & no BYOK returns 503 SERVER_KEY_UNCONFIGURED + CORS + no-store
    const extract503 = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev', 'content-type': 'image/jpeg' },
        body: makeJpegBytes() as unknown as BodyInit
      }),
      {},
      { rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(extract503.status).toBe(503);
    expect(extract503.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(extract503.headers.get('vary')).toBe('Origin');
    expect(extract503.headers.get('cache-control')).toBe('no-store');
    expect(await extract503.json()).toMatchObject({
      error: 'SERVER_KEY_UNCONFIGURED',
      fallback: 'BYOK_OR_MANUAL'
    });
  });
});
