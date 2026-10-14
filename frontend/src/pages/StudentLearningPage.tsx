import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Award, CheckCircle2, Download, Globe2, Save, Sparkles, Target, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LearningCompanion } from '../components/avatar/LearningCompanion';
import { ApiError, generateNotes, submitAssessment } from '../lib/api';
import { speakWithSystemVoice } from '../lib/speechSynthesis';
import { cacheLesson, getCachedLesson, getLatestOfflineAssessment, getRememberedStudentId, queueLearningEvent, saveOfflineAssessment, syncQueuedEvents } from '../lib/offline';
import type { AssessmentResult, LearningPlan, StudentProfile } from '../types';
import { useLanguage } from '../i18n';
import { useAuth } from '../components/auth/AuthProvider';
import { loadLearningPlan, loadStudentProfile } from '../lib/studentData';

function evaluateOfflineAnswers(plan: LearningPlan, answers: Record<string, string>): AssessmentResult {
  const results = plan.lesson.questions.map((question, index) => {
    const answer = answers[String(index)] ?? '';
    const equivalent = equivalentNumericAnswer(answer, question.answer);
    return {
      question: question.question,
      your_answer: answer,
      correct_answer: question.answer,
      is_correct: answer.trim().toLocaleLowerCase() === question.answer.trim().toLocaleLowerCase() || equivalent,
    };
  });
  const correct = results.filter((result) => result.is_correct).length;
  const score = Math.round((correct / (results.length || 1)) * 100);
  const newMastery = Math.max(0, Math.min(100, Math.round((plan.mastery * 0.6) + (score * 0.4))));
  const action = newMastery < 50 ? 'practice' : newMastery < 80 ? 'assessment' : 'challenge';
  return {
    student_id: plan.student_id,
    topic: plan.topic,
    score,
    correct,
    total: results.length,
    previous_mastery: plan.mastery,
    new_mastery: newMastery,
    next_recommendation: {
      topic: plan.title,
      topic_id: plan.topic,
      action,
      reason: plan.language === 'or'
        ? action === 'practice'
          ? 'ଆଗକୁ ବଢ଼ିବା ପୂର୍ବରୁ ଏହି ଧାରଣାକୁ ପୁଣି ପଢ଼ନ୍ତୁ।'
          : action === 'assessment'
            ? 'ଛୋଟ ପରୀକ୍ଷା ଏହି ଦକ୍ଷତାକୁ ମଜବୁତ କରିବ।'
            : 'ଆପଣ ନୂଆ ଆହ୍ୱାନ ପାଇଁ ପ୍ରସ୍ତୁତ।'
        : action === 'practice'
          ? 'Review this concept before moving ahead.'
          : action === 'assessment'
            ? 'A short quiz will strengthen this skill.'
            : 'You are ready for a new challenge.',
      summary: plan.summary,
      language: plan.language,
    },
    summary: plan.language === 'or'
      ? score >= 70 ? 'ଭଲ କରିଛନ୍ତି! ପରବର୍ତ୍ତୀ ଆହ୍ୱାନକୁ ଯାଆନ୍ତୁ।' : 'ଧାରଣା ପୁଣି ପଢ଼ି ଅଭ୍ୟାସ ପ୍ରଶ୍ନ କରନ୍ତୁ।'
      : score >= 70 ? 'Great job! Move to the next challenge.' : 'Review the concept and retry the practice set.',
    results,
  };
}

function equivalentNumericAnswer(left: string, right: string) {
  const parse = (value: string): [bigint, bigint] | undefined => {
    const fraction = value.trim().match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
    if (fraction) {
      const denominator = BigInt(fraction[2]);
      return denominator === 0n ? undefined : [BigInt(fraction[1]), denominator];
    }
    const decimal = value.trim().match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
    if (!decimal) return undefined;
    const digits = decimal[3] ?? '';
    const denominator = 10n ** BigInt(digits.length);
    const numerator = BigInt(`${decimal[1]}${decimal[2]}${digits}`);
    return [numerator, denominator];
  };
  const leftValue = parse(left);
  const rightValue = parse(right);
  return Boolean(leftValue && rightValue && leftValue[0] * rightValue[1] === rightValue[0] * leftValue[1]);
}

