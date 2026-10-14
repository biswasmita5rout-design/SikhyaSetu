import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { useLanguage } from '../../i18n';

export function SignOutButton() {
  const { signOut } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('signOut'));
    }
  };

  return (
    <>
      <button type="button" className="sidebar-link sign-out-button" onClick={() => void handleSignOut()}>
        <LogOut size={18} /><span>{t('signOut')}</span>
      </button>
      {error && <p className="sign-out-error" role="alert">{error}</p>}
    </>
  );
}
