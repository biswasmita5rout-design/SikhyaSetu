import type { AppSession } from './demoAuth';
import type {
  AgentResponse,
  AssessmentResult,
  Language,
  LearningPlan,
  StudentEnrollment,
  StudentHistoryEvent,
  StudentProfile,
  TeacherDashboard,
} from '../types';

const DEMO_STORAGE_PREFIX = 'sikhyasetu-local-demo:';

const demoProfiles: Record<'student' | 'teacher', StudentProfile> = {
  student: {
    student_id: 'local-demo-student-01',
    name: 'Aarav Demo',
    grade: 9,
    language: 'or',
    home_language: 'Odia',
    region: 'Khordha',
    learning_goal: 'Build confidence in science and mathematics',
    coins: 240,
    streak: 5,
    skills: [
      { topic: 'fractions', skill_name: 'Fractions', mastery: 72, attempts: 4, last_practiced: '2026-10-14T09:00:00Z' },
      { topic: 'force', skill_name: 'Force and motion', mastery: 48, attempts: 2, last_practiced: '2026-10-13T09:00:00Z' },
      { topic: 'cell-structure', skill_name: 'Cell structure', mastery: 85, attempts: 5, last_practiced: '2026-10-12T09:00:00Z' },
      { topic: 'biodiversity', skill_name: 'Biodiversity', mastery: 30, attempts: 1, last_practiced: null },
    ],
  },
  teacher: {
    student_id: 'local-demo-teacher-01',
    name: 'Aarav Demo',
    grade: 9,
    language: 'or',
    home_language: 'Odia',
    region: 'Khordha',
    learning_goal: 'Build confidence in science and mathematics',
    coins: 240,
    streak: 5,
    skills: [
      { topic: 'fractions', skill_name: 'Fractions', mastery: 72, attempts: 4 },
      { topic: 'force', skill_name: 'Force and motion', mastery: 48, attempts: 2 },
      { topic: 'cell-structure', skill_name: 'Cell structure', mastery: 85, attempts: 5 },
      { topic: 'biodiversity', skill_name: 'Biodiversity', mastery: 30, attempts: 1 },
    ],
  },
};

const demoHistory: StudentHistoryEvent[] = [
  { event_type: 'assessment', topic: 'fractions', score: 80, created_at: '2026-10-14T09:00:00Z' },
  { event_type: 'lesson_completed', topic: 'cell-structure', score: 90, created_at: '2026-10-12T09:00:00Z' },
];

