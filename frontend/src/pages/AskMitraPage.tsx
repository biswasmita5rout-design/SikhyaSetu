import { Check, LoaderCircle, Mic, MicOff, Save, Send, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LearningCompanion } from '../components/avatar/LearningCompanion';
import { askAgent, fetchHealth, synthesizeSpeech } from '../lib/api';
import { playBase64Audio, stopBase64Audio, type AudioPlayback } from '../lib/audio';
import type { AgentContextMessage, AgentResponse, StudentProfile } from '../types';
import { useLanguage } from '../i18n';
import { cacheMitraExchange, getMitraExchanges, getRememberedStudentId } from '../lib/offline';
import { answerFromCachedCurriculum } from '../lib/offlineMitra';
import { loadStudentProfile } from '../lib/studentData';
import { useAuth } from '../components/auth/AuthProvider';
import { createSpeechRecognition, speechRecognitionFailure, type SpeechRecognitionFailure, type SpeechRecognitionLike } from '../lib/speechRecognition';
import { speakWithSystemVoice, toggleSystemSpeech, stopSystemSpeech } from '../lib/speechSynthesis';
import { MitraFocusMonitor } from '../components/focus/MitraFocusMonitor';

const prompts = [
  { label: 'Explain gravitation', text: 'What is gravitation?' },
  { label: 'Help with fractions', text: 'Can you explain fractions?' },
  { label: 'What is a cell?', text: 'What is a cell?' },
];
type AiAvailability = 'checking' | 'configured' | 'missing-key' | 'unavailable';

