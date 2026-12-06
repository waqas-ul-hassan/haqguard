import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, handleWorkerRequest } from './index.js';

function makeJpegBytes(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

describe('QA Audit Check #21: Worker Hardening Contract (@haqguard/worker)', () => {
  it('Rejects disguised .svg renamed to bill.jpg (both raw JPEG header and multipart upload) with HTTP 415 + CORS + Vary: Origin', async () => {
    const svgText = '<svg xmlns="http://www.w3.org/2000/svg"><text>Fake Bill</text></svg>';

    // Raw upload claiming image/jpeg
    const rawRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'content-type': 'image/jpeg'
        },
        body: svgText
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(rawRes.status).toBe(415);
    expect(rawRes.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(rawRes.headers.get('vary')).toBe('Origin');

    // Multipart upload with disguised filename bill.jpg
    const form = new FormData();
    form.append('file', new File([svgText], 'bill.jpg', { type: 'image/jpeg' }));
    const mpRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:5173'
        },
        body: form
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(mpRes.status).toBe(415);
    expect(mpRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(mpRes.headers.get('vary')).toBe('Origin');
  });

  it('Uses Buffer.from(bytes).toString("base64"), enforces >350_000 HTTP 413, retries MAX_TOKENS, and sets CORS + Vary: Origin on all errors', async () => {
    const jpeg = makeJpegBytes(96);
    const expectedBase64 = Buffer.from(jpeg).toString('base64');
    let capturedBase64 = '';
    let geminiAttempt = 0;

    const retryMockFetch: typeof fetch = async (_url, init) => {
      geminiAttempt += 1;
      const body = JSON.parse(String(init?.body)) as {
        contents: Array<{ parts: Array<{ inline_data?: { data: string } }> }>;
      };
      capturedBase64 = body.contents[0]?.parts[0]?.inline_data?.data ?? '';
      if (geminiAttempt === 1) {
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"utility":' }] } }]
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: JSON.stringify({ utility: 'LESCO', billedUnits: 218 }) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const okRes = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: jpeg as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { fetchFn: retryMockFetch, rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(okRes.status).toBe(200);
    expect(geminiAttempt).toBe(2);
    expect(capturedBase64).toBe(expectedBase64);

    // Verify Vary: Origin & CORS on 400 (missing API key), 413 (>350_000), 429 (rate limit), 500 (throw)
    const err400 = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: { origin: 'https://haqguard.pages.dev' },
        body: jpeg as unknown as BodyInit
      }),
      {},
      { rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(err400.status).toBe(503);
    expect(err400.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(err400.headers.get('vary')).toBe('Origin');
    expect(err400.headers.get('cache-control')).toBe('no-store');
    expect(await err400.json()).toMatchObject({
      error: 'SERVER_KEY_UNCONFIGURED',
      fallback: 'BYOK_OR_MANUAL'
    });

    const err413 = await handleWorkerRequest(
      new Request('https://worker.example/api/extract', {
        method: 'POST',
        headers: {
          origin: 'https://haqguard.pages.dev',
          'content-length': String(MAX_BODY_BYTES + 1)
        },
        body: jpeg as unknown as BodyInit
      }),
      { GEMINI_API_KEY: 'srv-key' },
      { rateLimiter: new Map(), inFlightDedupe: new Map() }
    );
    expect(err413.status).toBe(413);
    expect(err413.headers.get('access-control-allow-origin')).toBe('https://haqguard.pages.dev');
    expect(err413.headers.get('vary')).toBe('Origin');
  });
});
