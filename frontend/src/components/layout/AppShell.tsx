import type { PropsWithChildren } from 'react';
import {
  BookText,
  Compass,
  GraduationCap,
  Home,
  Languages,
  Map,
  MessageCircle,
  UserRound,
  WifiOff,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import type { StudentProfile } from '../../types';
import { ThemeToggle } from '../theme/ThemeToggle';
import { SignOutButton } from '../auth/SignOutButton';
import { LanguageSelector } from './LanguageSelector';
import { useLanguage } from '../../i18n';
import { useAuth } from '../auth/AuthProvider';
import { syncQueuedEvents } from '../../lib/offline';
import { loadStudentProfile } from '../../lib/studentData';

const studentNavItems = [
  { to: '/student', key: 'navHome' as const, icon: Home },
  { to: '/explore', key: 'navExplore' as const, icon: Compass },
  { to: '/lesson', key: 'navQuests' as const, icon: Map },
  { to: '/ask', key: 'navAsk' as const, icon: MessageCircle },
  { to: '/notes', key: 'navNotes' as const, icon: BookText },
  { to: '/offline', key: 'navOffline' as const, icon: WifiOff },
  { to: '/onboarding', key: 'navProfile' as const, icon: UserRound },
];
const teacherNavItems = [
  { to: '/teacher', key: 'navDashboard' as const, icon: GraduationCap },
  { to: '/teacher/languages', key: 'navLanguages' as const, icon: Languages },
];

export function AppShell({ children }: PropsWithChildren) {
  const { language, t, setLanguage } = useLanguage();
  const location = useLocation();
  const { session } = useAuth();
  const knownRoute = [
    '/',
    '/auth',
    '/onboarding',
    '/student',
    '/explore',
    '/lesson',
    '/ask',
    '/notes',
    '/offline',
    '/teacher',
    '/teacher/languages',
  ].includes(location.pathname) || /^\/lesson\/[^/]+$/.test(location.pathname);
  const publicPage = location.pathname === '/' || location.pathname === '/auth' || !knownRoute;
  const isTeacherPortal = location.pathname.startsWith('/teacher');
  const navItems = isTeacherPortal ? teacherNavItems : studentNavItems;
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [profileOwnerId, setProfileOwnerId] = useState<string | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    if (publicPage || isTeacherPortal || !session) {
      setProfile(null);
      setProfileOwnerId(null);
      return;
    }
    let active = true;
    setProfileError(false);
    loadStudentProfile(session.user.id).then(({ profile: student }) => {
      if (!active) return;
      setProfile(student);
      setProfileOwnerId(session?.user.id ?? null);
      if (session && !localStorage.getItem(`sikhyasetu-language:${session.user.id}`)) {
        setLanguage(student.language);
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      setProfile(null);
      setProfileOwnerId(null);
      setProfileError(!(reason instanceof ApiError && reason.status === 404));
    });
    return () => { active = false; };
  }, [location.pathname, session?.user.id]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  const visibleProfile = profileOwnerId === session?.user.id ? profile : null;

  useEffect(() => {
    const studentId = visibleProfile?.student_id;
    if (publicPage || isTeacherPortal || !online || !studentId) return;
    let active = true;
    const synchronize = async () => {
      const result = await syncQueuedEvents(studentId);
      if (!active) return;
      setSyncError(result.failures.length
        ? `${t('syncFailedNotice')} ${result.failures[0]}`
        : null);
      if (result.synced > 0 && session) {
        const { profile: updatedProfile } = await loadStudentProfile(session.user.id);
        if (!active || updatedProfile.student_id !== studentId) return;
        setProfile(updatedProfile);
        setProfileOwnerId(session.user.id);
      }
    };
    void synchronize().catch((reason: unknown) => {
      if (active) setSyncError(reason instanceof Error ? reason.message : t('syncError'));
    });
    window.addEventListener('online', synchronize);
    return () => {
      active = false;
      window.removeEventListener('online', synchronize);
    };
  }, [isTeacherPortal, online, profileOwnerId, publicPage, session?.user.id, t, visibleProfile?.student_id]);

  if (publicPage) return <>{children}</>;

  return (
    <div className="app-frame">
      <aside className="app-sidebar">
        <NavLink to="/" className="brand-lockup">
          <img className="brand-mark" src="/sikhyasetu-mark.png" alt="" />
          <span>SikhyaSetu <b>AI</b><small>LEARN · GROW · SHINE</small></span>
        </NavLink>
        {isTeacherPortal && <p className="portal-label">{t('teacherPortal')}</p>}
        <div className="sidebar-student">
          <span className="student-avatar">{isTeacherPortal ? '👩‍🏫' : '👩🏽‍🎓'}</span>
          <span><b>{isTeacherPortal ? t('teacherPortal') : visibleProfile?.name ?? t('student')}</b><small>{isTeacherPortal ? t('teacherPortalLabel') : visibleProfile ? `${language === 'or' ? 'ଶ୍ରେଣୀ' : 'CLASS'} ${visibleProfile.grade} · ${visibleProfile.region.toUpperCase()}` : t('profileSetup')}</small></span>
          <span className={`online-dot${online ? '' : ' offline'}`} role="img" aria-label={online ? t('onlineStatus') : t('offlineStatus')} title={online ? t('onlineStatus') : t('offlineStatus')} />
        </div>
        {!isTeacherPortal && <p className="sidebar-caption">{t('learningSpace')}</p>}
        <nav className="sidebar-links" aria-label="Learning navigation">
          {navItems.map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/student'}
              className={({ isActive }) => `sidebar-link ${isActive ? 'sidebar-link-active' : ''}`}
            >
              <Icon size={18} />
              <span>{t(key)}</span>
              {key === 'navAsk' && <span className="nav-spark">✦</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {!isTeacherPortal && <div className="sidebar-streak"><span>🔥</span><b>{visibleProfile ? `${visibleProfile.streak} ${t('dayStreak')}` : t('learningStreak')}</b><small>{t('keepSpark')}</small></div>}
          <SignOutButton />
        </div>
      </aside>
      <div className="app-main-column">
        <header className="app-topbar">
          <div className="mobile-brand"><img className="brand-mark" src="/sikhyasetu-mark.png" alt="" /><b>SikhyaSetu <i>AI</i></b></div>
          <div className="topbar-breadcrumb">{location.pathname.startsWith('/teacher') ? t('teacherSpace') : t('learningUniverse')}</div>
          <div className="topbar-actions">
            <ThemeToggle />
            <LanguageSelector />
            {!isTeacherPortal && <>
              <span className="topbar-xp">✨ {visibleProfile ? `${visibleProfile.coins} XP` : '— XP'}</span>
              <NavLink className="topbar-profile" to="/onboarding" aria-label={t('navProfile')}>👩🏽‍🎓</NavLink>
            </>}
          </div>
        </header>
        <main className="app-content" key={session?.user.id ?? 'signed-out'}>
          {profileError && <p className="error-panel" role="alert">{t('profileLoadError')}</p>}
          {syncError && <p className="error-panel" role="alert">{syncError}</p>}
          {children}
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Mobile learning navigation">
        {navItems.slice(0, isTeacherPortal ? 1 : 5).map(({ to, key, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/student'} className={({ isActive }) => isActive ? 'mobile-nav-item mobile-nav-active' : 'mobile-nav-item'}>
            <Icon size={18} /><span>{t(key)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
