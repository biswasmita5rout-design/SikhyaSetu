import { ArrowRight, BookOpenCheck, Compass, GraduationCap, HeartHandshake, Sparkles, Wifi } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LearningCompanion } from '../components/avatar/LearningCompanion';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { LanguageSelector } from '../components/layout/LanguageSelector';
import { LandingWaveDetector } from '../components/landing/LandingWaveDetector';
import { useAuth } from '../components/auth/AuthProvider';
import { useLanguage } from '../i18n';

export function WelcomePage() {
  const { t } = useLanguage();
  const { demoEnabled, startDemo } = useAuth();
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [userWaving, setUserWaving] = useState(false);

  const openDemo = async () => {
    setDemoLoading(true);
    setDemoError(null);
    try {
      await startDemo('student');
      navigate('/student');
    } catch (error) {
      setDemoError(error instanceof Error ? error.message : t('demoStartError'));
    } finally {
      setDemoLoading(false);
    }
  };

  const handleWave = useCallback(() => {
    setUserWaving(true);
    window.setTimeout(() => setUserWaving(false), 2600);
  }, []);

  return (
    <div className="welcome-page">
      <header className="welcome-nav">
        <Link to="/" className="brand-lockup">
          <img className="brand-mark" src="/sikhyasetu-mark.png" alt="" />
          <span>SikhyaSetu <b>AI</b><small>LEARN · GROW · SHINE</small></span>
        </Link>
        <nav className="welcome-links" aria-label="Main navigation">
          <ThemeToggle />
          <LanguageSelector />
          <Link to="/auth?portal=student">{t('studentPortal')}</Link>
          <Link className="secondary-button" to="/auth?portal=teacher">{t('teacherPortal')}</Link>
        </nav>
      </header>
      <main>
        <div className="landing-butterflies" aria-hidden="true">
          <span className="butterfly butterfly-one">🦋</span>
          <span className="butterfly butterfly-two">🦋</span>
          <span className="butterfly butterfly-three">🦋</span>
          <span className="butterfly butterfly-four">🦋</span>
          <span className="butterfly butterfly-five">🦋</span>
          <span className="butterfly butterfly-six">🦋</span>
        </div>
        <section className="welcome-main" id="welcome">
          <div className="welcome-copy">
            <span className="page-eyebrow">{t('landingEyebrow')}</span>
            <h1>{t('landingHeadingFirst')}<br /><span>{t('landingHeadingSecond')}</span></h1>
            <p>{t('landingSubtitle')}</p>
            <div className="welcome-buttons">
              <Link to="/auth?portal=student" className="primary-button"><GraduationCap size={18} /> {t('studentPortal')} <ArrowRight size={16} /></Link>
              <Link to="/auth?portal=teacher" className="secondary-button"><BookOpenCheck size={17} /> {t('teacherPortal')}</Link>
            </div>
            {demoEnabled && (
              <div style={{ marginTop: 12 }}>
                <button type="button" className="secondary-button" disabled={demoLoading} onClick={() => void openDemo()}>
                  {demoLoading ? t('demoStarting') : t('localStudentDemo')}
                </button>
                {demoError && <p className="error-panel" role="alert">{demoError}</p>}
              </div>
            )}
          </div>
          <div className="welcome-art" aria-label="Mitra AI learning companion illustration">
            <LandingWaveDetector onWave={handleWave} />
            <LearningCompanion compact message={t('mitraGreeting')} userWaving={userWaving} />
          </div>
        </section>
        <section id="features" className="feature-strip" aria-label="Learning features">
          <div className="feature-tile"><span className="feature-icon"><HeartHandshake size={18} /></span><b>{t('featureOdia')}</b></div>
          <div className="feature-tile"><span className="feature-icon"><Sparkles size={18} /></span><b>{t('featureAdaptive')}</b></div>
          <div className="feature-tile"><span className="feature-icon"><Wifi size={18} /></span><b>{t('featureOffline')}</b></div>
          <div className="feature-tile"><span className="feature-icon"><Compass size={18} /></span><b>{t('featureQuests')}</b></div>
        </section>
      </main>
    </div>
  );
}
