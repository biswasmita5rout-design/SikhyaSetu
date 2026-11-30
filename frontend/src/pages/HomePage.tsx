import { ArrowRight, Globe2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, saveStudentProfile } from '../lib/api';
import { rememberStudentId } from '../lib/offline';
import { loadStudentProfile } from '../lib/studentData';
import { useAuth } from '../components/auth/AuthProvider';
import { useLanguage } from '../i18n';
import { isLocalDemoSession } from '../lib/localDemo';

const defaultForm: {
  name: string;
  grade: number;
  language: 'en' | 'or';
  home_language: string;
  region: string;
  learning_goal: string;
} = {
  name: '',
  grade: 9,
  language: 'or',
  home_language: 'Kui',
  region: '',
  learning_goal: '',
};

export function HomePage() {
  const { language, t, setLanguage } = useLanguage();
  const { session } = useAuth();
  const localDemo = isLocalDemoSession(session);
  const navigate = useNavigate();
  const [form, setForm] = useState(() => ({ ...defaultForm, language }));
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm((current) => current.language === language ? current : { ...current, language });
  }, [language]);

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
    void loadStudentProfile(session.user.id).then(({ profile, stale: isStale }) => {
      if (!active) return;
      setForm({
        name: profile.name,
        grade: profile.grade,
        language: profile.language,
        home_language: profile.home_language,
        region: profile.region,
        learning_goal: profile.learning_goal,
      });
      setStale(isStale);
    }).catch((reason: unknown) => {
      if (active && !(reason instanceof ApiError && reason.status === 404)) {
        setError(reason instanceof Error ? reason.message : t('profileLoadError'));
      }
    });
    return () => { active = false; };
  }, [session?.user.id, online]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await saveStudentProfile(form);
      if (session) rememberStudentId(session.user.id, response.student_id);
      setLanguage(form.language);
      navigate('/student');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('saveProfileError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="panel welcome-form">
        <div className="page-eyebrow"><Globe2 size={14} style={{ display: 'inline', marginRight: 6 }} />{t('navProfile')}</div>
        <h1 className="page-heading" style={{ fontSize: 30 }}>{t('profileTitle')}</h1>
        <p className="page-subtitle">{t('profileSubtitle')}</p>
          {stale && <p className="section-caption" role="status">{t('staleProfileData')}</p>}
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="student-name">{t('profileName')}</label>
            <input
              id="student-name"
              value={form.name}
              required
              minLength={2}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="student-grade">{t('profileGrade')}</label>
              <input
                id="student-grade"
                type="number"
                min={6}
                max={12}
                value={form.grade}
                onChange={(event) => setForm({ ...form, grade: Number(event.target.value) })}
              />
            </div>
            <div>
              <label htmlFor="student-language">{t('profileLanguage')}</label>
              <select
                id="student-language"
                value={form.language}
                onChange={(event) => {
                  const selected = event.currentTarget.value;
                  if (selected === 'en' || selected === 'or') setForm({ ...form, language: selected });
                }}
              >
                <option value="or">{t('homeLanguageOdia')}</option>
                <option value="en">{t('homeLanguageEnglish')}</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="home-language">{t('homeLanguage')}</label>
            <select
              id="home-language"
              required
              value={form.home_language}
              onChange={(event) => setForm({ ...form, home_language: event.target.value })}
            >
              <option value="Kui">{t('homeLanguageKui')}</option>
              <option value="Odia">{t('homeLanguageOdia')}</option>
              <option value="English">{t('homeLanguageEnglish')}</option>
            </select>
            <p className="section-caption">{t('homeLanguageHelp')}</p>
          </div>
          <div>
            <label htmlFor="student-region">{t('region')}</label>
            <input
              id="student-region"
              value={form.region}
              required
              onChange={(event) => setForm({ ...form, region: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="learning-goal">{t('learningGoal')}</label>
            <textarea
              id="learning-goal"
              rows={3}
              value={form.learning_goal}
              required
              onChange={(event) => setForm({ ...form, learning_goal: event.target.value })}
            />
          </div>

          {error ? <p className="error-panel" role="alert">{error}</p> : null}

          <button
            type="submit"
            disabled={loading || (!online && !localDemo)}
            className="primary-button"
          >
            {loading ? t('savingProfile') : !online && !localDemo ? t('connectToSave') : t('saveProfile')}
            <ArrowRight size={18} />
          </button>
        </form>
    </div>
  );
}