function createLearningPlan(studentId: string, language: 'en' | 'or', topic = 'force'): LearningPlan {
  const title = topic === 'fractions' ? 'Fractions in everyday life'
    : topic === 'cell-structure' ? 'Inside a living cell'
      : topic === 'biodiversity' ? 'Life around us'
        : topic === 'gravitation' ? 'Gravity and the universe'
          : 'Forces around us';
  const summary = topic === 'fractions'
    ? 'Explore how fractions help us share and compare parts of a whole.'
    : topic === 'cell-structure'
      ? 'Discover the parts of a cell and how they work together.'
      : topic === 'biodiversity'
        ? 'Explore the variety of living things and why ecosystems need them.'
        : topic === 'gravitation'
          ? 'Learn why objects attract each other and how gravity shapes motion.'
          : 'Discover how pushes and pulls change the motion of objects.';
  const questionsByTopic: Record<string, LearningPlan['lesson']['questions']> = {
    fractions: [
      { question: 'A whole is split into 4 equal parts. What fraction is one part?', choices: ['1/4', '4/1'], answer: '1/4' },
      { question: 'In 3/5, which number counts the selected parts?', choices: ['3', '5'], answer: '3' },
    ],
    'cell-structure': [
      { question: 'Which cell part directs many cell activities?', choices: ['Nucleus', 'Cell wall'], answer: 'Nucleus' },
      { question: 'What surrounds and protects the cell?', choices: ['Cell membrane', 'Vacuole'], answer: 'Cell membrane' },
    ],
    biodiversity: [
      { question: 'What does biodiversity describe?', choices: ['Variety of living things', 'Only the weather'], answer: 'Variety of living things' },
      { question: 'Which action helps protect biodiversity?', choices: ['Protecting habitats', 'Polluting rivers'], answer: 'Protecting habitats' },
    ],
    gravitation: [
      { question: 'What does gravity do to objects near Earth?', choices: ['Pulls them toward Earth', 'Pushes them into space'], answer: 'Pulls them toward Earth' },
      { question: 'Which property helps create gravitational attraction?', choices: ['Mass', 'Color'], answer: 'Mass' },
    ],
    force: [
      { question: 'What can a force do to an object?', choices: ['Change its motion', 'Change its name'], answer: 'Change its motion' },
      { question: 'Which is an example of a push?', choices: ['Pushing a door open', 'Watching a cloud'], answer: 'Pushing a door open' },
    ],
  };
  return {
    student_id: studentId,
    topic,
    title,
    language,
    mastery: getDemoStudentProfile('student').skills.find((skill) => skill.topic === topic)?.mastery ?? 48,
    action: 'learn',
    reason: 'A short practice lesson is a good next step for your learning journey.',
    summary,
    lesson: {
      id: `demo-${topic}-${language}`,
      title,
      summary,
      skill: topic === 'fractions' ? 'Mathematics' : 'Science',
      language,
      concept: summary,
      questions: questionsByTopic[topic] ?? questionsByTopic.force,
    },
  };
}

function createTeacherDashboard(): TeacherDashboard {
  const students = [
    demoProfiles.teacher,
    {
      ...demoProfiles.teacher,
      student_id: 'local-demo-teacher-02',
      name: 'Mira Demo',
      language: 'en' as const,
      coins: 180,
      streak: 3,
      skills: demoProfiles.teacher.skills.map((skill, index) => ({
        ...skill,
        mastery: [56, 35, 68, 78][index],
        attempts: index + 2,
      })),
    },
  ];
  const topics = ['fractions', 'force', 'cell-structure', 'biodiversity'];
  return {
    enrolled_students: students.length,
    active_learners: students.length,
    average_mastery: 62,
    topic_performance: topics.map((topic) => ({
      topic,
      average_mastery: Math.round(students.reduce((total, student) =>
        total + (student.skills.find((skill) => skill.topic === topic)?.mastery ?? 0), 0) / students.length),
      student_count: students.length,
    })),
    need_attention: [
      { student_id: 'local-demo-teacher-02', name: 'Mira Demo', weak_skill: 'force', mastery: 35 },
    ],
    recent_events: [
      { student_id: 'local-demo-teacher-01', event_type: 'assessment', topic: 'fractions', score: 80, created_at: demoHistory[0].created_at },
      { student_id: 'local-demo-teacher-02', event_type: 'lesson_completed', topic: 'force', score: 60, created_at: '2026-10-13T09:00:00Z' },
    ],
    students,
  };
}

export function createLocalDemoSession(role: 'student' | 'teacher'): AppSession {
  return {
    access_token: `local-demo-${role}-v1`,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    user: {
      id: `local-demo-${role}`,
      email: `${role}@local-demo.invalid`,
      app_metadata: { role },
    },
  };
}

export function isLocalDemoSession(session: AppSession | null): boolean {
  return (session?.user.id === 'local-demo-student' || session?.user.id === 'local-demo-teacher')
    && (session.user.app_metadata.role === 'student' || session.user.app_metadata.role === 'teacher')
    && session.access_token === `local-demo-${session.user.app_metadata.role}-v1`;
}

export function getDemoStudentProfile(role: 'student' | 'teacher'): StudentProfile {
  if (role === 'student') return readDemoValue('student-profile', demoProfiles.student);
  return structuredClone(demoProfiles[role]);
}

