import { ArrowUpRight, LockKeyhole, Mountain, Sprout, TreePine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StudentProfile } from '../types';
import { getTopicLabel, useLanguage } from '../i18n';
import { loadStudentProfile } from '../lib/studentData';
import { useAuth } from '../components/auth/AuthProvider';

const emoji: Record<string, string> = {
  fractions: '🧩',
  force: '🌬️',
  'cell-structure': '🧬',
  biodiversity: '🦋',
  gravitation: '🌍',
};

export function LearningWorldPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!session) return;
    loadStudentProfile(session.user.id)
      .then(({ profile: student, stale: isStale }) => {
        setProfile(student);
        setStale(isStale);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t('onlineConnectionError')));
  }, [session?.user.id]);

  const skills = profile?.skills ?? [];
  const math = skills.filter((skill) => skill.skill_name === 'mathematics');
  const science = skills.filter((skill) => skill.skill_name === 'science');

  return (
    <div>
      <div className="page-eyebrow">{t('learningWorldEyebrow')}</div>
      <h1 className="page-heading">{t('learningWorldTitle')} <span aria-hidden="true">🗺️</span></h1>
      <p className="page-subtitle">{t('learningWorldSubtitle')}</p>
      {stale && <p className="section-caption" role="status">{t('staleLearningData')}</p>}
      {error && <div className="error-panel" role="alert">{t('noProgressMap')} {error}</div>}
      {!profile && !error && <div className="panel" style={{ marginTop: 22, padding: 20 }}>{t('profileLoadingTopics')}</div>}
      {profile && (
        <div className="world-grid">
          <section className="panel world-card">
            <div className="world-card-top">
              <div className="world-illustration">🌳</div>
              <div><h2>{t('scienceGarden')}</h2><p>{t('scienceGardenSubtitle')}</p></div>
              <TreePine size={18} style={{ marginLeft: 'auto', color: '#70e3bd' }} />
            </div>
            <div className="topic-list">
              {science.map((skill) => (
                <Link key={skill.topic} to={`/lesson/${skill.topic}`} className="topic-row">
                  <span className="topic-emoji">{emoji[skill.topic] ?? '🔬'}</span>
                  <span className="topic-row-main"><b>{getTopicLabel(skill.topic, language)}</b><small>{skill.mastery >= 80 ? t('bloomingChallenge') : skill.mastery >= 50 ? t('growingPractice') : skill.attempts ? t('needsCare') : t('newSeed')}</small><span className="progress-meter" style={{ display: 'block', marginTop: 7 }}><span style={{ width: `${skill.mastery}%` }} /></span></span>
                  <span className="topic-progress">{skill.mastery}% <ArrowUpRight size={12} style={{ display: 'inline' }} /></span>
                </Link>
              ))}
              {science.length === 0 && <p className="section-caption">{t('noProgressYet')}</p>}
            </div>
          </section>
          <section className="panel world-card">
            <div className="world-card-top">
              <div className="world-illustration" style={{ background: 'radial-gradient(circle at 30% 25%, #8e6c43, #392665)' }}>⛰️</div>
              <div><h2>{t('mathMountain')}</h2><p>{t('mathMountainSubtitle')}</p></div>
              <Mountain size={18} style={{ marginLeft: 'auto', color: '#f1c56a' }} />
            </div>
            <div className="topic-list">
              {math.map((skill) => (
                <Link key={skill.topic} to={`/lesson/${skill.topic}`} className="topic-row">
                  <span className="topic-emoji">{emoji[skill.topic] ?? '➗'}</span>
                  <span className="topic-row-main"><b>{getTopicLabel(skill.topic, language)}</b><small>{skill.mastery >= 80 ? t('bloomingChallenge') : skill.mastery >= 50 ? t('growingPractice') : skill.attempts ? t('needsCare') : t('newSeed')}</small><span className="progress-meter" style={{ display: 'block', marginTop: 7 }}><span style={{ width: `${skill.mastery}%` }} /></span></span>
                  <span className="topic-progress">{skill.mastery}% <ArrowUpRight size={12} style={{ display: 'inline' }} /></span>
                </Link>
              ))}
              {math.length === 0 && <p className="section-caption">{t('mathLessonsEmpty')}</p>}
            </div>
          </section>
          <section className="panel" style={{ gridColumn: '1 / -1', padding: 18 }}>
            <div className="section-heading"><Sprout size={17} style={{ display: 'inline', color: '#4ade80' }} /> {t('gardenKey')}</div>
            <p className="section-caption">{t('gardenKeyText')}</p>
            <div className="section-caption"><LockKeyhole size={12} style={{ display: 'inline' }} /> {t('learningUnlocked')}</div>
          </section>
        </div>
      )}
    </div>
  );
}
