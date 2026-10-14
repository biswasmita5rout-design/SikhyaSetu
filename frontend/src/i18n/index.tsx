import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { useAuth } from '../components/auth/AuthProvider';
import en from './en';
import or from './or';
import type { Language } from '../types';

type TranslationKey = keyof typeof en;
interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);
const GUEST_LANGUAGE_KEY = 'sikhyasetu-language:guest';
const TOPIC_LABELS: Record<string, Record<Language, string>> = {
  fractions: { en: 'Fractions', or: 'ଭଗ୍ନାଂଶ' },
  force: { en: 'Force and Motion', or: 'ବଳ ଓ ଗତି' },
  'cell-structure': { en: 'Cell Structure', or: 'କୋଷର ଗଠନ' },
  biodiversity: { en: 'Biodiversity', or: 'ଜୀବବିବିଧତା' },
  gravitation: { en: 'Gravitation', or: 'ମାଧ୍ୟାକର୍ଷଣ' },
};
const EVENT_LABELS: Record<string, Record<Language, string>> = {
  profile_created: { en: 'Profile created', or: 'ପ୍ରୋଫାଇଲ୍ ସୃଷ୍ଟି' },
  agent_question: { en: 'Mitra question', or: 'ମିତ୍ରଙ୍କୁ ପ୍ରଶ୍ନ' },
  agent_answer: { en: 'Mitra practice answer', or: 'ମିତ୍ର ଅଭ୍ୟାସ ଉତ୍ତର' },
  assessment: { en: 'Assessment', or: 'ମୂଲ୍ୟାଙ୍କନ' },
  assessment_completed: { en: 'Assessment completed', or: 'ମୂଲ୍ୟାଙ୍କନ ସମାପ୍ତ' },
  offline_checkpoint: { en: 'Offline checkpoint', or: 'ଅଫ୍‌ଲାଇନ୍ ଅଗ୍ରଗତି' },
  save_progress: { en: 'Progress saved', or: 'ଅଗ୍ରଗତି ସଂରକ୍ଷିତ' },
};

export function LanguageProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const preferenceKey = session ? `sikhyasetu-language:${session.user.id}` : GUEST_LANGUAGE_KEY;
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem(GUEST_LANGUAGE_KEY);
    return saved === 'en' ? 'en' : 'or';
  });

  useEffect(() => {
    const saved = localStorage.getItem(preferenceKey);
    const inherited = session ? localStorage.getItem(GUEST_LANGUAGE_KEY) : null;
    setLanguageState(saved === 'or' || saved === 'en'
      ? saved
      : inherited === 'en' ? 'en' : 'or');
  }, [preferenceKey, session]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<LanguageContextValue>(() => ({
    language,
    setLanguage(nextLanguage) {
      setLanguageState(nextLanguage);
      localStorage.setItem(preferenceKey, nextLanguage);
    },
    t(key) {
      return language === 'or' ? or[key] : en[key];
    },
  }), [language, preferenceKey]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used within LanguageProvider');
  return context;
}

export function getTopicLabel(topicId: string, language: Language) {
  return TOPIC_LABELS[topicId]?.[language] ?? topicId;
}

export function getEventLabel(eventType: string, language: Language) {
  return EVENT_LABELS[eventType]?.[language] ?? eventType.replaceAll('_', ' ');
}