export function AskMitraPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const [studentId, setStudentId] = useState(() => session ? getRememberedStudentId(session.user.id) : '');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AgentResponse | null>(null);
  const [conversation, setConversation] = useState<AgentContextMessage[]>([]);
  const [savedExchanges, setSavedExchanges] = useState<Awaited<ReturnType<typeof getMitraExchanges>>>([]);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [answerRequestId, setAnswerRequestId] = useState('');
  const [answerSaved, setAnswerSaved] = useState(false);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [aiAvailability, setAiAvailability] = useState<AiAvailability>('checking');
  const [error, setError] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechInputNotice, setSpeechInputNotice] = useState<string | null>(null);
  const [speechPaused, setSpeechPaused] = useState(false);
  const audioRef = useRef<AudioPlayback | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConversation([]);
    setAnswer(null);
    setAnswerSaved(false);
    setPendingQuestion('');
    setProfile(null);
    setProfileLoading(true);
    let active = true;
    if (!session) {
      setProfileLoading(false);
      return;
    }
    loadStudentProfile(session.user.id).then(async ({ profile: student }) => {
      if (!active) return;
      setStudentId(student.student_id);
      setProfile(student);
      const exchanges = await getMitraExchanges(student.student_id);
      if (!active) return;
      setSavedExchanges(exchanges);
      const languageExchanges = exchanges.filter((exchange) => exchange.response.language === language);
      setSavedExchanges(languageExchanges);
      const messages = languageExchanges.flatMap((exchange) => [
        { role: 'user' as const, content: exchange.question },
        { role: 'assistant' as const, content: exchange.response.answer },
      ]);
      setConversation(messages.slice(-40));
      const latest = languageExchanges.at(-1);
      if (latest) {
        setAnswer({
          ...latest.response,
          language,
          source: 'saved_offline',
          saved_from: latest.response.saved_from ?? (latest.response.source === 'saved_offline' ? 'local_curriculum' : latest.response.source),
        });
        setAnswerRequestId(latest.request_id);
        setAnswerSaved(true);
        setPendingQuestion('');
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      setProfile(null);
      setError(reason instanceof Error ? reason.message : t('onlineConnectionError'));
    }).finally(() => { if (active) setProfileLoading(false); });
    return () => { active = false; };
  }, [session?.user.id, online, language]);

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
    let active = true;
    if (!online) {
      setAiAvailability('unavailable');
      return () => { active = false; };
    }
    setAiAvailability('checking');
    fetchHealth().then(({ ai_available: aiAvailable }) => {
      if (active) setAiAvailability(aiAvailable ? 'configured' : 'missing-key');
    }).catch(() => {
      if (active) setAiAvailability('unavailable');
    });
    return () => { active = false; };
  }, [online]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [answer, conversation, loading]);

  useEffect(() => () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.abort();
  }, []);

  const startSpeechInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    if (!window.isSecureContext) {
      setSpeechInputNotice(t('speechInputSecureContext'));
      return;
    }

    const recognition = createSpeechRecognition(language);
    if (!recognition) {
      setSpeechInputNotice(t('speechInputUnsupported'));
      return;
    }

    setSpeechInputNotice(t('speechInputListening'));
    recognitionRef.current = recognition;
    let transcriptReceived = false;
    let recognitionFailed = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript.trim();
      if (!transcript) {
        setSpeechInputNotice(t('speechInputNoTranscript'));
        return;
      }
      transcriptReceived = true;
      setQuestion((current) => current ? `${current.trim()} ${transcript}` : transcript);
      setSpeechInputNotice(t('speechInputTranscriptReady'));
    };
    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      recognitionFailed = true;
      setSpeechInputNotice(speechInputErrorMessage(speechRecognitionFailure(event.error), t));
    };
    recognition.onend = () => {
      if (!transcriptReceived && !recognitionFailed) setSpeechInputNotice(t('speechInputNoTranscript'));
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setSpeechInputNotice(t('speechInputStartFailed'));
    }
  };

  const sendQuestion = async (value = question) => {
    const text = value.trim();
    if (!text || !studentId || !profile || loading) return;
    setQuestion('');
    setLoading(true);
    setError(null);
    setVoiceError(null);
    setSpeechInputNotice(null);
    setAnswer(null);
    setAnswerSaved(false);
    setPendingQuestion(text);
    const controller = new AbortController();
    const requestId = crypto.randomUUID();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      let result: AgentResponse;
      try {
        result = await askAgent(studentId, text, language, conversation.slice(-8), controller.signal, requestId);
      } catch (reason) {
        if (navigator.onLine && !(reason instanceof TypeError)) throw reason;
        result = await answerFromCachedCurriculum(studentId, text, language, profile, savedExchanges, conversation)
          ?? (() => { throw new Error(language === 'or'
            ? 'ଏହି ପ୍ରଶ୍ନର ଉତ୍ତର ଏହି ଡିଭାଇସ୍‌ରେ ସଂରକ୍ଷିତ ନାହିଁ। ପୂର୍ବରୁ ସଂରକ୍ଷିତ ଉତ୍ତର ବାଛନ୍ତୁ କିମ୍ବା ସଂଯୋଗ ଫେରିଲେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।'
            : 'That answer is not saved on this device. Choose a saved answer or reconnect and ask Mitra again.'); })();
      }
      setAnswerRequestId(requestId);
      setAnswer({ ...result, language });
      setConversation((current) => ([
        ...current,
        { role: 'user', content: text },
        { role: 'assistant', content: result.answer },
      ] satisfies AgentContextMessage[]).slice(-40));
    } catch (reason) {
      setError(reason instanceof Error && reason.name === 'AbortError'
        ? t('mitraTimedOut')
        : reason instanceof TypeError
          ? t('mitraUnavailable')
          : reason instanceof Error ? reason.message : t('mitraUnavailable'));
    } finally {
      window.clearTimeout(timeout);
      setPendingQuestion('');
      setLoading(false);
    }
  };

  const openSavedExchange = (index: number) => {
    const exchange = savedExchanges[index];
    if (!exchange) return;
    setQuestion('');
    setError(null);
    setAnswer({
      ...exchange.response,
      language,
      source: 'saved_offline',
      saved_from: exchange.response.saved_from ?? (exchange.response.source === 'saved_offline' ? 'local_curriculum' : exchange.response.source),
    });
    setAnswerRequestId(exchange.request_id);
    setAnswerSaved(true);
    setConversation(savedExchanges.slice(0, index + 1).flatMap((item) => [
      { role: 'user' as const, content: item.question },
      { role: 'assistant' as const, content: item.response.answer },
    ]).slice(-40));
  };

  const saveAnswer = async () => {
    if (!answer || !studentId || answerSaved || savingAnswer) return;
    setSavingAnswer(true);
    setError(null);
    try {
      await cacheMitraExchange({
        request_id: answerRequestId || crypto.randomUUID(),
        student_id: studentId,
        question: answer.question,
        response: answer,
      });
      setSavedExchanges(await getMitraExchanges(studentId));
      setAnswerSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? `${t('saveAnswerFailed')} ${reason.message}` : t('saveAnswerFailed'));
    } finally {
      setSavingAnswer(false);
    }
  };

  const stopSpeech = () => {
    audioRef.current?.stop();
    stopBase64Audio();
    audioRef.current = null;
    stopSystemSpeech();
    setSpeaking(false);
    setSpeechPaused(false);
  };

  const speakAnswer = async () => {
    if (!answer) return;
    if (speaking) {
      if (audioRef.current) {
        if (audioRef.current.paused) audioRef.current.resume();
        else audioRef.current.pause();
        setSpeechPaused(audioRef.current.paused);
      } else {
        setSpeechPaused(toggleSystemSpeech());
      }
      return;
    }
    stopSpeech();
    if (answer.language === 'or') {
      try {
        const audio = await synthesizeSpeech(answer.answer, answer.language);
        const playback = playBase64Audio(audio.audio_base64, audio.mime_type, () => {
          audioRef.current = null;
          setSpeaking(false);
          setSpeechPaused(false);
        }, () => {
          audioRef.current = null;
          setSpeaking(false);
          setVoiceError(t('speechFailed'));
        });
        audioRef.current = playback;
        setSpeaking(Boolean(playback));
        if (playback) {
          setVoiceError(t('sarvamVoiceUsed'));
          return;
        }
      } catch {
        // Use the browser voice when Sarvam is not configured or unavailable.
      }
    }
    const playback = speakWithSystemVoice(answer.answer, language, () => {
      setSpeaking(false);
      setSpeechPaused(false);
    }, () => {
      setVoiceError(t('speechFailed'));
    });
    setSpeaking(playback.started);
    if (!playback.started) {
      setVoiceError(playback.reason === 'voice-unavailable'
        ? answer.language === 'or' ? t('noOdiaVoice') : t('noEnglishVoice')
        : t('speechUnavailable'));
      return;
    }
    setVoiceError(playback.matchingVoiceAvailable ? t('installedVoice') : t('odiaVoiceFallback'));
  };

  return (
    <div>
      <div className="page-eyebrow">{t('askEyebrow')}</div>
      <h1 className="page-heading">{t('askMitraTitle')}</h1>
      <p className="page-subtitle">{t('askSubtitle')}</p>
      <div className="agent-layout">
        <section className="panel chat-panel">
          <div className="chat-head">
            <LearningCompanion compact message={language === 'or' ? 'ତୁମର ପ୍ରଶ୍ନ ପଚାର। ମିତ୍ର ସଂରକ୍ଷିତ ପାଠ ଓ ଶିକ୍ଷା ସେବାରୁ ସରଳ ଉତ୍ତର ଖୋଜିବ।' : 'Ask me. Mitra searches your lessons and learning service for a clear answer.'} language={language} />
            <div><h2>{t('companion')}</h2><span className="agent-status">● {
              !online ? t('mitraRequiresInternet')
                : aiAvailability === 'configured' ? t('aiConfigured')
                  : aiAvailability === 'missing-key' ? t('aiNeedsSetup')
                    : aiAvailability === 'unavailable' ? t('aiServiceUnavailable')
                      : t('checkingAi')
            }</span></div>
          </div>
          {online && aiAvailability === 'missing-key' && (
            <p className="section-caption" role="status" style={{ padding: '0 18px 12px' }}>{t('aiSetupNotice')}</p>
          )}
          <div className="chat-scroll" ref={scrollRef} aria-live="polite">
            {!conversation.length && !loading && !answer && (
              <div className="chat-message"><small>MITRA</small>{language === 'or' ? 'ନମସ୍କାର! ତୁମେ ଯେଉଁ ବିଷୟ ବୁଝିବାକୁ ଚାହୁଁଛ, ତାହା ପଚାର।' : `Hi ${profile?.name ?? 'there'}! What would you like to understand today?`}</div>
            )}
            {(answer ? conversation.slice(0, -1) : conversation).map((message, index) => <div className={`chat-message${message.role === 'user' ? ' user' : ''}`} key={`${index}:${message.role}`}><small>{message.role === 'user' ? language === 'or' ? 'ତୁମେ' : 'YOU' : language === 'or' ? 'ମିତ୍ର' : 'MITRA'}</small><span style={{ whiteSpace: 'pre-wrap' }}>{message.content}</span></div>)}
            {pendingQuestion && <div className="chat-message user"><small>{language === 'or' ? 'ତୁମେ' : 'YOU'}</small>{pendingQuestion}</div>}
            {loading && <div className="chat-message"><small>{language === 'or' ? 'ମିତ୍ର' : 'MITRA'} · {t('working')}</small><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><LoaderCircle size={15} className="animate-spin" /> {t('searchingProgress')}</span></div>}
            {answer && (
              <div className="chat-message">
                <small>{language === 'or' ? 'ମିତ୍ର' : 'MITRA'} · {t('mitraAnswer')}</small>
                <span style={{ whiteSpace: 'pre-wrap' }}>{answer.answer}</span>
                <button className={`secondary-button ${speaking ? 'speech-active' : ''}`} style={{ marginTop: 12 }} onClick={() => void speakAnswer()} aria-pressed={speaking && !speechPaused}><Volume2 size={14} /> {speaking ? speechPaused ? t('resumeSpeech') : t('pauseSpeech') : t('speakAnswer')}</button>
                <button className="secondary-button" style={{ marginTop: 12 }} onClick={() => void saveAnswer()} disabled={answerSaved || savingAnswer}>
                  {answerSaved ? <Check size={14} /> : <Save size={14} />}
                  {savingAnswer ? t('working') : answerSaved ? t('answerSaved') : t('saveAnswer')}
                </button>
                {voiceError && <span style={{ display: 'block', marginTop: 8, color: '#9ba9c4', fontSize: 9 }}>{voiceError}</span>}
              </div>
            )}
            {error && <div className="error-panel" role="alert">{t('mitraCouldNotAnswer')} {error}</div>}
          </div>
          <div className="suggestion-chips">
            {prompts.map((prompt, index) => <button key={prompt.label} className="suggestion-chip" onClick={() => void sendQuestion(prompt.text)} disabled={loading || profileLoading || !profile}>{language === 'or' ? ['ମାଧ୍ୟାକର୍ଷଣ ବୁଝାନ୍ତୁ', 'ଭଗ୍ନାଂଶରେ ସାହାଯ୍ୟ', 'କୋଷ କ’ଣ?'][index] : prompt.label}</button>)}
          </div>
          <form className="chat-compose" onSubmit={(event) => { event.preventDefault(); void sendQuestion(); }}>
            <textarea disabled={profileLoading || !profile} maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendQuestion(); } }} placeholder={language === 'or' ? t('askPlaceholderOdia') : t('askPlaceholderEnglish')} aria-label={t('askLearningQuestion')} />
            <button type="button" className={`secondary-button${listening ? ' speech-active' : ''}`} aria-label={listening ? t('speechInputStop') : t('speechInputStart')} aria-pressed={listening} title={listening ? t('speechInputStop') : t('speechInputStart')} disabled={profileLoading || !profile || loading} onClick={startSpeechInput}>{listening ? <MicOff size={16} /> : <Mic size={16} />}</button>
            <button type="submit" className="primary-button" aria-label={t('sendQuestion')} disabled={loading || profileLoading || !profile || !question.trim()}><Send size={16} /></button>
          </form>
          {speechInputNotice && <p className="section-caption" role="status" style={{ padding: '0 18px 12px' }}>{speechInputNotice}</p>}
        </section>

        <aside className="panel trace-panel">
          <MitraFocusMonitor language={language} />
          {savedExchanges.length > 0 && <section>
            <h2 className="section-heading" style={{ marginTop: 7 }}>{t('savedMitraResults')}</h2>
            <div className="topic-list">
              {[...savedExchanges].reverse().slice(0, 8).map((exchange) => {
                const index = savedExchanges.indexOf(exchange);
                return <button className="topic-row" type="button" key={exchange.request_id} onClick={() => openSavedExchange(index)}>
                  <span className="topic-emoji">💬</span><span className="topic-row-main"><b>{exchange.question}</b><small>{new Date(exchange.saved_at).toLocaleString()}</small></span>
                </button>;
              })}
            </div>
          </section>}
        </aside>
      </div>
    </div>
  );
}

function speechInputErrorMessage(
  failure: SpeechRecognitionFailure,
  translate: (key: 'speechInputPermissionDenied' | 'speechInputNoSpeech' | 'speechInputMicrophoneUnavailable' | 'speechInputNetwork' | 'speechInputLanguageUnsupported' | 'speechInputFailed') => string,
): string {
  switch (failure) {
    case 'permission-denied':
      return translate('speechInputPermissionDenied');
    case 'no-speech':
      return translate('speechInputNoSpeech');
    case 'microphone-unavailable':
      return translate('speechInputMicrophoneUnavailable');
    case 'network':
      return translate('speechInputNetwork');
    case 'language-unsupported':
      return translate('speechInputLanguageUnsupported');
    case 'unknown':
      return translate('speechInputFailed');
  }
}
