import { useLanguage } from '../../i18n';
import { useAuth } from '../auth/AuthProvider';
import { updateStudentLanguage } from '../../lib/api';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';

export function LanguageSelector() {
  const { language, setLanguage, t } = useLanguage();
  const { session } = useAuth();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);

  const changeLanguage = async (nextLanguage: 'en' | 'or') => {
    setLanguage(nextLanguage);
    setError(null);
    if (session && session.user.app_metadata.role !== 'teacher' && location.pathname !== '/onboarding') {
      try {
        await updateStudentLanguage(nextLanguage);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Your language preference is saved on this device but not on the server.');
      }
    }
  };

  return (
    <span className="language-control">
      <select
        className="language-select"
        aria-label={t('languageLabel')}
        value={language}
        onChange={(event) => {
          const selected = event.currentTarget.value;
          if (selected === 'en' || selected === 'or') void changeLanguage(selected);
        }}
      >
        <option value="en">{t('english')}</option>
        <option value="or">{t('odia')}</option>
        <option value="kui" disabled>{t('kuiLimited')}</option>
      </select>
      {error && <span className="language-error" role="status" title={error}>{t('languageSyncFailed')}</span>}
    </span>
  );
}
