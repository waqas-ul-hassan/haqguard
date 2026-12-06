// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runHaqGuardAudit } from '@haqguard/core';
import { BILL_PRESETS } from './presets.js';
import {
  GEMINI_VISION_MODEL,
  OFFLINE_DEMO_PRESETS,
  WORKER_PROXY_TIMEOUT_MS,
  applyUserFieldEdit,
  clearSessionByokKey,
  extractBillViaOptionalVision,
  extractBillWithWorkerProxyFallback,
  getSessionByokKey,
  loadOfflineDemoPreset,
  setSessionByokKey
} from './visionClient.js';
import {
  PAKISTAN_CITIES,
  WEATHER_CACHE_TTL_MS,
  WEATHER_FETCH_TIMEOUT_MS,
  clearWeatherCache,
  detectHeatwaveAlert,
  fetchCityWeatherProfile
} from './weather.js';
import {
  ENGLISH_SPEECH_RATE,
  URDU_SPEECH_RATE,
  selectVoiceWithFallback,
  speakAloud,
  startVoiceNumberCapture
} from './speech.js';
import {
  MAX_METER_PHOTO_BYTES,
  PhotoStampError,
  assertValidMeterPhotoBytes,
  stampWallMeterPhoto,
  verifyImageMagicBytes
} from './photoStamper.js';
import {
  CCMS_MOHTASIB_WINDOW_DAYS,
  createMemoryVaultAdapter,
  createVaultService,
  getEscalationCountdown
} from './vault.js';