export function getDemoHistory(): StudentHistoryEvent[] {
  return readDemoValue('student-history', demoHistory);
}

export function getDemoLearningPlan(studentId: string, language: 'en' | 'or', topic?: string): LearningPlan {
  return createLearningPlan(studentId, language, topic);
}

export function getDemoTeacherDashboard(): TeacherDashboard {
  return createTeacherDashboard();
}

export function saveDemoStudentProfile(payload: StudentEnrollment) {
  const updated: StudentProfile = {
    ...getDemoStudentProfile('student'),
    ...payload,
    student_id: 'local-demo-student-01',
  };
  writeDemoValue('student-profile', updated);
  return {
    student_id: updated.student_id,
    name: updated.name,
    language: updated.language,
    grade: updated.grade,
  };
}

export function updateDemoStudentLanguage(language: Language) {
  const profile = getDemoStudentProfile('student');
  writeDemoValue('student-profile', { ...profile, language });
  return { student_id: profile.student_id, language };
}

export function answerDemoQuestion(studentId: string, question: string, language: Language): AgentResponse {
  const profile = getDemoStudentProfile('student');
  const normalized = question.toLowerCase();
  const topic = normalized.includes('fraction') || normalized.includes('ଭଗ୍ନାଂଶ')
    ? 'fractions'
    : normalized.includes('cell') || normalized.includes('କୋଷ')
      ? 'cell-structure'
      : normalized.includes('gravity') || normalized.includes('gravitation') || normalized.includes('ମାଧ୍ୟାକର୍ଷଣ')
        ? 'gravitation'
        : 'force';
  const answer = language === 'or'
    ? topic === 'fractions'
      ? 'ଭଗ୍ନାଂଶ ହେଉଛି ଏକ ସମ୍ପୂର୍ଣ୍ଣ ବସ୍ତୁର ସମାନ ଭାଗମାନଙ୍କ ମଧ୍ୟରୁ କିଛି ଭାଗ। ଏକ ରୁଟିକୁ ୪ଟି ସମାନ ଭାଗ କରି ୧ଟି ନେଲେ ତାହା ୧/୪।'
      : topic === 'cell-structure'
        ? 'କୋଷ ହେଉଛି ଜୀବମାନଙ୍କର ଅତି ଛୋଟ ମୌଳିକ ଏକକ। କୋଷଝିଲ୍ଲୀ ଏହାକୁ ଘେରି ରଖେ, କେନ୍ଦ୍ରକ ନିର୍ଦ୍ଦେଶ ଦିଏ ଏବଂ କୋଷଦ୍ରବ୍ୟରେ ଅନ୍ୟ ଅଂଶ ରହେ।'
        : topic === 'gravitation'
          ? 'ମାଧ୍ୟାକର୍ଷଣ ହେଉଛି ଭରଯୁକ୍ତ ବସ୍ତୁମାନଙ୍କ ମଧ୍ୟରେ ଆକର୍ଷଣ ବଳ। ପୃଥିବୀର ମାଧ୍ୟାକର୍ଷଣ ବସ୍ତୁଗୁଡ଼ିକୁ ତାହାର ପୃଷ୍ଠ ଆଡ଼କୁ ଟାଣେ।'
          : 'ବଳ ହେଉଛି ଏକ ଠେଲା ବା ଟଣା। ବଳ ଏକ ବସ୍ତୁର ଗତି, ଦିଗ କିମ୍ବା ଆକାର ବଦଳାଇପାରେ।'
    : topic === 'fractions'
      ? 'A fraction represents equal parts of a whole. For example, if a roti is shared into 4 equal pieces and you take 1, you have 1/4.'
      : topic === 'cell-structure'
        ? 'A cell is the smallest basic unit of living things. The cell membrane surrounds it, the nucleus directs its activities, and the cytoplasm holds its other parts.'
        : topic === 'gravitation'
          ? 'Gravitation is the attractive force between objects with mass. Earth’s gravity pulls objects toward its surface.'
          : 'A force is a push or a pull. It can change an object’s motion, direction, or shape.';
  return {
    student_id: studentId,
    question,
    language,
    answer,
    decision: {
      action: 'answer_from_local_demo',
      reason: 'Answered from the built-in local demo curriculum.',
      topic,
      mastery: profile.skills.find((skill) => skill.topic === topic)?.mastery ?? 0,
    },
    tools: [],
    source: 'local_curriculum',
  };
}

