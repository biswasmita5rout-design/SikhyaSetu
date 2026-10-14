import { Activity, AlertTriangle, BarChart3, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, fetchTeacherDashboard } from '../lib/api';
import { StatCard } from '../components/ui/StatCard';
import type { TeacherDashboard } from '../types';
import { getEventLabel, getTopicLabel, useLanguage } from '../i18n';
import { useAuth } from '../components/auth/AuthProvider';
import { cacheTeacherDashboard, getCachedTeacherDashboard } from '../lib/offline';

export function TeacherDashboardPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const [dashboard, setDashboard] = useState<TeacherDashboard | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [showingSnapshot, setShowingSnapshot] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    const load = async () => {
      try {
        const payload = await fetchTeacherDashboard();
        await cacheTeacherDashboard(session.user.id, payload);
        if (active) {
          setDashboard(payload);
          setSavedAt(new Date().toISOString());
          setShowingSnapshot(false);
          setError(null);
        }
      } catch (err) {
        const canUseCache = err instanceof TypeError || (err instanceof ApiError && err.status >= 500);
        if (canUseCache) {
          try {
            const cached = await getCachedTeacherDashboard(session.user.id);
            if (active && cached) {
              setDashboard(cached.dashboard);
              setSavedAt(cached.saved_at);
              setShowingSnapshot(true);
              setError(null);
              return;
            }
          } catch (cacheError) {
            if (active) setError(cacheError instanceof Error ? cacheError.message : t('teacherError'));
            return;
          }
        }
        if (active) setError(err instanceof Error ? err.message : t('teacherError'));
      }
    };

    void load();
    return () => { active = false; };
  }, [session?.user.id, online, t]);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-8 text-red-200" role="alert">
        {t('teacherError')} {error}
      </div>
    );
  }

  if (!dashboard) {
    return <div className="rounded-2xl border border-slate-700 bg-slate-900 p-8 text-slate-300">{t('teacherLoading')}</div>;
  }

  const studentNames = new Map(dashboard.students.map((student) => [student.student_id, student.name]));

  return (
    <div className="space-y-6">
      <div className="mb-6">
        <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">{t('teacherPortal')}</p>
        <h2 className="mt-2 text-3xl font-bold text-white">{t('teacherOverview')}</h2>
        {showingSnapshot && savedAt && <p className="mt-2 text-sm text-amber-200" role="status">{online ? t('savedSnapshot') : t('offlineSnapshot')} {new Date(savedAt).toLocaleString(language === 'or' ? 'or-IN' : 'en-IN')} — {t('onlyAssignedStudents')}</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <StatCard label={t('enrolledStudents')} value={dashboard.enrolled_students} icon={<Users size={18} className="text-cyan-300" />} />
        <StatCard label={t('activeLearners')} value={dashboard.active_learners} icon={<Activity size={18} className="text-emerald-300" />} />
        <StatCard label={t('averageMastery')} value={`${dashboard.average_mastery}%`} icon={<BarChart3 size={18} className="text-violet-300" />} />
        <StatCard label={t('needsAttention')} value={dashboard.need_attention.length} icon={<AlertTriangle size={18} className="text-amber-300" />} />
        <StatCard label={t('learningActivity')} value={dashboard.recent_events.length} icon={<Activity size={18} className="text-emerald-300" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-slate-700 bg-slate-900 p-6">
          <h3 className="mb-4 text-xl font-bold text-white">{t('studentsNeedSupport')}</h3>
          {dashboard.need_attention.length === 0 ? (
            <p className="text-slate-300">{dashboard.enrolled_students ? t('noStudentsNeedSupport') : t('profileCreatedEmpty')}</p>
          ) : (
            <div className="space-y-3">
              {dashboard.need_attention.map((student) => (
                <div key={student.student_id} className="rounded-2xl border border-slate-700 bg-slate-800 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{student.name}</span>
                    <span className="text-cyan-300">{student.mastery}%</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">{t('topicWeakSkill')} {getTopicLabel(student.weak_skill, language)}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-slate-700 bg-slate-900 p-6">
          <h3 className="mb-4 text-xl font-bold text-white">{t('recentEvents')}</h3>
          {dashboard.recent_events.length ? <div className="space-y-3">
            {dashboard.recent_events.map((event, index) => (
              <div key={`${event.student_id}-${index}`} className="rounded-2xl border border-slate-700 bg-slate-800 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{studentNames.get(event.student_id) ?? event.student_id}</span>
                  <span className="text-sm text-cyan-300">{event.score ?? 0}%</span>
                </div>
                <p className="mt-1 text-sm text-slate-300">{getEventLabel(event.event_type, language)} • {getTopicLabel(event.topic, language)}</p>
                <p className="mt-2 text-xs text-slate-400">{new Date(event.created_at).toLocaleString(language === 'or' ? 'or-IN' : 'en-IN')}</p>
              </div>
            ))}
          </div> : <p className="text-slate-300">{t('recentActivityEmpty')}</p>}
        </section>
        <section className="rounded-3xl border border-slate-700 bg-slate-900 p-6 lg:col-span-2">
          <h3 className="mb-4 text-xl font-bold text-white">{t('topicPerformance')}</h3>
          {dashboard.topic_performance.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {dashboard.topic_performance.map((topic) => (
                <div key={topic.topic} className="rounded-2xl border border-slate-700 bg-slate-800 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-white">{getTopicLabel(topic.topic, language)}</span>
                    <span className="text-cyan-300">{topic.average_mastery}%</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">{topic.student_count} {topic.student_count === 1 ? t('student') : t('students')}</p>
                </div>
              ))}
            </div>
          ) : <p className="text-slate-300">{t('performanceEmpty')}</p>}
        </section>
        <section className="rounded-3xl border border-slate-700 bg-slate-900 p-6 lg:col-span-2">
          <h3 className="mb-4 text-xl font-bold text-white">{t('studentProgress')}</h3>
          {dashboard.students.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {dashboard.students.map((student) => {
                const skills = student.skills ?? [];
                const average = skills.length
                  ? Math.round(skills.reduce((total, skill) => total + skill.mastery, 0) / skills.length)
                  : 0;
                return (
                  <article key={student.student_id} className="rounded-2xl border border-slate-700 bg-slate-800 p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h4 className="font-semibold text-white">{student.name}</h4>
                        <p className="mt-1 text-xs text-slate-400">{t('profileGrade')} {student.grade} · {student.streak} {t('dayStreak')}</p>
                      </div>
                      <span className="text-cyan-300">{average}%</span>
                    </div>
                    {skills.length ? (
                      <div className="mt-4 space-y-3">
                        {skills.map((skill) => (
                          <div key={`${student.student_id}-${skill.topic}`}>
                            <div className="mb-1 flex justify-between gap-3 text-xs">
                              <span className="text-slate-300">{getTopicLabel(skill.topic, language)}</span>
                              <span className="text-slate-400">{skill.mastery}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-700">
                              <div className="h-2 rounded-full bg-cyan-400" style={{ width: `${Math.min(100, Math.max(0, skill.mastery))}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="mt-4 text-sm text-slate-400">{t('studentProgressEmpty')}</p>}
                  </article>
                );
              })}
            </div>
          ) : <p className="text-slate-300">{t('profileCreatedEmpty')}</p>}
        </section>
      </div>
    </div>
  );
}
