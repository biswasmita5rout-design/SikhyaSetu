import { describe, expect, it } from 'vitest';
import {
  createSpeechRecognition,
  speechRecognitionFailure,
  speechRecognitionLanguage,
  type SpeechRecognitionLike,
} from './speechRecognition';
import { findSpeechVoice, speechSynthesisLanguage } from './speechSynthesis';

describe('browser speech recognition', () => {
  it.each([
    ['en', 'en-IN'],
    ['or', 'or-IN'],
  ] as const)('configures %s recognition for %s', (language, expectedLocale) => {
    class RecognitionStub implements SpeechRecognitionLike {
      lang = '';
      continuous = true;
      interimResults = true;
      maxAlternatives = 0;
      onresult: SpeechRecognitionLike['onresult'] = null;
      onerror: SpeechRecognitionLike['onerror'] = null;
      onend: SpeechRecognitionLike['onend'] = null;
      start() {}
      stop() {}
      abort() {}
    }
    const host = { webkitSpeechRecognition: RecognitionStub };

    const result = createSpeechRecognition(language, host);

    expect(result).toBeInstanceOf(RecognitionStub);
    expect(result?.lang).toBe(expectedLocale);
    expect(result?.continuous).toBe(false);
    expect(result?.interimResults).toBe(false);
    expect(result?.maxAlternatives).toBe(1);
  });

  it('reports unsupported browsers without constructing a recognizer', () => {
    expect(createSpeechRecognition('en', {})).toBeUndefined();
  });

  it.each([
    ['not-allowed', 'permission-denied'],
    ['no-speech', 'no-speech'],
    ['audio-capture', 'microphone-unavailable'],
    ['network', 'network'],
    ['language-not-supported', 'language-unsupported'],
    ['other-error', 'unknown'],
  ] as const)('maps the browser error %s to %s', (error, expected) => {
    expect(speechRecognitionFailure(error)).toBe(expected);
  });

  it.each([
    ['en', 'en-IN'],
    ['or', 'or-IN'],
  ] as const)('uses the %s locale for recognition and synthesis', (language, locale) => {
    expect(speechRecognitionLanguage(language)).toBe(locale);
    expect(speechSynthesisLanguage(language)).toBe(locale);
  });
});

describe('language-matched system voices', () => {
  const voice = (lang: string) => ({ lang }) as SpeechSynthesisVoice;

  it('selects an exact Odia voice before using an Indian-language fallback', () => {
    const voices = [voice('hi-IN'), voice('or-IN'), voice('en-US')];

    expect(findSpeechVoice(voices, 'or')?.lang).toBe('or-IN');
    expect(findSpeechVoice([voice('hi-IN'), voice('en-IN')], 'or')?.lang).toBe('hi-IN');
  });

  it('allows an installed English voice when en-IN is unavailable', () => {
    expect(findSpeechVoice([voice('en-GB'), voice('hi-IN')], 'en')?.lang).toBe('en-GB');
  });
});