describe('@haqguard/web lib modules (Agent F)', () => {
  const origFetch = globalThis.fetch;
  const origCreateImageBitmap = (globalThis as Record<string, unknown>).createImageBitmap;
  const origVibrate = navigator.vibrate;

  beforeEach(() => {
    clearSessionByokKey();
    clearWeatherCache();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = origFetch;
    if (origCreateImageBitmap !== undefined) {
      (globalThis as Record<string, unknown>).createImageBitmap = origCreateImageBitmap;
    } else {
      delete (globalThis as Record<string, unknown>).createImageBitmap;
    }
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: origVibrate
    });
    vi.restoreAllMocks();
  });

  it('visionClient: locks gemini-3.1-flash-lite, keeps BYOK session-only, tracks AI_RAW -> USER_EDITED, and provides 3 demo presets', async () => {
    expect(GEMINI_VISION_MODEL).toBe('gemini-3.1-flash-lite');
    expect(WORKER_PROXY_TIMEOUT_MS).toBe(12_000);

    setSessionByokKey('test-secret-key-123');
    expect(getSessionByokKey()).toBe('test-secret-key-123');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Worker fails -> falls back to session BYOK -> succeeds
    let calls = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      calls += 1;
      const u = String(url);
      if (u.includes('/api/extract')) {
        return new Response('down', { status: 503 });
      }
      expect(u).toContain(GEMINI_VISION_MODEL);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      utility: 'LESCO',
                      referenceNumber: '۱۲۳۴۵۶۷۸۹۰۱۲۳۴',
                      billedUnits: 185,
                      confidence: 0.91
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await extractBillWithWorkerProxyFallback({
      imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]),
      workerEndpoint: 'https://worker.example.dev'
    });
    expect(calls).toBe(2);
    expect(res.ok).toBe(true);
    expect(res.source).toBe('byok_vision');
    expect(res.mode).toBe('BYOK_SESSION');
    expect(res.model).toBe(GEMINI_VISION_MODEL);
    expect(res.fieldAudit?.billedUnits?.source).toBe('AI_RAW');
    expect(res.fieldAudit?.billedUnits?.aiRawValue).toBe(185);
    expect(res.fieldAudit?.billedUnits?.confidence).toBe(0.91);

    const editedAudit = applyUserFieldEdit(res.fieldAudit ?? {}, 'billedUnits', 192, '2026-06-15T10:00:00Z');
    expect(editedAudit.billedUnits?.source).toBe('USER_EDITED');
    expect(editedAudit.billedUnits?.value).toBe(192);
    expect(editedAudit.billedUnits?.aiRawValue).toBe(185);
    expect(editedAudit.billedUnits?.confidence).toBe(1);

    // 3 Offline Demo Presets
    expect(OFFLINE_DEMO_PRESETS).toHaveLength(3);
    const iesco = loadOfflineDemoPreset('iesco_overbill');
    const lesco = loadOfflineDemoPreset('lesco_fair_match');
    const ke = loadOfflineDemoPreset('ke_anomaly');
    expect(iesco.extracted?.utility).toBe('IESCO');
    expect(lesco.extracted?.utility).toBe('LESCO');
    expect(ke.extracted?.utility).toBe('KE');
    expect(iesco.mode).toBe('ZERO_AI_OFFLINE');
  });

  it('weather: has 12 Pakistani cities, 6h cache, 8s timeout, and heatwaveAlert rules', async () => {
    expect(PAKISTAN_CITIES).toHaveLength(12);
    expect(WEATHER_FETCH_TIMEOUT_MS).toBe(8_000);
    expect(WEATHER_CACHE_TTL_MS).toBe(6 * 60 * 60 * 1000);

    let fetchCount = 0;
    globalThis.fetch = vi.fn(async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({
          daily: {
            temperature_2m_max: [42, 40, 39, 38, 37],
            temperature_2m_min: [30, 29, 28, 27, 26]
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const first = await fetchCityWeatherProfile('lahore', '2026-06-01', 10);
    const second = await fetchCityWeatherProfile('lahore', '2026-06-01', 10);
    expect(first.source).toBe('open_meteo_live');
    expect(second.source).toBe('open_meteo_live');
    expect(fetchCount).toBe(1); // 6h cache hit

    expect(detectHeatwaveAlert([35, 40.5, 36], 33).active).toBe(true);
    expect(detectHeatwaveAlert([38.2, 38.0, 38.5, 34], 35).active).toBe(true);
    expect(detectHeatwaveAlert([34, 34, 34, 34, 34], 30).active).toBe(true);
    expect(detectHeatwaveAlert([31, 31, 31, 31, 31], 30).active).toBe(false);
  });

  it('speech: triggers vibrate + toast fallback when unsupported and uses 0.92/0.96 rates when supported', () => {
    expect(URDU_SPEECH_RATE).toBe(0.92);
    expect(ENGLISH_SPEECH_RATE).toBe(0.96);

    const vibrateSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrateSpy
    });

    const toastMessages: string[] = [];
    const spoke = speakAloud('ٹیسٹ', 'ur-PK', {
      onFallbackToast: (msg) => toastMessages.push(msg)
    });
    expect(spoke).toBe(false);
    expect(vibrateSpy).toHaveBeenCalled();
    expect(toastMessages[0]).toContain('اس براؤزر میں');

    const errors: string[] = [];
    const ends: number[] = [];
    const stop = startVoiceNumberCapture({
      lang: 'en-US',
      onResult: () => {},
      onError: (m) => errors.push(m),
      onEnd: () => ends.push(1)
    });
    stop();
    expect(errors[0]).toContain('not supported');
    expect(ends).toHaveLength(1);
  });

  it('photoStamper: throws typed PhotoStampError on spoofed SVG/PDF/oversized and revokes objectURL in finally', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(() => assertValidMeterPhotoBytes(svg)).toThrow(PhotoStampError);
    try {
      assertValidMeterPhotoBytes(svg);
    } catch (e) {
      expect((e as PhotoStampError).code).toBe('SPOOFED_SVG');
    }

    const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj');
    try {
      assertValidMeterPhotoBytes(pdf);
    } catch (e) {
      expect((e as PhotoStampError).code).toBe('SPOOFED_PDF');
    }

    const oversized = new Uint8Array(MAX_METER_PHOTO_BYTES + 1);
    oversized.set([0xff, 0xd8, 0xff, 0xe0], 0);
    try {
      assertValidMeterPhotoBytes(oversized);
    } catch (e) {
      expect((e as PhotoStampError).code).toBe('OVERSIZED_FILE');
    }

    const webp = new Uint8Array(16);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
    expect(verifyImageMagicBytes(webp)).toBe('image/webp');

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const closeBitmapSpy = vi.fn();
    (globalThis as Record<string, unknown>).createImageBitmap = vi.fn().mockResolvedValue({
      width: 800,
      height: 600,
      close: closeBitmapSpy
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '#000',
      font: '12px monospace',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn()
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const proof = await stampWallMeterPhoto({
      fileBytes: jpeg,
      referenceNumber: '14231100458912',
      readingKwh: 4321,
      utilityCode: 'LESCO'
    });
    expect(proof.rawSha256).toBe(proof.sha256Hex);
    expect(proof.stampedSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(closeBitmapSpy).toHaveBeenCalledTimes(1);

    // Fallback Image path: URL.revokeObjectURL is guaranteed in finally even when decode fails
    delete (globalThis as Record<string, unknown>).createImageBitmap;
    const origImage = globalThis.Image;
    globalThis.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    } as unknown as typeof Image;
    try {
      await expect(
        stampWallMeterPhoto({
          fileBytes: jpeg,
          referenceNumber: '14231100458912',
          readingKwh: 4321,
          utilityCode: 'LESCO'
        })
      ).rejects.toThrow(PhotoStampError);
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-url');
    } finally {
      globalThis.Image = origImage;
    }
  });

  it('vault: preserves CCMS escalation fields and computes UTC-safe 14-day Mohtasib countdown', async () => {
    expect(CCMS_MOHTASIB_WINDOW_DAYS).toBe(14);
    const vault = createVaultService(createMemoryVaultAdapter());
    const input = BILL_PRESETS[0]!.input;
    const audit = runHaqGuardAudit(input, { humanApproved: true });

    await vault.saveApprovedCaseIdempotently({
      audit,
      input,
      nowIso: '2026-06-01T00:00:00Z'
    });
    const logged = await vault.logCcmsFiling(audit.sealCode, {
      ccmsFiledAt: '2026-06-01T00:00:00Z',
      ccmsReferenceNo: 'CCMS-2026-99881',
      diaryNo: 'DIARY-771'
    });
    expect(logged?.ccmsReferenceNo).toBe('CCMS-2026-99881');
    expect(logged?.diaryNo).toBe('DIARY-771');
    expect(logged?.escalationStatus).toBe('CCMS_PENDING');

    // Day 13 -> still pending
    const day13 = getEscalationCountdown(logged!, Date.parse('2026-06-14T23:59:59Z'));
    expect(day13.isEligible).toBe(false);
    expect(day13.daysElapsed).toBe(13);
    expect(day13.daysRemaining).toBe(1);
    expect(day13.status).toBe('CCMS_PENDING');

    // Day 14 -> Mohtasib eligible
    const day14 = getEscalationCountdown(logged!, Date.parse('2026-06-15T00:00:00Z'));
    expect(day14.isEligible).toBe(true);
    expect(day14.daysElapsed).toBe(14);
    expect(day14.daysRemaining).toBe(0);
    expect(day14.status).toBe('MOHTASIB_ELIGIBLE');
    expect(day14.eligibleAtIso).toBe('2026-06-15T00:00:00.000Z');

    // Backup round-trip preserves escalation fields
    const backup = await vault.exportBackupJson('2026-06-15T01:00:00Z');
    await vault.clearAndWipeAll();
    await vault.importBackupJson(backup);
    const restored = (await vault.listCases())[0]!;
    expect(restored.ccmsFiledAt).toBe('2026-06-01T00:00:00Z');
    expect(restored.ccmsReferenceNo).toBe('CCMS-2026-99881');
    expect(restored.diaryNo).toBe('DIARY-771');
  });

  it('R1 & R2 & R5: verifies _headers CSP/security headers, visionClient 503 fallback, Open-Meteo 1..16 clamping/null fallback/no-cache, and ur-PK -> ur -> en-US speech fallback', async () => {
    // 1) apps/web/public/_headers security headers & CSP
    const here = dirname(fileURLToPath(import.meta.url));
    const headersFile = readFileSync(resolve(here, '../../public/_headers'), 'utf8');
    expect(headersFile).toContain('X-Content-Type-Options: nosniff');
    expect(headersFile).toContain('Referrer-Policy: no-referrer');
    expect(headersFile).toContain('X-Frame-Options: SAMEORIGIN');
    expect(headersFile).toContain(
      'Permissions-Policy: camera=(self), microphone=(self), geolocation=(), payment=()'
    );
    expect(headersFile).toContain('Content-Security-Policy:');
    expect(headersFile).toContain('https://fonts.googleapis.com');
    expect(headersFile).toContain('https://fonts.gstatic.com');
    expect(headersFile).toContain('https://generativelanguage.googleapis.com');
    expect(headersFile).toContain('https://api.open-meteo.com');
    expect(headersFile).toContain('https://*.haqguard.pages.dev');
    expect(headersFile).toContain('https://*.workers.dev');
    expect(headersFile).toContain('/sw.js');
    expect(headersFile).toContain('Cache-Control: no-cache');

    // 2) visionClient 503 SERVER_KEY_UNCONFIGURED fallback without BYOK key
    clearSessionByokKey();
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: false,
          error: 'SERVER_KEY_UNCONFIGURED',
          fallback: 'BYOK_OR_MANUAL',
          fallbackMode: 'manual'
        }),
        { status: 503, headers: { 'content-type': 'application/json' } }
      )
    ) as unknown as typeof fetch;
    const outcome503 = await extractBillViaOptionalVision({
      imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]),
      workerEndpoint: 'https://worker.example.dev'
    });
    expect(outcome503.ok).toBe(false);
    expect(outcome503.source).toBe('manual_fallback');
    expect(outcome503.mode).toBe('ZERO_AI_OFFLINE');
    expect(outcome503.messageEn).toContain('SERVER_KEY_UNCONFIGURED');

    // 3) weather.ts: forecast_days clamped 1..16, cache: 'no-store', mean null fallback to (max+min)/2
    const seenRequests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenRequests.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          daily: {
            temperature_2m_mean: [null, 35.0, null],
            temperature_2m_max: [40, 41, 42],
            temperature_2m_min: [30, 29, 28]
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const clamped30 = await fetchCityWeatherProfile('lahore', '2026-06-01', 30, true);
    expect(clamped30.source).toBe('open_meteo_live');
    expect(clamped30.dailyAvgTempC[0]).toBe(35); // (40+30)/2
    expect(clamped30.dailyAvgTempC[1]).toBe(35);
    expect(clamped30.dailyAvgTempC[2]).toBe(35); // (42+28)/2
    expect(seenRequests[0]?.url).toContain('forecast_days=16');
    expect(seenRequests[0]?.url).toContain('timezone=Asia%2FKarachi');
    expect(seenRequests[0]?.url).toContain('temperature_2m_mean');
    expect(seenRequests[0]?.init?.cache).toBe('no-store');

    await fetchCityWeatherProfile('karachi', '2026-06-01', 5, true);
    expect(seenRequests[1]?.url).toContain('forecast_days=5');

    // All-null Open-Meteo payload falls back to offline_seasonal_fallback and is NOT cached as open_meteo_live
    clearWeatherCache();
    let nullCalls = 0;
    globalThis.fetch = vi.fn(async () => {
      nullCalls += 1;
      return new Response(
        JSON.stringify({
          daily: {
            temperature_2m_mean: [null, null],
            temperature_2m_max: [null, null],
            temperature_2m_min: [null, null]
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const nullRes1 = await fetchCityWeatherProfile('lahore', '2026-06-01', 30);
    const nullRes2 = await fetchCityWeatherProfile('lahore', '2026-06-01', 30);
    expect(nullRes1.source).toBe('offline_seasonal_fallback');
    expect(nullRes2.source).toBe('offline_seasonal_fallback');
    expect(nullCalls).toBe(2); // Must NOT cache fallback response

    // 4) speech.ts: selectVoiceWithFallback ur-PK -> ur -> en-US & startVoiceNumberCapture retry chain
    const mkVoice = (lang: string) => ({ lang, name: lang }) as SpeechSynthesisVoice;
    expect(selectVoiceWithFallback([mkVoice('ur-PK'), mkVoice('en-US')], 'ur-PK').effectiveLang).toBe(
      'ur-PK'
    );
    expect(selectVoiceWithFallback([mkVoice('ur'), mkVoice('en-US')], 'ur-PK').effectiveLang).toBe(
      'ur'
    );
    expect(selectVoiceWithFallback([mkVoice('en-US')], 'ur-PK').effectiveLang).toBe('en-US');

    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    const origRec = win.SpeechRecognition;
    const origWebkit = win.webkitSpeechRecognition;
    try {
      delete win.webkitSpeechRecognition;
      const attemptLangs: string[] = [];
      const instances: Array<{
        lang: string;
        onresult: ((e: unknown) => void) | null;
        onerror: ((e: { error: string }) => void) | null;
        onend: (() => void) | null;
      }> = [];

      win.SpeechRecognition = class {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: { error: string }) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          attemptLangs.push(this.lang);
          instances.push(this);
          if (this.lang === 'ur-PK' || this.lang === 'ur') {
            this.onerror?.({ error: 'language-not-supported' });
            return;
          }
          this.onresult?.({
            results: {
              length: 1,
              0: { length: 1, 0: { transcript: 'two hundred and eight' } }
            }
          });
          this.onend?.();
        }
        stop() {}
      };

      const captured: Array<{ transcript: string; parsed: number | null }> = [];
      const errors: string[] = [];
      let endCount = 0;

      startVoiceNumberCapture({
        lang: 'ur-PK',
        onResult: (transcript, parsed) => captured.push({ transcript, parsed }),
        onError: (msg) => errors.push(msg),
        onEnd: () => {
          endCount += 1;
        }
      });

      expect(attemptLangs).toEqual(['ur-PK', 'ur', 'en-US']);
      expect(errors).toHaveLength(0);
      expect(endCount).toBe(1);
      expect(captured).toEqual([{ transcript: 'two hundred and eight', parsed: 208 }]);
      // Intermediate failed instances had handlers detached so late onend cannot fire extra onEnd
      expect(instances[0]?.onend).toBeNull();
      expect(instances[1]?.onend).toBeNull();
    } finally {
      win.SpeechRecognition = origRec;
      win.webkitSpeechRecognition = origWebkit;
    }
  });
});
