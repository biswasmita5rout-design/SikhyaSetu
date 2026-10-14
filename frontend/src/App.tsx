import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import { WelcomePage } from './pages/WelcomePage';
import { ThemeProvider } from './components/theme/ThemeProvider';
import { AuthProvider, RequireRole } from './components/auth/AuthProvider';
import { LanguageProvider, useLanguage } from './i18n';
import type { PropsWithChildren } from 'react';
import { HoverSpeech } from './components/speech/HoverSpeech';

const AuthPage = lazy(() => import('./pages/AuthPage').then((module) => ({ default: module.AuthPage })));
const AskMitraPage = lazy(() => import('./pages/AskMitraPage').then((module) => ({ default: module.AskMitraPage })));
const HomePage = lazy(() => import('./pages/HomePage').then((module) => ({ default: module.HomePage })));
const LearningWorldPage = lazy(() => import('./pages/LearningWorldPage').then((module) => ({ default: module.LearningWorldPage })));
const NotesPage = lazy(() => import('./pages/NotesPage').then((module) => ({ default: module.NotesPage })));
const OfflineLearningPage = lazy(() => import('./pages/OfflineLearningPage').then((module) => ({ default: module.OfflineLearningPage })));
const StudentDashboardPage = lazy(() => import('./pages/StudentDashboardPage').then((module) => ({ default: module.StudentDashboardPage })));
const StudentLearningPage = lazy(() => import('./pages/StudentLearningPage').then((module) => ({ default: module.StudentLearningPage })));
const TeacherDashboardPage = lazy(() => import('./pages/TeacherDashboardPage').then((module) => ({ default: module.TeacherDashboardPage })));
const TeacherLanguagesPage = lazy(() => import('./pages/TeacherLanguagesPage').then((module) => ({ default: module.TeacherLanguagesPage })));

function RouteLoadingFallback() {
  const { t } = useLanguage();
  return <p className="section-caption" role="status">{t('pageLoading')}</p>;
}

function NotFoundPage() {
  const { t } = useLanguage();
  return (
    <section className="panel auth-state">
      <h1 className="section-heading">{t('pageNotFoundHeading')}</h1>
      <p className="section-caption">{t('pageNotFoundText')}</p>
      <Link className="primary-button" to="/">{t('returnHome')}</Link>
    </section>
  );
}

function RoleGate({ role, children }: PropsWithChildren<{ role: 'student' | 'teacher' }>) {
  const { t } = useLanguage();
  const portalLabel = role === 'teacher' ? t('teacherPortal') : t('studentPortal');
  const required = (
    <div className="panel auth-state">
      <h1 className="section-heading">{t('signInRequired')}</h1>
      <p className="section-caption">{t('signInContinue')} {portalLabel}.</p>
      <Link className="primary-button" to={`/auth?portal=${role}`}>{t('continueSignIn')}</Link>
    </div>
  );
  return (
    <RequireRole
      role={role}
      notConfigured={<div className="panel auth-state" role="alert">{t('authNotConfigured')}</div>}
      checking={<div className="panel auth-state" role="status">{t('checkingSignIn')}</div>}
      required={required}
      denied={<div className="panel auth-state" role="alert">{t('portalAccessDenied')} {portalLabel}.</div>}
    >
      {children}
    </RequireRole>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppErrorBoundary>
        <AuthProvider>
          <BrowserRouter>
            <LanguageProvider>
              <HoverSpeech />
              <AppShell>
                <Suspense fallback={<RouteLoadingFallback />}>
                  <Routes>
                    <Route path="/" element={<WelcomePage />} />
                    <Route path="/auth" element={<AuthPage />} />
                    <Route path="/onboarding" element={<RoleGate role="student"><HomePage /></RoleGate>} />
                    <Route path="/student" element={<RoleGate role="student"><StudentDashboardPage /></RoleGate>} />
                    <Route path="/explore" element={<RoleGate role="student"><LearningWorldPage /></RoleGate>} />
                    <Route path="/lesson" element={<RoleGate role="student"><StudentLearningPage /></RoleGate>} />
                    <Route path="/lesson/:topic" element={<RoleGate role="student"><StudentLearningPage /></RoleGate>} />
                    <Route path="/ask" element={<RoleGate role="student"><AskMitraPage /></RoleGate>} />
                    <Route path="/notes" element={<RoleGate role="student"><NotesPage /></RoleGate>} />
                    <Route path="/offline" element={<RoleGate role="student"><OfflineLearningPage /></RoleGate>} />
                    <Route path="/teacher" element={<RoleGate role="teacher"><TeacherDashboardPage /></RoleGate>} />
                    <Route path="/teacher/languages" element={<RoleGate role="teacher"><TeacherLanguagesPage /></RoleGate>} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                </Suspense>
              </AppShell>
            </LanguageProvider>
          </BrowserRouter>
        </AuthProvider>
      </AppErrorBoundary>
    </ThemeProvider>
  );
}