export function submitDemoAssessment(
  payload: { student_id: string; topic: string; language: Language; answers: Record<string, string> },
  plan: LearningPlan,
): AssessmentResult {
  const results = plan.lesson.questions.map((question, index) => {
    const answer = payload.answers[String(index)] ?? '';
    return {
      question: question.question,
      your_answer: answer,
      correct_answer: question.answer,
      is_correct: answer.trim().toLocaleLowerCase() === question.answer.trim().toLocaleLowerCase(),
    };
  });
  const correct = results.filter((result) => result.is_correct).length;
  const score = Math.round((correct / (results.length || 1)) * 100);
  const newMastery = Math.max(0, Math.min(100, Math.round(plan.mastery * 0.6 + score * 0.4)));
  const action = newMastery < 50 ? 'practice' : newMastery < 80 ? 'assessment' : 'challenge';
  const result: AssessmentResult = {
    student_id: payload.student_id,
    topic: payload.topic,
    score,
    correct,
    total: results.length,
    previous_mastery: plan.mastery,
    new_mastery: newMastery,
    next_recommendation: {
      topic: plan.title,
      topic_id: plan.topic,
      action,
      reason: action === 'practice' ? 'Review this concept before moving on.'
        : action === 'assessment' ? 'Try another short practice to strengthen this skill.'
          : 'You are ready for a new challenge.',
      summary: plan.summary,
      language: payload.language,
    },
    summary: score >= 70 ? 'Great job! Move to the next challenge.' : 'Review the concept and retry the practice set.',
    results,
  };
  if (payload.student_id === 'local-demo-student-01') {
    const profile = getDemoStudentProfile('student');
    writeDemoValue('student-profile', {
      ...profile,
      coins: profile.coins + correct * 10,
      skills: profile.skills.map((skill) => skill.topic === payload.topic
        ? { ...skill, mastery: newMastery, attempts: skill.attempts + 1, last_practiced: new Date().toISOString() }
        : skill),
    });
    writeDemoValue('student-history', [{
      event_type: 'assessment',
      topic: payload.topic,
      score,
      created_at: new Date().toISOString(),
      attempt_id: crypto.randomUUID(),
    }, ...getDemoHistory()]);
  }
  return result;
}

