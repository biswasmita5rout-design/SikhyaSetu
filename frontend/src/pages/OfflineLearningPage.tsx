import { Check, CloudUpload, Download, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchNextLearning } from '../lib/api';
import { cacheLesson, getCachedLessons, getQueuedEvents, getRememberedStudentId, queueLearningEvent, syncQueuedEvents, type QueuedEvent } from '../lib/offline';
import type { LearningPlan, StudentProfile } from '../types';
import { getEventLabel, getTopicLabel, useLanguage } from '../i18n';
import { useAuth } from '../components/auth/AuthProvider';
import { loadStudentProfile } from '../lib/studentData';

export function OfflineLearningPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const [studentId, setStudentId] = useState(() => session ? getRememberedStudentId(session.user.id) : '');
  const [lessons, setLessons] = useState<LearningPlan[]>([]);
  const [events, setEvents] = useState<QueuedEvent[]>([]);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [stale, setStale] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [cached, queued] = await Promise.all([getCachedLessons(studentId), getQueuedEvents()]);
    setLessons(cached);
    setEvents(queued.filter((event) => event.student_id === studentId && !event.synced));
  }, [studentId]);

  useEffect(() => {
    let active = true;
    const updateOnline = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) {
        void syncQueuedEvents(studentId).then(async ({ failures }) => {
          await refresh();
          if (active && failures.length) setError(`${t('syncFailedNotice')} ${failures[0]}`);
        }).catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : t('syncError'));
        });
      }
    };
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    void refresh().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
    });
    if (!session) return () => {
      active = false;
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
    loadStudentProfile(session.user.id).then(({ profile: student, stale: isStale }) => {
      if (!active) return;
      setStale(isStale);
      setStudentId(student.student_id);
      setProfile(student);
      void getCachedLessons(student.student_id).then(setLessons).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
      });
      if (navigator.onLine) {
        void syncQueuedEvents(student.student_id).then(async ({ failures }) => {
          await refresh();
          if (active && failures.length) setError(`${t('syncFailedNotice')} ${failures[0]}`);
        }).catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : t('syncError'));
        });
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      setProfile(null);
      if (navigator.onLine) setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
    });
    return () => {
      active = false;
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, [refresh, session?.user.id, studentId]);

  const saveLessons = async () => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const results = await Promise.allSettled(profile.skills.flatMap((skill) =>
        (['or', 'en'] as const).map((lessonLanguage) => fetchNextLearning(studentId, lessonLanguage, skill.topic))));
      const fetched = results.filter((result): result is PromiseFulfilledResult<LearningPlan> => result.status === 'fulfilled').map((result) => result.value);
      const storageResults = await Promise.allSettled(fetched.map(cacheLesson));
      const savedCount = storageResults.filter((result) => result.status === 'fulfilled').length;
      await refresh();
      if (!fetched.length) throw new Error(t('noLessonsDownloaded'));
      if (!savedCount) throw new Error(t('offlineStorageWarning'));
      setMessage(`${savedCount} ${t('savedLessonsSuccess')}`);
      if (savedCount !== fetched.length) setError(t('offlineStorageWarning'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('downloadError'));
    } finally {
      setBusy(false);
    }
  };

  const saveCheckpoint = async () => {
    const plan = lessons[0];
    if (!plan) {
      setError(t('openLessonFirst'));
      return;
    }
    try {
      await queueLearningEvent({
        student_id: studentId,
        event_type: 'offline_checkpoint',
        topic: plan.topic,
        detail: 'Offline learning checkpoint saved on this device.',
      });
      await refresh();
      setMessage(t('checkpointSaved'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('checkpointError'));
    }
  };

  const syncNow = async () => {
    if (!online) {
      setError(t('savedOnDevice'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { synced, failures } = await syncQueuedEvents(studentId, true);
      await refresh();
      if (failures.length) setError(`${synced} · ${failures.length} ${t('syncFailures')} ${failures[0]}`);
      else setMessage(`${synced} ${t('syncedSuccessfully')}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('syncError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-eyebrow">{t('offlineEyebrow')}</div>
      <h1 className="page-heading">{t('offlineTitle')} <WifiOff size={24} style={{ display: 'inline', color: '#c4a9ff' }} /></h1>
      <p className="page-subtitle">{t('offlineSubtitle')}</p>
      {stale && <p className="section-caption" role="status">Using your profile saved on this device. Changes and new recommendations require a connection.</p>}
      <section className="panel stat-panel" style={{ marginTop: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div>
            <h2 className="section-heading">{online ? t('youAreOnline') : t('youAreOffline')}</h2>
            <p className="section-caption">{online ? t('downloadWhileOnline') : t('cachedLessonAvailable')}</p>
          </div>
          <button disabled={busy || !online} className="primary-button" onClick={() => void saveLessons()}><Download size={15} />{busy ? t('savingOfflineLessons') : t('saveOfflineLessons')}</button>
        </div>
      </section>

      {message && <div role="status" className="panel" style={{ marginTop: 14, padding: 13, color: '#b7f7d2', fontSize: 11 }}>{message}</div>}
      {error && <div role="alert" className="error-panel" style={{ marginTop: 14 }}>{error}</div>}

      <div className="dashboard-grid" style={{ marginTop: 16 }}>
        <section className="panel stat-panel">
          <h2 className="section-heading">{t('lessonsOnDevice')} <span className="topic-progress">{lessons.length}</span></h2>
          <div className="topic-list">
            {lessons.map((lesson) => (
              <Link to={`/lesson/${lesson.topic}`} className="topic-row" key={`${lesson.topic}:${lesson.language}`}>
                <span className="topic-emoji">📘</span><span className="topic-row-main"><b>{lesson.title}</b><small>{lesson.language === 'or' ? t('odia') : t('english')} · {t('offlineSavedLabel')}</small></span><Check size={15} style={{ color: '#4ade80' }} />
              </Link>
            ))}
            {!lessons.length && <p className="section-caption">{t('noOfflineLessons')}</p>}
          </div>
        </section>
        <section className="panel stat-panel">
          <h2 className="section-heading">{t('pendingSync')} <span className="topic-progress">{events.length}</span></h2>
          <p className="section-caption">{t('deviceEventsOnly')}</p>
          <div className="topic-list">
            {events.map((event) => <div key={event.id} className="topic-row"><span className="topic-emoji">📝</span><span className="topic-row-main"><b>{getEventLabel(event.event_type, language)}</b><small>{getTopicLabel(event.topic, language)} · {new Date(event.created_at).toLocaleString(language === 'or' ? 'or-IN' : 'en-IN')}{event.last_error ? ` · ${event.last_error}` : ''}</small></span></div>)}
            {!events.length && <p className="section-caption">{t('noPendingEvents')}</p>}
          </div>
          <div className="lesson-actions">
            <button className="secondary-button" onClick={() => void saveCheckpoint()}><Download size={14} /> {t('saveCheckpoint')}</button>
            <button disabled={!online || busy || !events.length} className="primary-button" onClick={() => void syncNow()}><CloudUpload size={14} /> {t('syncPending')}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
