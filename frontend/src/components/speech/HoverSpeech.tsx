import { useEffect, useRef } from 'react';
import { useLanguage } from '../../i18n';
import { synthesizeSpeech } from '../../lib/api';
import { playBase64Audio, stopBase64Audio, unlockAudio } from '../../lib/audio';
import { speakWithSystemVoice, stopSystemSpeech } from '../../lib/speechSynthesis';

const selector = 'a,button,h1,h2,h3,h4,h5,label,li,p,small,span,summary,input,textarea,article,section,.panel,.stat-card,.chat-message,.companion-message,.trace-item,.trace-disclaimer';

function readableText(element: Element) {
  if (element.closest('[data-speech-ignore="true"]')) return '';
  return (element.getAttribute('aria-label') ?? element.getAttribute('placeholder') ?? element.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

export function HoverSpeech() {
  const { language } = useLanguage();
  const timerRef = useRef<number | null>(null);
  const requestRef = useRef(0);
  const targetRef = useRef<Element | null>(null);

  useEffect(() => {
    const cancel = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
      requestRef.current += 1;
      stopBase64Audio();
      stopSystemSpeech();
    };
    const unlock = () => unlockAudio();
    const start = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest(selector) : null;
      if (!target) return;
      const text = readableText(target);
      if (!text || (targetRef.current && targetRef.current.contains(target))) return;
      cancel();
      targetRef.current = target;
      const request = requestRef.current;
      timerRef.current = window.setTimeout(async () => {
        if (request !== requestRef.current || targetRef.current !== target) return;
        if (language === 'or') {
          try {
            const audio = await synthesizeSpeech(text, language);
            if (request !== requestRef.current || targetRef.current !== target) return;
            const playback = playBase64Audio(audio.audio_base64, audio.mime_type, undefined, () => {
              if (request === requestRef.current && targetRef.current === target) speakWithSystemVoice(text, language);
            });
            if (!playback && request === requestRef.current) speakWithSystemVoice(text, language);
            return;
          } catch {
            if (request !== requestRef.current || targetRef.current !== target) return;
            speakWithSystemVoice(text, language);
            return;
          }
        }
        speakWithSystemVoice(text, language);
      }, 500);
    };
    const stop = (event: Event) => {
      const related = event instanceof MouseEvent && event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (!targetRef.current || (related && targetRef.current.contains(related))) return;
      targetRef.current = null;
      cancel();
    };
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('keydown', unlock, { passive: true });
    document.addEventListener('pointerover', start);
    document.addEventListener('pointerout', stop);
    return () => {
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
      document.removeEventListener('pointerover', start);
      document.removeEventListener('pointerout', stop);
      cancel();
    };
  }, [language]);

  return null;
}
