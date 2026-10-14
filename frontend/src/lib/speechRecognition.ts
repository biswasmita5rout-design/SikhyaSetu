import type { Language } from '../types';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike extends ArrayLike<SpeechRecognitionAlternativeLike> {
  isFinal: boolean;
}

export interface SpeechRecognitionResultEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
  resultIndex: number;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface SpeechRecognitionConstructor {
  new(): SpeechRecognitionLike;
}

export interface SpeechRecognitionHost {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

declare global {
  interface Window extends SpeechRecognitionHost {}
}

export type SpeechRecognitionFailure =
  | 'permission-denied'
  | 'no-speech'
  | 'microphone-unavailable'
  | 'network'
  | 'language-unsupported'
  | 'unknown';

export function speechRecognitionLanguage(language: Language): string {
  return language === 'or' ? 'or-IN' : 'en-IN';
}

export function createSpeechRecognition(
  language: Language,
  host?: SpeechRecognitionHost,
): SpeechRecognitionLike | undefined {
  const browser = host ?? (typeof window === 'undefined' ? undefined : window);
  const Constructor = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  if (!Constructor) return undefined;

  const recognition = new Constructor();
  recognition.lang = speechRecognitionLanguage(language);
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  return recognition;
}

export function speechRecognitionFailure(error: string): SpeechRecognitionFailure {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'permission-denied';
    case 'no-speech':
      return 'no-speech';
    case 'audio-capture':
      return 'microphone-unavailable';
    case 'network':
      return 'network';
    case 'language-not-supported':
      return 'language-unsupported';
    default:
      return 'unknown';
  }
}
