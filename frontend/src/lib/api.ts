import type { AgentContextMessage, AgentResponse, AssessmentResult, Language, StudentEnrollment, StudentHistoryEvent, StudentProfile, TeacherDashboard, LearningPlan } from '../types';
import { readLocalDemoSession } from './demoAuth';
import { supabase } from './supabase';

const API_BASE = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ?? 'http://localhost:8000';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function getCurrentAuthenticatedUserId(): Promise<string | null> {
  const demoSession = readLocalDemoSession();
  if (demoSession) return demoSession.user.id;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user.id ?? null;
}

async function fetchJson<T>(input: string, init?: RequestInit, sessionAccessToken?: string): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new TypeError('Network unavailable');
  }
  const headers = new Headers(init?.headers);
  headers.set('Content-Type', 'application/json');
  const demoAccessToken = readLocalDemoSession()?.access_token;
  const { data: { session } } = !sessionAccessToken && !demoAccessToken && supabase
    ? await supabase.auth.getSession()
    : { data: { session: null } };
  const accessToken = sessionAccessToken ?? demoAccessToken ?? session?.access_token;
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  let response: Response;
  try {
    response = await fetchWithRetry(`${API_BASE}${input}`, {
      ...init,
      headers,
    });
  } catch {
    throw new ApiError('The learning service could not be reached. Please wait a moment and try again.', 0);
  }

  if (!response.ok) {
    const responseText = await response.text();
    let errorMessage = responseText || 'Request failed';
    try {
      const body = JSON.parse(responseText) as { detail?: unknown };
      if (typeof body.detail === 'string') {
        errorMessage = body.detail;
      } else if (Array.isArray(body.detail)) {
        const messages = body.detail.flatMap((item) => {
          if (!item || typeof item !== 'object' || !('msg' in item) || typeof item.msg !== 'string') return [];
          return [item.msg];
        });
        if (messages.length) errorMessage = messages.join('; ');
      }

    } catch {
      // Preserve a plain-text error response from an upstream service.
    }
    throw new ApiError(errorMessage, response.status);
  }

  return (await response.json()) as T;
}

async function fetchWithRetry(input: string, init: RequestInit, attempts = 2): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(input, init);
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function createLocalDemoSession(role: 'student' | 'teacher' = 'student') {
  return fetchJson<{
    access_token: string;
    expires_at: number;
    user: { id: string; email: string; app_metadata: { role: 'student' | 'teacher' } };
  }>(`/api/demo/session?role=${role}`, { method: 'POST' });
}

export async function fetchHealth() {
  return fetchJson<{ status: string; service: string }>('/api/health');
}

export async function fetchAuthIdentity(sessionAccessToken?: string): Promise<{ user_id: string; email: string; role: 'student' | 'teacher' }> {
  return fetchJson('/api/auth/me', undefined, sessionAccessToken);
}

export async function fetchMyStudentProfile(sessionAccessToken?: string): Promise<StudentProfile> {
  return fetchJson('/api/student/me', undefined, sessionAccessToken);
}

export async function fetchMyLearningHistory(): Promise<{ student_id: string; events: StudentHistoryEvent[] }> {
  return fetchJson('/api/student/history');
}

export async function saveStudentProfile(payload: StudentEnrollment) {
  return fetchJson<{ student_id: string; name: string; language: Language; grade: number }>('/api/student/profile', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateStudentLanguage(language: Language) {
  return fetchJson<{ student_id: string; language: Language }>('/api/student/language', {
    method: 'PATCH',
    body: JSON.stringify({ language }),
  });
}

export async function fetchStudent(studentId: string): Promise<StudentProfile> {
  return fetchJson(`/api/student/${studentId}`);
}

export async function fetchNextLearning(studentId: string, language: Language = 'or', topic?: string): Promise<LearningPlan> {
  const topicQuery = topic ? `&topic=${encodeURIComponent(topic)}` : '';
  return fetchJson(`/api/learning/next/${studentId}?language=${language}${topicQuery}`);
}

export async function askAgent(
  studentId: string,
  question: string,
  language: Language,
  history: AgentContextMessage[] = [],
  signal?: AbortSignal,
  requestId = crypto.randomUUID(),
): Promise<AgentResponse> {
  return fetchJson('/api/agent/ask', {
    method: 'POST',
    signal,
    body: JSON.stringify({ student_id: studentId, request_id: requestId, question, language, history: history.slice(-8) }),
  });
}

export async function synthesizeSpeech(text: string, language: Language): Promise<{ audio_base64: string; mime_type: string }> {
  return fetchJson('/api/speech/synthesize', {
    method: 'POST',
    body: JSON.stringify({ text, language }),
  });
}

export async function submitAssessment(payload: {
  attempt_id: string;
  student_id: string;
  topic: string;
  language: Language;
  answers: Record<string, string>;
}): Promise<AssessmentResult> {
  return fetchJson('/api/assess/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function generateNotes(studentId: string, topic: string, language: Language = 'or') {
  return fetchJson<{ topic: string; language: string; title: string; content: string }>('/api/notes/generate', {
    method: 'POST',
    body: JSON.stringify({ student_id: studentId, topic, language }),
  });
}

export async function fetchTeacherDashboard(): Promise<TeacherDashboard> {
  return fetchJson('/api/teacher/dashboard');
}

export async function syncPendingEvent(payload: {
  event_id: string;
  student_id: string;
  event_type: string;
  topic: string;
  score?: number | null;
  detail?: string | null;
  language?: Language;
  answers?: Record<string, string>;
}) {
  return fetchJson<{ status: string; student_id: string; event_type: string; assessment?: AssessmentResult }>('/api/sync/pending', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
