import { Volume2 } from 'lucide-react';
import { useState } from 'react';
import type { Language } from '../../types';
import { useLanguage } from '../../i18n';
import { speakWithSystemVoice } from '../../lib/speechSynthesis';

interface LearningCompanionProps {
  message?: string;
  language?: Language;
  compact?: boolean;
  userWaving?: boolean;
}

export function LearningCompanion({ message, language = 'or', compact = false, userWaving = false }: LearningCompanionProps) {
  const { t } = useLanguage();
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const greeting = message ?? (language === 'or' ? 'ଆସ, ଆଜି ଏକ ନୂଆ ଜିନିଷ ଶିଖିବା!' : "Hi! Let's explore something new together.");

  return (
    <div className={`companion ${compact ? 'companion-compact' : ''} ${speaking ? 'companion-speaking' : ''} ${userWaving ? 'companion-user-waved' : ''}`}>
      <div className="companion-orbit" aria-hidden="true">
        <svg viewBox="0 0 180 180" role="img" aria-label={t('avatarDescription')}>
          <defs>
            <linearGradient id="botShell" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d9c8ff" />
              <stop offset="100%" stopColor="#7c5cff" />
            </linearGradient>
            <linearGradient id="botFace" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#182344" />
              <stop offset="100%" stopColor="#111a32" />
            </linearGradient>
          </defs>
          <ellipse cx="90" cy="158" rx="48" ry="10" fill="#0a0d20" opacity=".55" />
          <path d="M90 14v13" stroke="#70e7ff" strokeWidth="5" strokeLinecap="round" />
          <circle cx="90" cy="11" r="7" fill="#6ee7ff" className="companion-light" />
          <rect x="27" y="42" width="126" height="99" rx="42" fill="url(#botShell)" />
          <rect x="38" y="51" width="104" height="77" rx="33" fill="url(#botFace)" />
          <path className="companion-hand companion-hand-left" d="M27 78H16a12 12 0 0 0 0 24h12" fill="#9e8aff" />
          <path className="companion-hand companion-hand-right" d="M153 78h11a12 12 0 0 1 0 24h-12" fill="#9e8aff" />
          <ellipse cx="70" cy="84" rx="8" ry="11" fill="#63e7ff" className="companion-eye" />
          <ellipse cx="110" cy="84" rx="8" ry="11" fill="#63e7ff" className="companion-eye" />
          <path d="M76 105q14 13 28 0" fill="none" stroke="#a998ff" strokeWidth="4" strokeLinecap="round" />
          <path d="M61 139l-8 14" stroke="#b7a7ff" strokeWidth="9" strokeLinecap="round" />
          <path d="M119 139l8 14" stroke="#b7a7ff" strokeWidth="9" strokeLinecap="round" />
          <circle cx="51" cy="115" r="5" fill="#fa8eb2" opacity=".7" />
          <circle cx="129" cy="115" r="5" fill="#fa8eb2" opacity=".7" />
        </svg>
      </div>
      <div className="companion-message">
        <div className="companion-label">{language === 'or' ? 'ମିତ୍ର · MITRA' : 'MITRA'} <span>{t('learningBuddy')}</span></div>
        <p>{greeting}</p>
      </div>
      <button
        className="voice-button"
        aria-label={t('speakGreeting')}
        title={t('speakWithDeviceVoice')}
        onClick={() => {
          const playback = speakWithSystemVoice(greeting, language, () => setSpeaking(false), () => {
            setVoiceNotice(t('speechPlaybackFailed'));
          });
          setSpeaking(playback.started);
          setVoiceNotice(playback.started && !playback.matchingVoiceAvailable
            ? t('odiaVoiceFallback')
            : !playback.started
              ? playback.reason === 'voice-unavailable'
                ? language === 'or' ? t('odiaVoiceUnavailable') : t('englishVoiceUnavailable')
                : t('speechUnsupported')
              : t('matchingVoiceInstalled'));
        }}
      >
        <Volume2 size={17} />
      </button>
      {voiceNotice && <span role="status" className="companion-voice-notice">{voiceNotice}</span>}
    </div>
  );
}
