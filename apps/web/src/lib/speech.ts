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

function selectVoiceForLang(
  voices: SpeechSynthesisVoice[],
  lang: 'ur-PK' | 'en-US'
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;
  const prefix = lang.slice(0, 2).toLowerCase();
  return voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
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

  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    params.onEnd?.();
  };

  try {
    const recognition = new Ctor();
    recognition.lang = params.lang;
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
      params.onError(
        event.error ||
          (isUr ? 'آواز ریکارڈ نہیں ہو سکی؛ ہندسے ٹائپ کریں۔' : 'Voice capture failed; please type digits.')
      );
    };

    recognition.onend = () => {
      finish();
    };

    recognition.start();
    return () => {
      try {
        recognition.stop();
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
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = lang === 'ur-PK' ? URDU_SPEECH_RATE : ENGLISH_SPEECH_RATE;

    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const matched = selectVoiceForLang(voices, lang);
    if (matched) {
      utterance.voice = matched;
    } else if (typeof synth.addEventListener === 'function') {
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
