export type Language = 'en' | 'or';

export interface StudentSkill {
  topic: string;
  skill_name: string;
  mastery: number;
  attempts: number;
  last_practiced?: string | null;
}

export interface StudentProfile {
  student_id: string;
  name: string;
  grade: number;
  language: Language;
  home_language: string;
  region: string;
  learning_goal: string;
  coins: number;
  streak: number;
  skills: StudentSkill[];
}

export interface StudentHistoryEvent {
  event_type: string;
  topic: string;
  score: number | null;
  created_at: string;
  attempt_id?: string;
}

export interface QuizQuestion {
  question: string;
  choices: string[];
  answer: string;
}

export interface LessonPlan {
  id: string;
  title: string;
  summary: string;
  skill: string;
  language: Language;
  concept: string;
  questions: QuizQuestion[];
}

export interface LearningPlan {
  student_id: string;
  topic: string;
  title: string;
  language: Language;
  mastery: number;
  action: string;
  reason: string;
  summary: string;
  lesson: LessonPlan;
}

export interface Recommendation {
  topic: string;
  topic_id: string;
  action: string;
  reason: string;
  summary: string;
  language: Language;
}

export interface AssessmentResult {
  student_id: string;
  topic: string;
  score: number;
  correct: number;
  total: number;
  previous_mastery: number;
  new_mastery: number;
  next_recommendation: Recommendation;
  summary: string;
  reteaching?: string;
  results: Array<{
    question: string;
    your_answer: string;
    correct_answer: string;
    is_correct: boolean;
  }>;
}

export interface TeacherDashboard {
  enrolled_students: number;
  active_learners: number;
  average_mastery: number;
  topic_performance: Array<{ topic: string; average_mastery: number; student_count: number }>;
  need_attention: Array<{ student_id: string; name: string; weak_skill: string; mastery: number }>;
  recent_events: Array<{ student_id: string; event_type: string; topic: string; score?: number | null; created_at: string }>;
  students: Array<{
    student_id: string;
    name: string;
    grade: number;
    language: Language;
    coins: number;
    streak: number;
    skills: Array<{ topic: string; skill_name: string; mastery: number; attempts: number; last_practiced?: string | null }>;
  }>;
}

export interface AgentToolExecution {
  name: string;
  status: 'completed';
  result: Record<string, string | number | null>;
}

export interface AgentResponse {
  student_id: string;
  question: string;
  language: Language;
  answer: string;
  decision: {
    action: string;
    reason: string;
    topic: string | null;
    mastery?: number;
  };
  tools: AgentToolExecution[];
  source: 'local_curriculum' | 'gemini' | 'saved_offline';
  saved_from?: 'local_curriculum' | 'gemini';
}

export interface AgentContextMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StudentEnrollment {
  name: string;
  grade: number;
  language: Language;
  home_language: string;
  region: string;
  learning_goal: string;
}
