import { describe, expect, it } from 'vitest';
import {
  MAX_BODY_BYTES,
  detectImageMimeFromMagicBytes,
  handleWorkerRequest,
  isOriginAllowed,
  type WorkerEnv
} from './index.js';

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
});
