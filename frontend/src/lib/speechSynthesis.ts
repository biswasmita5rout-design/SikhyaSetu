import type { Language } from '../types';

export interface SpeechPlaybackResult {
  started: boolean;
  matchingVoiceAvailable: boolean;
  reason?: 'unsupported' | 'voice-unavailable';
}

export function speechSynthesisLanguage(language: Language): string {
  return language === 'or' ? 'or-IN' : 'en-IN';
}

export function findSpeechVoice(voices: readonly SpeechSynthesisVoice[], language: Language): SpeechSynthesisVoice | undefined {
  const targetLanguage = speechSynthesisLanguage(language).toLowerCase();
  return voices.find((voice) => voice.lang.toLowerCase() === targetLanguage)
    ?? (language === 'en'
      ? voices.find((voice) => voice.lang.toLowerCase().startsWith('en-'))
      : voices.find((voice) => ['hi-', 'bn-', 'te-', 'ta-'].some((prefix) => voice.lang.toLowerCase().startsWith(prefix))));
}

export function speakWithSystemVoice(
  text: string,
  language: Language,
  onEnd?: () => void,
  onError?: () => void,
): SpeechPlaybackResult {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { started: false, matchingVoiceAvailable: false, reason: 'unsupported' };
  }

  const voice = findSpeechVoice(window.speechSynthesis.getVoices(), language);

  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = speechSynthesisLanguage(language);
  if (voice) speech.voice = voice;
  speech.rate = 0.9;
  speech.pitch = 1.08;
  speech.onend = () => onEnd?.();
  speech.onerror = () => {
    onEnd?.();
    onError?.();
  };
  window.speechSynthesis.speak(speech);
  return { started: true, matchingVoiceAvailable: voice?.lang.toLowerCase() === speechSynthesisLanguage(language).toLowerCase() };
}

export function toggleSystemSpeech(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  else window.speechSynthesis.pause();
  return window.speechSynthesis.paused;
}

export function stopSystemSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}