export function generateDemoNotes(topic: string, language: Language) {
  const title = topic === 'cell-structure' ? 'Cell structure'
    : topic === 'biodiversity' ? 'Biodiversity'
      : topic === 'fractions' ? 'Fractions'
        : topic === 'gravitation' ? 'Gravitation'
          : 'Force and motion';
  const keyIdea = topic === 'fractions'
    ? 'A fraction represents equal parts of a whole. The numerator counts selected parts and the denominator counts all equal parts.'
    : topic === 'cell-structure'
      ? 'The cell is the basic unit of life. Its main parts include the cell membrane, cytoplasm, and nucleus.'
      : topic === 'biodiversity'
        ? 'Biodiversity is the variety of plants, animals, and microorganisms found in an area.'
        : topic === 'gravitation'
          ? 'Gravitation is the attractive force between objects that have mass.'
          : 'A force is a push or pull that can change an object’s motion or shape.';
  const odiaIdea = topic === 'fractions'
    ? 'ଭଗ୍ନାଂଶ ଏକ ସମ୍ପୂର୍ଣ୍ଣ ବସ୍ତୁର ସମାନ ଭାଗକୁ ଦର୍ଶାଏ। ଲବ ନିଆଯାଇଥିବା ଭାଗ ଏବଂ ହର ସମୁଦାୟ ସମାନ ଭାଗ ଦର୍ଶାଏ।'
    : topic === 'cell-structure'
      ? 'କୋଷ ହେଉଛି ଜୀବନର ମୌଳିକ ଏକକ। କୋଷଝିଲ୍ଲୀ, କୋଷଦ୍ରବ୍ୟ ଓ କେନ୍ଦ୍ରକ ଏହାର ମୁଖ୍ୟ ଅଂଶ।'
      : topic === 'biodiversity'
        ? 'ଜୀବବିବିଧତା ହେଉଛି ଏକ ଅଞ୍ଚଳରେ ଥିବା ବିଭିନ୍ନ ଉଦ୍ଭିଦ, ପ୍ରାଣୀ ଓ ଅଣୁଜୀବର ବିବିଧତା।'
        : topic === 'gravitation'
          ? 'ମାଧ୍ୟାକର୍ଷଣ ହେଉଛି ଭର ଥିବା ବସ୍ତୁମାନଙ୍କ ମଧ୍ୟରେ ଆକର୍ଷଣ ବଳ।'
          : 'ବଳ ଏକ ଠେଲା ବା ଟଣା, ଯାହା ବସ୍ତୁର ଗତି କିମ୍ବା ଆକାର ବଦଳାଇପାରେ।';
  const content = language === 'or'
    ? `${title}\n\nମୁଖ୍ୟ ଧାରଣା\n${odiaIdea}\n\nପୁନରାବୃତ୍ତି\n• ମୁଖ୍ୟ ଶବ୍ଦଗୁଡ଼ିକ ଲେଖନ୍ତୁ।\n• ଏକ ଦୈନନ୍ଦିନ ଉଦାହରଣ ଦିଅନ୍ତୁ।`
    : `${title}\n\nKey idea\n${keyIdea}\n\nQuick review\n• Write down the key vocabulary.\n• Give one example from everyday life.`;
  return { topic, language, title, content };
}

export function acknowledgeDemoEvent(payload: {
  student_id: string;
  event_type: string;
  topic: string;
  score?: number | null;
  language?: Language;
  answers?: Record<string, string>;
}): { status: string; student_id: string; event_type: string; assessment?: AssessmentResult } {
  const event_type = payload.event_type === 'assessment_completed' ? 'assessment' : payload.event_type;
  let assessment: AssessmentResult | undefined;
  if (payload.event_type === 'assessment_completed' && payload.answers) {
    const language = payload.language ?? 'or';
    const plan = getDemoLearningPlan(payload.student_id, language, payload.topic);
    assessment = submitDemoAssessment({ ...payload, language, answers: payload.answers }, plan);
  }
  if (payload.student_id === 'local-demo-student-01') {
    if (!assessment) {
      writeDemoValue('student-history', [{
        event_type,
        topic: payload.topic,
        score: payload.score ?? null,
        created_at: new Date().toISOString(),
      }, ...getDemoHistory()]);
    }
  }
  return { status: 'synced', student_id: payload.student_id, event_type, ...(assessment ? { assessment } : {}) };
}

function readDemoValue<T>(key: string, fallback: T): T {
  const serialized = localStorage.getItem(`${DEMO_STORAGE_PREFIX}${key}`);
  if (!serialized) return structuredClone(fallback);
  try {
    return JSON.parse(serialized) as T;
  } catch (error) {
    localStorage.removeItem(`${DEMO_STORAGE_PREFIX}${key}`);
    throw new Error(`Saved local demo data "${key}" could not be read.`, { cause: error });
  }
}

function writeDemoValue<T>(key: string, value: T) {
  localStorage.setItem(`${DEMO_STORAGE_PREFIX}${key}`, JSON.stringify(value));
}
