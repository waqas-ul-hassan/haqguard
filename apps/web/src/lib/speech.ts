import { parseSpokenUrduNumber } from '@haqguard/core';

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

export function startVoiceNumberCapture(params: {
  lang: 'ur-PK' | 'en-US';
  onResult: (transcript: string, parsedValue: number | null) => void;
  onError: (message: string) => void;
  onEnd?: () => void;
}): () => void {
  if (typeof window === 'undefined') {
    params.onError('Speech recognition unavailable outside browser.');
    return () => {};
  }

  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) {
    params.onError('Voice input is not supported in this browser; type digits directly.');
    return () => {};
  }

  const recognition = new Ctor();
  recognition.lang = params.lang;
  recognition.interimResults = false;
  recognition.maxAlternatives = 2;

  recognition.onresult = (event) => {
    const firstResult = event.results[0];
    const transcript = firstResult?.[0]?.transcript ?? '';
    const parsed = parseSpokenUrduNumber(transcript);
    params.onResult(transcript, parsed);
  };

  recognition.onerror = (event) => {
    params.onError(event.error || 'Voice capture failed');
  };

  recognition.onend = () => {
    params.onEnd?.();
  };

  recognition.start();
  return () => {
    try {
      recognition.stop();
    } catch {
      // Ignore cleanup stop errors
    }
  };
}

export function speakAloud(text: string, lang: 'ur-PK' | 'en-US'): boolean {
  if (!isSpeechSynthesisSupported()) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}