export function StudentLearningPage() {
  const { language: interfaceLanguage, t } = useLanguage();
  const { session } = useAuth();
  const { topic } = useParams<{ topic: string }>();
  const [studentId, setStudentId] = useState<string>(() => session ? getRememberedStudentId(session.user.id) : '');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [plan, setPlan] = useState<LearningPlan | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [assessment, setAssessment] = useState<AssessmentResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [attemptId, setAttemptId] = useState<string>(() => crypto.randomUUID());
  const [assessmentAttempted, setAssessmentAttempted] = useState(false);
  const [assessmentPendingSync, setAssessmentPendingSync] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const updateNetwork = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    return () => {
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
    };
  }, []);

  useEffect(() => {
    const restoreSyncedState = (event: Event) => {
      const detail = (event as CustomEvent<{ studentId: string; synced: number }>).detail;
      if (detail.studentId !== studentId || !topic) return;
      void getLatestOfflineAssessment(studentId, topic, interfaceLanguage).then((saved) => {
        if (saved?.attempt_id === attemptId) setAssessmentPendingSync(!saved.synced);
      }).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
      });
    };
    window.addEventListener('sikhyasetu:sync-complete', restoreSyncedState);
    return () => window.removeEventListener('sikhyasetu:sync-complete', restoreSyncedState);
  }, [attemptId, interfaceLanguage, studentId, t, topic]);

  useEffect(() => {
    let active = true;
    const scopedStudentId = session ? getRememberedStudentId(session.user.id) : studentId;
    setStudentId(scopedStudentId);
    const restoreAttempt = async (loadedPlan: LearningPlan, currentStudentId: string) => {
      try {
        const saved = await getLatestOfflineAssessment(currentStudentId, loadedPlan.topic, loadedPlan.language);
        if (!active || !saved) return;
        setAnswers(saved.answers);
        setAttemptId(saved.attempt_id);
        setAssessment(saved.result);
        setAssessmentAttempted(true);
        setAssessmentPendingSync(!saved.synced);
        setPlan({ ...loadedPlan, mastery: saved.result.new_mastery });
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : t('offlineLoadError'));
      }
    };
    const load = async () => {
      setLoading(true);
      setError(null);
      setProfile(null);
      setPlan(null);
      setAssessment(null);
      setAssessmentPendingSync(false);
      setAssessmentAttempted(false);
      setAttemptId(crypto.randomUUID());
      setAnswers({});
      setQuestionIndex(0);
      const cachedPlan = topic ? await getCachedLesson(scopedStudentId, topic, interfaceLanguage) : undefined;
      try {
        if (!session) throw new Error('Sign in to open student lessons.');
        const { profile: studentInfo, stale: profileStale } = await loadStudentProfile(session.user.id);
        const currentStudentId = studentInfo.student_id;
        setStudentId(currentStudentId);
        const { plan: nextPlan, stale: planStale } = await loadLearningPlan(currentStudentId, interfaceLanguage, topic);
        if (active) {
          setProfile(studentInfo);
          setPlan(nextPlan);
          if (profileStale || planStale) setIsOffline(!navigator.onLine);
          if (profileStale || planStale) setError(interfaceLanguage === 'or'
            ? 'ଆପଣ ଏହି ଡିଭାଇସ୍‌ରେ ସଂରକ୍ଷିତ ପ୍ରୋଫାଇଲ୍ ଓ ପାଠ ଦେଖୁଛନ୍ତି। ପରୀକ୍ଷା ଫଳ ସଂଯୋଗ ଫେରିଲେ ସମନ୍ୱୟ ହେବ।'
            : 'You are viewing profile and lesson data saved on this device. Quiz results will sync when connected.');
          await restoreAttempt(nextPlan, currentStudentId);
        }
      } catch (err) {
        if (active && cachedPlan) {
          setProfile(null);
          setPlan(cachedPlan);
          setIsOffline(!navigator.onLine);
          setError((!navigator.onLine && interfaceLanguage === 'or')
            ? 'ଆପଣ ଏହି ଡିଭାଇସ୍‌ରେ ସଂରକ୍ଷିତ ପାଠ ପଢ଼ୁଛନ୍ତି। ଅନଲାଇନ୍ ପରୀକ୍ଷାର ଫଳ ସଂଯୋଗ ଫେରିଲେ ପଠାଯିବ।'
            : (!navigator.onLine
              ? 'You are viewing this lesson saved on this device. Your assessment will sync when connected.'
              : 'The learning service is unavailable. You are viewing the saved lesson; any submitted quiz will remain on this device until it can be confirmed.'));
          await restoreAttempt(cachedPlan, scopedStudentId);
        } else if (active) {
            setError(err instanceof Error ? err.message : t('lessonFallback'));
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => { active = false; };
  }, [interfaceLanguage, session?.user.id, studentId, topic]);

  const progressAverage = useMemo(() => {
    if (!profile?.skills?.length) return 0;
    const total = profile.skills.reduce((sum, item) => sum + item.mastery, 0);
    return Math.round(total / profile.skills.length);
  }, [profile]);

  const handleSelect = (index: number, choice: string) => {
    setAnswers((current) => ({ ...current, [String(index)]: choice }));
  };

  const handleSubmit = async () => {
    if (!plan || submitting || assessment) return;

    setAssessmentAttempted(true);
    setSubmitting(true);
    setError(null);
    try {
      let result: AssessmentResult;
      let pendingSync = false;
      if (isOffline) {
        result = evaluateOfflineAnswers(plan, answers);
        await saveOfflineAssessment({
          event_id: attemptId,
          student_id: studentId,
          event_type: 'assessment_completed',
          topic: plan.topic,
          score: result.score,
          detail: result.summary,
          language: plan.language,
        }, result, answers);
      } else {
        try {
          result = await submitAssessment({
            attempt_id: attemptId,
            student_id: studentId,
            topic: plan.topic,
            language: plan.language,
            answers,
          });
        } catch (reason) {
          const retryable = reason instanceof TypeError
            || (reason instanceof ApiError && (reason.status === 408 || reason.status === 429 || reason.status >= 500));
          if (!retryable) throw reason;
          result = evaluateOfflineAnswers(plan, answers);
          await saveOfflineAssessment({
            event_id: attemptId,
            student_id: studentId,
            event_type: 'assessment_completed',
            topic: plan.topic,
            score: result.score,
            detail: result.summary,
            language: plan.language,
          }, result, answers);
          pendingSync = true;
        }
      }
      if (isOffline) pendingSync = true;
      setAssessment(result);
      setAssessmentPendingSync(pendingSync);
      setPlan({
        ...plan,
        mastery: result.new_mastery,
      });
      await cacheLesson({ ...plan, mastery: result.new_mastery });
      if (pendingSync) setError(t('assessmentPendingSync'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('verifyCodeError'));
      setAssessmentAttempted(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateNotes = async () => {
    if (!plan) return;
    try {
      const note = await generateNotes(studentId, plan.topic, plan.language);
      const { downloadNotesPdf } = await import('../lib/notesPdf');
      await downloadNotesPdf(note.content, plan.language, `${plan.topic}-notes.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate notes');
    }
  };

  const handleSaveProgress = async () => {
    if (!plan) return;
    await queueLearningEvent({
      student_id: studentId,
      event_type: 'save_progress',
      topic: plan.topic,
      score: assessment?.score ?? 0,
      detail: t('progressSavedLocally'),
    });
    if (navigator.onLine) {
      try {
        const { failures } = await syncQueuedEvents(studentId, true);
        if (failures.length) setError(`${t('progressSavedOffline')} ${failures[0]}`);
      } catch (reason) {
        setError(reason instanceof Error
          ? `Progress is saved on this device and will sync later: ${reason.message}`
          : t('progressSavedOffline'));
      }
    }
  };

  const speakLesson = () => {
    if (plan) {
      const playback = speakWithSystemVoice(plan.lesson.concept, plan.language);
      if (!playback.started) {
        setError(playback.reason === 'voice-unavailable'
          ? plan.language === 'or' ? t('noOdiaVoice') : t('noEnglishVoice')
          : t('speechUnavailable'));
      }
    }
  };

  if (loading && !plan) {
    return <div className="panel" style={{ padding: 24 }}>{t('lessonLoading')}</div>;
  }

  if (!plan) {
    return <div className="error-panel" role="alert">{error ?? t('lessonFallback')} <Link to="/explore">{t('exploreLearning')}</Link></div>;
  }

  return (
    <div>
      <div className="page-eyebrow"><Link to="/explore">{t('learningWorldTitle')}</Link> &nbsp; / &nbsp; {plan.lesson.skill} &nbsp; / &nbsp; {t('navQuests')}</div>
      <div style={{ display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-heading">{plan.title}</h1>
          <p className="page-subtitle">{interfaceLanguage === 'or' ? t('lessonIntro') : t('lessonIntro')}</p>
        </div>
        <div className="lesson-actions" style={{ marginTop: 0 }}>
          <button onClick={handleGenerateNotes} className="secondary-button"><Download size={15} /> {t('notes')}</button>
          <button onClick={handleSaveProgress} className="secondary-button"><Save size={15} /> {t('save')}</button>
          <Link to="/ask" className="secondary-button"><Sparkles size={15} /> {t('navAsk')}</Link>
        </div>
      </div>

      {error && <div className="error-panel" role="status" style={{ marginTop: 17 }}>{error}</div>}

      <div className="lesson-layout">
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel lesson-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div className="page-eyebrow">{plan.language === 'or' ? t('lessonLanguageOdia') : t('lessonLanguageEnglish')}</div>
              <h2 className="section-heading" style={{ marginTop: 5 }}>{t('lessonBigIdea')}</h2>
            </div>
            <button className="secondary-button" onClick={speakLesson}><Volume2 size={15} /> {t('listen')}</button>
          </div>
          <div className="lesson-copy">{plan.lesson.concept}</div>
          <div className="lesson-question">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="page-eyebrow">{t('quickCheck')} · {questionIndex + 1} / {plan.lesson.questions.length}</span>
              <span className="section-caption">{Math.round(((questionIndex + 1) / plan.lesson.questions.length) * 100)}%</span>
            </div>
            <div className="progress-meter" style={{ margin: '8px 0 17px' }}><span style={{ width: `${((questionIndex + 1) / plan.lesson.questions.length) * 100}%` }} /></div>
            <h3 className="section-heading">{plan.lesson.questions[questionIndex]?.question}</h3>
            {plan.lesson.questions[questionIndex]?.choices.map((choice) => (
              <button key={choice} type="button" disabled={assessmentAttempted || Boolean(assessment)} onClick={() => handleSelect(questionIndex, choice)} className={`answer-option ${answers[String(questionIndex)] === choice ? 'selected' : ''}`}>
                {choice}
              </button>
            ))}
          </div>

          <div className="lesson-actions">
            <button disabled={questionIndex === 0} className="secondary-button" onClick={() => setQuestionIndex((index) => Math.max(0, index - 1))}><ArrowLeft size={15} /> {t('previous')}</button>
            {questionIndex < plan.lesson.questions.length - 1
              ? <button className="primary-button" onClick={() => setQuestionIndex((index) => Math.min(plan.lesson.questions.length - 1, index + 1))}>{t('nextQuestion')} <ArrowRight size={15} /></button>
              : <button disabled={Boolean(assessment) || submitting || Object.keys(answers).length < plan.lesson.questions.length} onClick={() => void handleSubmit()} className="primary-button"><CheckCircle2 size={16} /> {assessment ? t('assessmentComplete') : submitting ? t('submitting') : t('submitAnswers')}</button>}
          </div>
        </motion.section>

        <aside className="lesson-side">
          <section className="panel">
            <LearningCompanion compact message={plan.language === 'or' ? 'ଧୀରେ ଧୀରେ ପଢ଼। ତୁମେ ନିଶ୍ଚୟ ବୁଝିପାରିବ!' : 'Take your time. You can do this!'} language={plan.language} />
          </section>
          <section className="panel">
            <div className="page-eyebrow">{t('currentPlan')}</div>
            <h2 className="section-heading" style={{ marginTop: 7 }}>{plan.action.replaceAll('_', ' ')}</h2>
            <p className="section-caption" style={{ lineHeight: 1.7 }}>{plan.reason}</p>
            <div className="mini-stat-row"><span>{t('mastery')}</span><b>{plan.mastery}%</b></div>
            <div className="progress-meter" style={{ marginTop: 8 }}><span style={{ width: `${plan.mastery}%` }} /></div>
            <p className="section-caption" style={{ marginTop: 12 }}>{interfaceLanguage === 'or' ? 'ଏହି ପରାମର୍ଶ ଆପଣଙ୍କ ସଂରକ୍ଷିତ ପରୀକ୍ଷା ପ୍ରଗତି ଉପରେ ଆଧାରିତ।' : 'This recommendation is based on your saved assessment history.'}</p>
          </section>
          <section className="panel">
            <div className="section-heading"><Save size={15} style={{ display: 'inline', color: '#b69cff' }} /> {interfaceLanguage === 'or' ? 'ଶିକ୍ଷା ତଥ୍ୟ' : 'Learning data'}</div>
            <p className="section-caption">{isOffline
              ? (interfaceLanguage === 'or' ? 'ପାଠ ଅଫ୍‌ଲାଇନ୍‌ରେ ମିଳିବ। ଉତ୍ତର ସଂଯୋଗ ଫେରିଲେ ପଠାଯିବ।' : 'The lesson and quiz are available offline. Answers sync when your connection returns.')
              : (interfaceLanguage === 'or' ? 'ଆପଣଙ୍କ ପରୀକ୍ଷା ଶିକ୍ଷା ସେବାରେ ମୂଲ୍ୟାୟନ ହୋଇ ପ୍ରଗତିରେ ସଂରକ୍ଷିତ ହୁଏ।' : 'Your assessment is evaluated by the learning service and saved to your progress.')}</p>
            <div className="mini-stat-row"><span>{t('mastery')}</span><b>{progressAverage}%</b></div>
            {profile && <div className="mini-stat-row"><span>{t('experiencePoints')}</span><b>{profile.coins}</b></div>}
          </section>
          <Link to="/ask" className="secondary-button"><Sparkles size={15} /> {interfaceLanguage === 'or' ? 'ଏହି ପାଠ ବିଷୟରେ ମିତ୍ରଙ୍କୁ ପଚାରନ୍ତୁ' : 'Ask Mitra about this lesson'}</Link>

          {assessment ? (
            <section className="panel" style={{ padding: 18, borderColor: 'rgba(74,222,128,.32)' }}>
              <div className="page-eyebrow"><Award size={13} style={{ display: 'inline' }} /> {t('assessmentHeading')}</div>
              <div className="page-heading" style={{ fontSize: 33 }}>{assessment.score}%</div>
              <p className="section-caption">{assessment.correct} {t('correctOf')} {assessment.total}. {assessment.summary}</p>
              <p className="section-caption" role="status">
                {assessmentPendingSync ? t('assessmentPendingSync') : t('assessmentSynced')}
              </p>
              <div className="trace-disclaimer"><b>{t('nextStep')} {assessment.next_recommendation.action}</b><br />{assessment.next_recommendation.reason}</div>
              {assessment.score < 100 && (
                <div className="lesson-copy" style={{ marginTop: 12 }}>
                  <b>{t('reteaching')}</b>
                  <p>{assessment.reteaching || plan.lesson.concept}</p>
                </div>
              )}
              <div className="topic-list">
                {assessment.results.map((result, index) => (
                  <div className="topic-row" key={`${result.question}-${index}`}>
                    <span className="topic-emoji">{result.is_correct ? '✅' : '🌱'}</span>
                    <span className="topic-row-main"><b>{result.is_correct ? t('niceWork') : t('reviewAnswer')}</b><small>{result.is_correct ? result.your_answer : `${interfaceLanguage === 'or' ? 'ଆପଣଙ୍କ ଉତ୍ତର' : 'Your answer'}: ${result.your_answer || '—'} · ${interfaceLanguage === 'or' ? 'ଠିକ୍ ଉତ୍ତର' : 'Answer'}: ${result.correct_answer}`}</small></span>
                  </div>
                ))}
              </div>
              <Link to={`/lesson/${assessment.next_recommendation.topic_id}`} className="primary-button" style={{ marginTop: 13 }}>{t('continueLearning')} <ArrowRight size={14} /></Link>
            </section>
          ) : null}
          {error && <div className="error-panel" role="alert">{error}</div>}
          {!isOffline && <span className="section-caption"><Globe2 size={12} style={{ display: 'inline' }} /> Connected · progress updates when you submit</span>}
          {isOffline && <span className="section-caption"><Target size={12} style={{ display: 'inline' }} /> Offline lesson · save locally and sync later</span>}
          <span className="section-caption" style={{ display: 'none' }}><Download size={12} /></span>
        </aside>
      </div>

    </div>
  );
}
