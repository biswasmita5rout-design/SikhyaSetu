import { ArrowRight, BookOpen, Flame, Leaf, MessageCircle, NotebookPen, Sparkles, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LearningCompanion } from '../components/avatar/LearningCompanion';
import { getCachedLessons } from '../lib/offline';
import { loadLearningPlan, loadStudentHistory, loadStudentProfile } from '../lib/studentData';
import type { LearningPlan, StudentHistoryEvent, StudentProfile } from '../types';
import { getEventLabel, getTopicLabel, useLanguage } from '../i18n';
import { useAuth } from '../components/auth/AuthProvider';

const topicIcon: Record<string, string> = {
  fractions: '🪐',
  force: '🌬️',
  'cell-structure': '🧬',
  biodiversity: '🌳',
  gravitation: '🌍',
};

export function StudentDashboardPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [plan, setPlan] = useState<LearningPlan | null>(null);
  const [history, setHistory] = useState<StudentHistoryEvent[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (!session) return;
        const { profile: student, stale: profileStale } = await loadStudentProfile(session.user.id);
        const [learning, learningHistory] = await Promise.all([
          loadLearningPlan(student.student_id, language).catch(async () => {
            const cached = await getCachedLessons(student.student_id);
            const weakestTopic = [...student.skills].sort((left, right) => left.mastery - right.mastery)[0]?.topic;
            return {
              plan: cached.find((item) => item.topic === weakestTopic && item.language === language)
                ?? cached.find((item) => item.language === language)
                ?? null,
              stale: Boolean(cached.length),
            };
          }),
          loadStudentHistory(student.student_id).catch(() => {
            if (active) setHistoryError(true);
            return null;
          }),
        ]);
        if (active) {
          setProfile(student);
          setPlan(learning.plan);
          setStale(profileStale || learning.stale || Boolean(learningHistory?.stale));
          if (learningHistory) setHistory(learningHistory.events);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Learning data is unavailable.');
      } finally {
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    setError(null);
    setHistoryError(false);
    void load();
    return () => { active = false; };
  }, [language, refreshVersion, session?.user.id]);

  useEffect(() => {
    let active = true;
    const refreshAfterSync = (event: Event) => {
      const detail = (event as CustomEvent<{ studentId: string; synced: number }>).detail;
      if (detail.synced < 1) return;
      if (!session) return;
      void loadStudentProfile(session.user.id).then(({ profile: student }) => {
        if (active && student.student_id === detail.studentId) setRefreshVersion((current) => current + 1);
      }).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : t('latestDataError'));
      });
    };
    window.addEventListener('sikhyasetu:sync-complete', refreshAfterSync);
    return () => {
      active = false;
      window.removeEventListener('sikhyasetu:sync-complete', refreshAfterSync);
    };
  }, [session?.user.id, t]);

  const average = useMemo(() => {
    const skills = profile?.skills ?? [];
    return skills.length ? Math.round(skills.reduce((sum, skill) => sum + skill.mastery, 0) / skills.length) : 0;
  }, [profile]);

  const displayName = profile?.name ?? t('navHome');
  const nextLabel = plan?.title ?? t('todayQuest');

  return (
    <div>
      <div className="page-eyebrow">{t('dashboardEyebrow')}</div>
      <h1 className="page-heading">{t('welcomeBack')}, {displayName} <span aria-hidden="true">✨</span></h1>
      <p className="page-subtitle">{t('dailySteps')}</p>

      {stale && <p className="section-caption" role="status">{t('staleLearningData')}</p>}
      {error && <div className="error-panel" role="alert">{t('latestDataError')} {error}. {t('serverCheck')}</div>}

      <div className="dashboard-grid">
        <div className="dashboard-left">
          <section className="panel welcome-card">
            <div className="welcome-card-content">
              <div>
                <div className="page-eyebrow">{t('learningBuddy')}</div>
                <h2>{t('adventureQuestion')}</h2>
                <p>{t('mitraAdaptive')}</p>
              </div>
              <LearningCompanion
                compact
                language={language}
                message={language === 'en' ? `Hi ${displayName}! Ready to explore ${nextLabel}?` : `ନମସ୍କାର ${displayName}! ଆଜି ଆମେ ${nextLabel} ଶିଖିବା?`}
              />
            </div>
          </section>

          <section className="quest-card">
            <div className="quest-content">
              <span className="quest-tag"><Sparkles size={12} /> {t('todayQuest')} · {plan?.lesson.skill ?? t('subjectScience')}</span>
              <h3>{loading ? t('findingQuest') : nextLabel}</h3>
              <p>{plan?.summary ?? t('shortLesson')}</p>
              <div className="quest-meta"><span>◷ {t('aboutTenMinutes')}</span><span>✦ {plan?.mastery ?? 0}% {t('mastery')}</span></div>
              {plan ? <Link to={`/lesson/${plan.topic}`} className="primary-button">{t('continueLearning')} <ArrowRight size={15} /></Link> : !loading && !error ? <Link to="/explore" className="primary-button">{t('exploreLearning')} <ArrowRight size={15} /></Link> : null}
              {plan && <p className="quest-explainer">{t('mitraChoseBecause')} {plan.reason}</p>}
            </div>
            <div className="quest-planet" aria-hidden="true">{topicIcon[plan?.topic ?? 'gravitation'] ?? '🌍'}</div>
          </section>
          <section className="panel stat-panel">
            <h2 className="section-heading">{t('learningHistory')}</h2>
            {historyError && <p className="section-caption" role="status">{t('historyLoadError')}</p>}
            {!historyError && !history.length && <p className="section-caption">{t('noLearningHistory')}</p>}
            <div className="topic-list">
              {history.slice(0, 6).map((event, index) => (
                <div className="topic-row" key={`${event.created_at}:${index}`}>
                  <span className="topic-emoji">📚</span>
                  <span className="topic-row-main">
                    <b>{getEventLabel(event.event_type, language)}</b>
                    <small>{getTopicLabel(event.topic, language)} · {new Date(event.created_at).toLocaleString(language === 'or' ? 'or-IN' : 'en-IN')}</small>
                  </span>
                  {event.score !== null && <span className="topic-progress">{event.score}%</span>}
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="section-heading" style={{ marginBottom: 12 }}>{t('quickActions')}</div>
            <div className="quick-grid">
              <Link className="quick-action" to="/ask"><span className="quick-action-icon"><MessageCircle size={19} /></span>{t('navAsk')}</Link>
              <Link className="quick-action" to={plan ? `/lesson/${plan.topic}` : '/explore'}><span className="quick-action-icon"><BookOpen size={19} /></span>{t('practice')}</Link>
              <Link className="quick-action" to="/notes"><span className="quick-action-icon"><NotebookPen size={19} /></span>{t('navNotes')}</Link>
              <Link className="quick-action" to="/offline"><span className="quick-action-icon"><WifiOff size={19} /></span>{t('navOffline')}</Link>
            </div>
          </section>
          <section className="panel stat-panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 className="section-heading">{t('exploreYourWorld')}</h2>
              <Link to="/explore" className="section-caption">{t('seeAll')} →</Link>
            </div>
            <div className="topic-list">
              {(profile?.skills ?? []).slice(0, 3).map((skill) => (
                <Link to={`/lesson/${skill.topic}`} key={skill.topic} className="topic-row">
                  <span className="topic-emoji">{topicIcon[skill.topic] ?? '📘'}</span>
                  <span className="topic-row-main"><b>{getTopicLabel(skill.topic, language)}</b><small>{skill.attempts ? `${skill.attempts} ${t('practiceSessions')}` : t('readyToExplore')}</small></span>
                  <span className="topic-progress">{skill.mastery}%</span>
                </Link>
              ))}
              {loading && <span className="section-caption">{t('loadingTopicProgress')}</span>}
            </div>
          </section>
        </div>

        <aside className="dashboard-right">
          <section className="panel stat-panel">
            <h2 className="section-heading">{t('progressGarden')} <Leaf size={16} style={{ display: 'inline', color: '#4ade80' }} /></h2>
            <p className="section-caption">{t('everyLessonGrows')}</p>
            <div className="garden-preview" aria-label={`${profile?.skills.filter(skill => skill.mastery >= 70).length ?? 0} ${t('thrivingPlants')}`}>
              {(profile?.skills ?? []).slice(0, 5).map((skill) => (
                <span key={skill.topic} title={`${getTopicLabel(skill.topic, language)}: ${skill.mastery}%`}>
                  {skill.mastery >= 80 ? '🌼' : skill.mastery >= 50 ? '🌱' : skill.attempts ? '🌿' : '🌰'}
                </span>
              ))}
              {!profile && <span>🌱 🌿 🌼</span>}
            </div>
            <div className="mini-stat-row"><span>{t('journeyCompleted')}</span><b>{average}%</b></div>
            <div className="progress-meter" style={{ marginTop: 8 }}><span style={{ width: `${average}%` }} /></div>
            <div className="mini-stat-row"><span>{t('learningLevel')}</span><b>{t('learningLevel')} {Math.max(1, Math.floor((profile?.coins ?? 0) / 100) + 1)}</b></div>
            <div className="mini-stat-row"><span>{t('experiencePoints')}</span><b>✨ {profile?.coins ?? 0} XP</b></div>
            <div className="mini-stat-row"><span>{t('learningStreak')}</span><b><Flame size={13} style={{ display: 'inline', color: '#fb923c' }} /> {profile?.streak ?? 0} {t('dayStreak')}</b></div>
          </section>
          <section className="panel stat-panel">
            <h2 className="section-heading">{t('littleCheer')}</h2>
            <div className="garden-preview"><span>🌙</span><span>✨</span><span>🪴</span><span>✨</span></div>
            <p className="section-caption">{t('practiceMotivation')}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
