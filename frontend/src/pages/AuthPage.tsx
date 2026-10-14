import { ArrowLeft, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { ApiError, fetchAuthIdentity, fetchMyStudentProfile } from '../lib/api';
import { supabase, supabaseConfigurationIssue } from '../lib/supabase';
import { rememberStudentId } from '../lib/offline';
import { useLanguage } from '../i18n';
import { LanguageSelector } from '../components/layout/LanguageSelector';

export function AuthPage() {
  const { t } = useLanguage();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const portal = params.get('portal') === 'teacher' ? 'teacher' : 'student';
  const { configured, demoEnabled, startDemo } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const configurationMessages = {
    'missing-url': 'authMissingUrl',
    'missing-key': 'authMissingKey',
    'invalid-url': 'authInvalidUrl',
    'insecure-url': 'authUrlMustBeHttps',
    'invalid-public-key': 'authInvalidPublicKey',
    'secret-key': 'authSecretKeyRejected',
  } as const;

  const sendCode = async (resend = false) => {
    if (!supabase || !configured) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { error: requestError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
      });
      if (requestError) throw requestError;
      setSent(true);
      if (resend) setCode('');
      setNotice(t(resend ? 'resendCodeNotice' : 'requestCodeNotice'));
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : '';
      setError(/confirmation email|email provider|smtp/i.test(detail)
        ? t('authEmailDeliveryFailed')
        : detail || t('requestCodeError'));
    } finally {
      setBusy(false);
    }
  };

  const requestCode = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendCode();
  };

  const openDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      await startDemo(portal);
      navigate(portal === 'teacher' ? '/teacher' : '/student', { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('demoStartError'));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !configured) return;
    setBusy(true);
    setError(null);
    let apiErrorStage = false;
    let verifiedRole: 'student' | 'teacher' = portal;
    try {
      const { data: verifyData, error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: code.trim(),
        type: 'email',
      });
      if (verifyError) throw verifyError;
      const sessionAccessToken = verifyData.session?.access_token;
      if (!sessionAccessToken) {
        setError('Email verification succeeded, but Supabase did not return a sign-in session. Please sign in again.');
        return;
      }

      apiErrorStage = true;
      verifiedRole = verifyData.user?.app_metadata?.role === 'teacher' ? 'teacher' : 'student';
      const identity = await fetchAuthIdentity(sessionAccessToken);
      if (portal === 'teacher' && identity.role !== 'teacher') {
        await supabase.auth.signOut();
        setError(t('unauthorizedTeacher'));
        setSent(false);
        return;
      }
      if (portal === 'student' && identity.role === 'teacher') {
        navigate('/teacher', { replace: true });
        return;
      }
      try {
        const profile = await fetchMyStudentProfile(sessionAccessToken);
        rememberStudentId(identity.user_id, profile.student_id);
        navigate('/student', { replace: true });
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 404) {
          navigate('/onboarding', { replace: true });
          return;
        }
        throw reason;
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 0) {
        navigate(verifiedRole === 'teacher' ? '/teacher' : '/student', { replace: true });
        return;
      }
      const detail = reason instanceof Error ? reason.message : t('verifyCodeError');
      setError(reason instanceof ApiError && reason.status === 0
        ? t('learningServiceUnavailable')
        : !apiErrorStage && /expired|invalid/i.test(detail)
        ? t('authOtpInvalid')
        : `${apiErrorStage ? t('authVerifiedApiFailed') : t('authVerifyFailed')} ${detail}`);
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
        <span className="feature-icon"><MailCheck size={19} /></span>
        <p className="page-eyebrow">{portal === 'teacher' ? t('teacherPortalLabel') : t('studentPortalLabel')}</p>
        <h1 className="page-heading">{sent ? t('checkYourEmail') : t('signInWithEmail')}</h1>
        <p className="page-subtitle">{t('otpInstructions')}</p>
        {!configured ? (
          <div className="error-panel auth-config-message" role="status">
            {supabaseConfigurationIssue ? t(configurationMessages[supabaseConfigurationIssue]) : t('authNotConfigured')}
          </div>
        ) : sent ? (
          <form onSubmit={(event) => void verifyCode(event)}>
            <label htmlFor="auth-email">{t('authEmail')}</label>
            <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <label htmlFor="auth-code">{t('oneTimeCode')}</label>
            <input id="auth-code" className="otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} value={code} onChange={(event) => setCode(event.target.value)} required />
            {notice && <p role="status" className="auth-notice">{notice}</p>}
            {error && <p role="alert" className="error-panel">{error}</p>}
            <button className="primary-button" type="submit" disabled={busy || code.length < 6}>{busy ? t('verifying') : t('verifyAndContinue')}</button>
            <button className="text-button" type="button" disabled={busy} onClick={() => void sendCode(true)}>{busy ? t('sending') : t('resendCode')}</button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setSent(false); setCode(''); setError(null); }}>{t('backToEmail')}</button>
          </form>
        ) : (
          <form onSubmit={(event) => void requestCode(event)}>
            <label htmlFor="auth-email">{t('authEmail')}</label>
            <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            {error && <p role="alert" className="error-panel">{error}</p>}
            <button className="primary-button" type="submit" disabled={busy || !email.trim()}>{busy ? t('sending') : t('sendVerificationCode')}</button>
          </form>
        )}
        {demoEnabled && (
          <div className="auth-demo">
            <p className="section-caption">{t('localDemoNotice')}</p>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void openDemo()}>
              {busy ? t('demoStarting') : portal === 'teacher' ? t('localTeacherDemo') : t('localStudentDemo')}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
