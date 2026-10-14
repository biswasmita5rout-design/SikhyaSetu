import type { AgentContextMessage, AgentResponse, Language, StudentProfile } from '../types';
import { getCachedLessons, type SavedMitraExchange } from './offline';

const topicTerms: Record<string, string[]> = {
  fractions: ['fraction', 'numerator', 'denominator', 'ଭଗ୍ନାଂଶ', 'ଲବ', 'ହର'],
  force: ['force', 'motion', 'friction', 'newton', 'ବଳ', 'ଗତି', 'ଘର୍ଷଣ'],
  'cell-structure': ['cell', 'cells', 'nucleus', 'membrane', 'କୋଷ', 'ନ୍ୟୁକ୍ଲିୟସ'],
  biodiversity: ['biodiversity', 'ecosystem', 'habitat', 'species', 'ଜୀବବିବିଧତା', 'ପରିବେଶ'],
  gravitation: ['gravity', 'gravitation', 'weight', 'orbit', 'ଗୁରୁତ୍ୱାକର୍ଷଣ', 'ମାଧ୍ୟାକର୍ଷଣ'],
};

const followUpTerms = ['example', 'more', 'why', 'how', 'explain it', 'ଉଦାହରଣ', 'ଆଉ', 'କାହିଁକି', 'କିପରି'];

export async function answerFromCachedCurriculum(
  studentId: string,
  question: string,
  language: Language,
  profile: StudentProfile,
  exchanges: SavedMitraExchange[],
  conversation: AgentContextMessage[],
): Promise<AgentResponse | undefined> {
  const exact = [...exchanges].reverse().find((exchange) =>
    exchange.response.language === language && exchange.question.trim().toLocaleLowerCase() === question.trim().toLocaleLowerCase());
  if (exact) {
    return {
      ...exact.response,
      question,
      source: 'saved_offline',
      saved_from: exact.response.saved_from ?? (exact.response.source === 'saved_offline' ? 'local_curriculum' : exact.response.source),
      tools: [...exact.response.tools, {
        name: 'retrieve_saved_mitra_response',
        status: 'completed',
        result: { saved_at: exact.saved_at },
      }],
    };
  }

  const lessons = (await getCachedLessons(studentId)).filter((plan) => plan.language === language);
  const normalizedQuestion = question.toLocaleLowerCase();
  let plan = lessons.find((item) =>
    [item.title, ...(topicTerms[item.topic] ?? [])]
      .some((term) => normalizedQuestion.includes(term.toLocaleLowerCase())));

  if (!plan && followUpTerms.some((term) => normalizedQuestion.includes(term))) {
    const previousTopic = [...exchanges].reverse()
      .find((exchange) => exchange.response.language === language)
      ?.response.decision.topic;
    plan = lessons.find((item) => item.topic === previousTopic);
  }
  if (!plan && followUpTerms.some((term) => normalizedQuestion.includes(term))) {
    const previousTopic = [...conversation].reverse()
      .find((message) => message.role === 'assistant')
      ?.content;
    plan = lessons.find((item) =>
      previousTopic?.toLocaleLowerCase().includes(item.title.toLocaleLowerCase())
      || (topicTerms[item.topic] ?? []).some((term) => previousTopic?.toLocaleLowerCase().includes(term)));
  }
  if (!plan) return undefined;

  const mastery = profile.skills.find((skill) => skill.topic === plan.topic)?.mastery ?? plan.mastery;
  const action = mastery < 50 ? 'practice' : mastery < 80 ? 'assessment' : 'challenge';
  const firstQuestion = plan.lesson.questions[0];
  const choices = firstQuestion?.choices.map((choice, index) => `${String.fromCharCode(65 + index)}. ${choice}`).join('\n') ?? '';
  const answer = language === 'or'
    ? `${plan.lesson.summary}\n\n${plan.lesson.concept}\n\nଏହି ସଂରକ୍ଷିତ ପାଠରୁ ଅଭ୍ୟାସ କରନ୍ତୁ:\n${firstQuestion?.question ?? ''}\n${choices}`
    : `${plan.lesson.summary}\n\n${plan.lesson.concept}\n\nTry this question from your saved lesson:\n${firstQuestion?.question ?? ''}\n${choices}`;
  return {
    student_id: studentId,
    question,
    language,
    answer,
    decision: {
      action,
      reason: language === 'or'
        ? `ସଂରକ୍ଷିତ ପ୍ରଗତିରେ ଏହି ବିଷୟର ଦକ୍ଷତା ${mastery}% ଅଛି।`
        : `Your saved mastery for this topic is ${mastery}%.`,
      topic: plan.topic,
      mastery,
    },
    tools: [
      { name: 'search_cached_curriculum', status: 'completed', result: { matched_topic: plan.topic } },
      { name: 'inspect_saved_mastery', status: 'completed', result: { mastery } },
    ],
    source: 'local_curriculum',
  };
}
