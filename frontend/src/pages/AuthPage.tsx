import { ArrowLeft, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { useLanguage } from '../i18n';
import { LanguageSelector } from '../components/layout/LanguageSelector';

export function AuthPage() {
  const { t } = useLanguage();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const portal = params.get('portal') === 'teacher' ? 'teacher' : 'student';
  const { signInWithCredentials } = useAuth();
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitCredentials = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithCredentials(userId.trim(), password, portal);
      navigate(portal === 'teacher' ? '/teacher' : '/student', { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('credentialLoginFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <header className="auth-header">
        <Link to="/" className="brand-lockup">
          <img className="brand-mark" src="/sikhyasetu-mark.png" alt="" />
          <span>SikhyaSetu <b>AI</b></span>
        </Link>
        <div className="topbar-actions"><LanguageSelector /><ThemeToggle /></div>
      </header>
      <section className="panel auth-card">
        <Link className="auth-back" to="/"><ArrowLeft size={15} /> {t('navHome')}</Link>
        <span className="feature-icon"><KeyRound size={19} /></span>
        <p className="page-eyebrow">{portal === 'teacher' ? t('teacherPortalLabel') : t('studentPortalLabel')}</p>
        <h1 className="page-heading">{t('signInWithUserId')}</h1>
        <p className="page-subtitle">{t('credentialLoginInstructions')}</p>
        <form className="auth-email-method" onSubmit={(event) => void submitCredentials(event)}>
          <label htmlFor="auth-user-id">{t('userId')}</label>
          <input id="auth-user-id" type="text" autoComplete="username" value={userId} onChange={(event) => setUserId(event.target.value)} required />
          <label htmlFor="auth-password">{t('password')}</label>
          <input id="auth-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          {error && <p role="alert" className="error-panel">{error}</p>}
          <button className="primary-button" type="submit" disabled={busy || !userId.trim() || !password}>
            {busy ? t('signingIn') : t('signIn')}
          </button>
        </form>
      </section>
    </main>
  );
}
