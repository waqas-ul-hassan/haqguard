import { parseSpokenUrduNumber } from '@haqguard/core';

export const URDU_SPEECH_RATE = 0.92;
export const ENGLISH_SPEECH_RATE = 0.96;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface SpeechFallbackOptions {
  onFallbackToast?: (message: string) => void;
}

export function isVoiceRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function playDualToneChime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext || win.webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [523.25, 659.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.08, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.15);
    });
    setTimeout(() => {
      try {
        void ctx.close();
      } catch {
        // Ignore AudioContext close failures
      }
    }, 400);
    return true;
  } catch {
    return false;
  }
}

export function triggerSpeechUnsupportedFallback(
  lang: 'ur-PK' | 'en-US',
  kind: 'recognition' | 'synthesis',
  onToast?: (message: string) => void
): string {
  const isUr = lang === 'ur-PK';
  const message =
    kind === 'recognition'
      ? isUr
        ? 'اس براؤزر میں آواز سے اندراج دستیاب نہیں — نیچے ہندسے ٹائپ کریں۔'
        : 'Voice input is not supported in this browser; please type digits directly.'
      : isUr
        ? 'اس براؤزر میں آواز سے پڑھنے کی سہولت دستیاب نہیں — مکمل نتیجہ اسکرین پر موجود ہے۔'
        : 'Read-aloud voice synthesis is unavailable in this browser; your audit verdict is shown on screen.';

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([35, 25, 35]);
    } catch {
      // Ignore vibration permission errors
    }
  }

  playDualToneChime();
  onToast?.(message);

  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent('haqguard:speech-fallback', {
          detail: { lang, kind, message }
        })
      );
    } catch {
      // Ignore event dispatch errors
    }
  }

  return message;
}

export type SpeechFallbackLang = 'ur-PK' | 'ur' | 'en-US';

export interface VoiceFallbackSelection {
  voice: SpeechSynthesisVoice | undefined;
  effectiveLang: SpeechFallbackLang;
}

export function selectVoiceWithFallback(
  voices: SpeechSynthesisVoice[],
  lang: 'ur-PK' | 'en-US'
): VoiceFallbackSelection {
  if (voices.length === 0) {
    return {
      voice: undefined,
      effectiveLang: lang
    };
  }

  if (lang === 'ur-PK') {
    const exactUrPk = voices.find((v) => v.lang.toLowerCase() === 'ur-pk');
    if (exactUrPk) {
      return { voice: exactUrPk, effectiveLang: 'ur-PK' };
    }

    const urGeneric = voices.find((v) => {
      const lower = v.lang.toLowerCase();
      return lower === 'ur' || lower.startsWith('ur-') || lower.startsWith('ur_');
    });
    if (urGeneric) {
      return { voice: urGeneric, effectiveLang: 'ur' };
    }

    const enFallback =
      voices.find((v) => v.lang.toLowerCase() === 'en-us') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    return { voice: enFallback, effectiveLang: 'en-US' };
  }

  const exactEnUs = voices.find((v) => v.lang.toLowerCase() === 'en-us');
  if (exactEnUs) {
    return { voice: exactEnUs, effectiveLang: 'en-US' };
  }
  const enGeneric = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
  return { voice: enGeneric, effectiveLang: 'en-US' };
}

function loadVoicesAsync(synth: SpeechSynthesis, timeoutMs = 250): Promise<SpeechSynthesisVoice[]> {
  const immediate = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
  if (immediate.length > 0) {
    return Promise.resolve(immediate);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      }
      resolve(typeof synth.getVoices === 'function' ? synth.getVoices() : []);
    };
    const onVoicesChanged = () => finish();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged);
    }
    setTimeout(finish, timeoutMs);
  });
}

export function startVoiceNumberCapture(params: {
  lang: 'ur-PK' | 'en-US';
  onResult: (transcript: string, parsedValue: number | null) => void;
  onError: (message: string) => void;
  onEnd?: () => void;
}): () => void {
  const isUr = params.lang === 'ur-PK';
  if (typeof window === 'undefined') {
    triggerSpeechUnsupportedFallback(params.lang, 'recognition', params.onError);
    params.onEnd?.();
    return () => {};
  }

  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) {
    triggerSpeechUnsupportedFallback(params.lang, 'recognition', params.onError);
    params.onEnd?.();
    return () => {};
  }

  const langChain: SpeechFallbackLang[] = isUr ? ['ur-PK', 'ur', 'en-US'] : ['en-US'];
  let activeRecognition: SpeechRecognitionInstance | null = null;
  let ended = false;

  const finish = () => {
    if (ended) return;
    ended = true;
    params.onEnd?.();
  };

  const detachHandlers = (rec: SpeechRecognitionInstance) => {
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
  };

  const startAttempt = (attemptIdx: number) => {
    if (ended) return;
    const attemptLang = langChain[attemptIdx]!;
    const recognition = new Ctor();
    activeRecognition = recognition;
    recognition.lang = attemptLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;

    recognition.onresult = (event) => {
      const firstResult = event.results[0];
      let bestTranscript = firstResult?.[0]?.transcript ?? '';
      let parsed = parseSpokenUrduNumber(bestTranscript);
      if (parsed === null && firstResult) {
        for (let i = 1; i < firstResult.length; i += 1) {
          const alt = firstResult[i]?.transcript ?? '';
          const altParsed = parseSpokenUrduNumber(alt);
          if (altParsed !== null) {
            bestTranscript = alt;
            parsed = altParsed;
            break;
          }
        }
      }
      params.onResult(bestTranscript, parsed);
    };

    recognition.onerror = (event) => {
      if (event.error === 'language-not-supported' && attemptIdx + 1 < langChain.length) {
        detachHandlers(recognition);
        startAttempt(attemptIdx + 1);
        return;
      }
      params.onError(
        event.error ||
          (isUr ? 'آواز ریکارڈ نہیں ہو سکی؛ ہندسے ٹائپ کریں۔' : 'Voice capture failed; please type digits.')
      );
      finish();
    };

    recognition.onend = () => {
      finish();
    };

    recognition.start();
  };

  try {
    startAttempt(0);
    return () => {
      try {
        activeRecognition?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
      finish();
    };
  } catch {
    triggerSpeechUnsupportedFallback(params.lang, 'recognition', params.onError);
    finish();
    return () => {};
  }
}

export function speakAloud(
  text: string,
  lang: 'ur-PK' | 'en-US',
  options?: SpeechFallbackOptions
): boolean {
  if (!isSpeechSynthesisSupported()) {
    triggerSpeechUnsupportedFallback(lang, 'synthesis', options?.onFallbackToast);
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const resolved = selectVoiceWithFallback(voices, lang);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = resolved.effectiveLang;
    utterance.rate = lang === 'ur-PK' ? URDU_SPEECH_RATE : ENGLISH_SPEECH_RATE;

    if (resolved.voice) {
      utterance.voice = resolved.voice;
    } else if (voices.length === 0 && typeof synth.addEventListener === 'function') {
      // Warm voices asynchronously for future utterances without delaying this speak() call
      void loadVoicesAsync(synth);
    }
    synth.speak(utterance);
    return true;
  } catch {
    triggerSpeechUnsupportedFallback(lang, 'synthesis', options?.onFallbackToast);
    return false;
  }
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}
