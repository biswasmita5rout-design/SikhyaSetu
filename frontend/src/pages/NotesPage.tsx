import { Download, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { generateNotes } from '../lib/api';
import type { StudentProfile } from '../types';
import { getTopicLabel, useLanguage } from '../i18n';
import { cacheNote, getCachedNote, getCachedNotes, getRememberedStudentId } from '../lib/offline';
import { loadStudentProfile } from '../lib/studentData';
import { useAuth } from '../components/auth/AuthProvider';
import { isLocalDemoSession } from '../lib/localDemo';

export function NotesPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const localDemo = isLocalDemoSession(session);
  const [studentId, setStudentId] = useState(() => session ? getRememberedStudentId(session.user.id) : '');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [topic, setTopic] = useState('gravitation');
  const [notes, setNotes] = useState('');
  const [savedNotes, setSavedNotes] = useState<Awaited<ReturnType<typeof getCachedNotes>>>([]);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const updateOnlineStatus = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    loadStudentProfile(session.user.id).then(({ profile: student, stale: isStale }) => {
      setStudentId(student.student_id);
      setProfile(student);
      setStale(isStale);
      if (student.skills.length) setTopic(student.skills[0].topic);
    }).catch((reason: unknown) => {
      if (online) setError(reason instanceof Error ? reason.message : t('notebookLoadError'));
    });
  }, [session?.user.id, t, online]);

  useEffect(() => {
    if (!studentId) return;
    getCachedNotes(studentId).then(setSavedNotes).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
    });
  }, [studentId, t]);

  useEffect(() => {
    let active = true;
    setNotes('');
    if (!studentId) return;
    getCachedNote(studentId, topic, language).then((note) => {
      if (active && note) setNotes(note.content);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
    });
    return () => {
      active = false;
    };
  }, [studentId, topic, language, t]);

  const createNotes = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await generateNotes(studentId, topic, language);
      setNotes(result.content);
      await cacheNote({
        student_id: studentId,
        topic,
        language,
        title: getTopicLabel(topic, language),
        content: result.content,
      });
      setSavedNotes(await getCachedNotes(studentId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('notesError'));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    if (!notes) return;
    setDownloading(true);
    setError(null);
    try {
      const { downloadNotesPdf } = await import('../lib/notesPdf');
      await downloadNotesPdf(notes, language, `${topic}-study-notes.pdf`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('pdfDownloadError'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <div className="page-eyebrow">{t('notebook')}</div>
      <h1 className="page-heading">{t('notesTitle')} <FileText size={24} style={{ display: 'inline', color: '#c4a9ff' }} /></h1>
      <p className="page-subtitle">{t('notesSubtitle')}</p>
      <section className="panel welcome-form">
        {stale && <p className="section-caption" role="status">{t('staleNotesData')}</p>}
        <label htmlFor="notes-topic">{t('topic')}</label>
        <select id="notes-topic" value={topic} onChange={(event) => setTopic(event.target.value)}>
          {(profile?.skills ?? []).map((skill) => <option key={skill.topic} value={skill.topic}>{getTopicLabel(skill.topic, language)}</option>)}
          {!profile?.skills.length && ['fractions', 'force', 'cell-structure', 'biodiversity', 'gravitation'].map((id) => <option key={id} value={id}>{getTopicLabel(id, language)}</option>)}
        </select>
        <p className="page-subtitle" role="status">{localDemo ? t('localDemoNotesMessage') : online ? t('notesOnlineMessage') : t('notesOfflineMessage')}</p>
        {error && <div role="alert" className="error-panel" style={{ marginTop: 12 }}>{error}</div>}
        <button className="primary-button" disabled={busy || !profile || (!online && !localDemo)} onClick={() => void createNotes()}><FileText size={15} />{busy ? t('creatingNotes') : t('generateNotes')}</button>
        {notes && <div style={{ marginTop: 22 }}><div className="page-eyebrow">{t('generatedContent')}</div><pre className="lesson-copy" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{notes}</pre><button className="secondary-button" disabled={downloading} onClick={() => void download()}><Download size={15} /> {downloading ? t('downloadingNotes') : t('downloadNotes')}</button></div>}
        {savedNotes.length > 0 && <div style={{ marginTop: 22 }}>
          <h2 className="section-heading">{t('savedNotesOnDevice')}</h2>
          <div className="topic-list">
            {savedNotes.map((note) => <button key={`${note.topic}:${note.language}`} className="topic-row" type="button" onClick={() => { setTopic(note.topic); setNotes(note.content); }}>
              <span className="topic-emoji">📄</span><span className="topic-row-main"><b>{note.title}</b><small>{note.language === 'or' ? t('odia') : t('english')} · {new Date(note.saved_at).toLocaleString()}</small></span>
            </button>)}
          </div>
        </div>}
      </section>
    </div>
  );
}
