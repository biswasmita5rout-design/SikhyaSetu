import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLocalDemoSession,
  fetchMyLearningHistory,
  fetchMyStudentProfile,
  fetchNextLearning,
  fetchTeacherDashboard,
  generateNotes,
  askAgent,
  saveStudentProfile,
  submitAssessment,
} from './api';
import { readLocalDemoSession, type AppSession } from './demoAuth';
import { supabase } from './supabase';

const localValues = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => localValues.get(key) ?? null,
  setItem: (key: string, value: string) => localValues.set(key, value),
  removeItem: (key: string) => localValues.delete(key),
});

vi.mock('./demoAuth', () => ({
  readLocalDemoSession: vi.fn(() => null),
}));

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
    },
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localValues.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => localValues.get(key) ?? null,
    setItem: (key: string, value: string) => localValues.set(key, value),
    removeItem: (key: string) => localValues.delete(key),
  });
  vi.mocked(readLocalDemoSession).mockReturnValue(null);
  if (supabase) vi.mocked(supabase.auth.getSession).mockReset();
});

describe('API requests while offline', () => {
  it('fails fast before refreshing Supabase credentials so cache fallbacks can run', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(fetchMyStudentProfile()).rejects.toThrow('Network unavailable');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(supabase?.auth.getSession).not.toHaveBeenCalled();
  });
});

describe('API requests with a freshly verified Supabase session', () => {
  it('bounds long conversation history to the server limit', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.mocked(readLocalDemoSession).mockReturnValue({
      access_token: 'existing-demo-token',
      user: { id: 'existing-demo-user', app_metadata: { role: 'student' } },
    });
    const fetchSpy = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await askAgent('student-1', 'Continue', 'en', [
      { role: 'assistant', content: 'old answer '.repeat(200) },
    ]);

    const request = JSON.parse(fetchSpy.mock.calls[0][1].body as string) as {
      history: Array<{ content: string }>;
    };
    expect(request.history[0].content).toHaveLength(1000);
    expect(request.history[0].content).toBe(('old answer '.repeat(200)).slice(-1000));
  });

  it('creates an independent browser demo session without contacting the account API', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.mocked(readLocalDemoSession).mockReturnValue({
      access_token: 'existing-demo-token',
      user: { id: 'existing-demo-user', app_metadata: { role: 'student' } },
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const session = await createLocalDemoSession('teacher');

    expect(supabase?.auth.getSession).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(session.user.id).toBe('local-demo-teacher');
    expect(session.user.app_metadata.role).toBe('teacher');
  });

  it('serves isolated local student and teacher demo data without API requests', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const studentSession: AppSession = {
      access_token: 'local-demo-student-v1',
      user: { id: 'local-demo-student', app_metadata: { role: 'student' } },
    };
    vi.mocked(readLocalDemoSession).mockReturnValue(studentSession);
    const profile = await fetchMyStudentProfile();
    const history = await fetchMyLearningHistory();
    const lesson = await fetchNextLearning(profile.student_id);
    expect(profile.name).toBe('Aarav Demo');
    expect(history.student_id).toBe(profile.student_id);
    expect(lesson.student_id).toBe(profile.student_id);

    vi.mocked(readLocalDemoSession).mockReturnValue({
      access_token: 'local-demo-teacher-v1',
      user: { id: 'local-demo-teacher', app_metadata: { role: 'teacher' } },
    });
    const dashboard = await fetchTeacherDashboard();
    expect(dashboard.enrolled_students).toBeGreaterThan(0);
    expect(dashboard.students).toHaveLength(dashboard.enrolled_students);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps notes, profile changes, Mitra answers, and assessments local to the student demo', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const studentSession: AppSession = {
      access_token: 'local-demo-student-v1',
      user: { id: 'local-demo-student', app_metadata: { role: 'student' } },
    };
    vi.mocked(readLocalDemoSession).mockReturnValue(studentSession);

    const original = await fetchMyStudentProfile();
    const note = await generateNotes(original.student_id, 'fractions', 'en');
    const reply = await askAgent(original.student_id, 'Explain fractions', 'en');
    const plan = await fetchNextLearning(original.student_id, 'en', 'fractions');
    const assessment = await submitAssessment({
      attempt_id: 'demo-attempt',
      student_id: original.student_id,
      topic: 'fractions',
      language: 'en',
      answers: { '0': '1/4', '1': '3' },
    });
    const saved = await saveStudentProfile({
      name: 'Aarav Updated',
      grade: 9,
      language: 'en',
      home_language: 'Odia',
      region: 'Cuttack',
      learning_goal: 'Practice fractions',
    });

    expect(note.content).toContain('fraction');
    expect(reply.source).toBe('local_curriculum');
    expect(plan.lesson.questions[0].answer).toBe('1/4');
    expect(assessment.score).toBe(100);
    expect(saved.student_id).toBe(original.student_id);
    expect((await fetchMyStudentProfile()).name).toBe('Aarav Updated');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses the verified session token and reports which endpoint failed', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Internal Server Error', { status: 500 }));
    vi.stubGlobal('fetch', fetchSpy);

    await expect(fetchMyStudentProfile('freshly-verified-access-token')).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      endpoint: '/api/student/me',
      message: 'Internal Server Error',
    });

    expect(supabase?.auth.getSession).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0][1]?.headers).toBeInstanceOf(Headers);
    expect(new Headers(fetchSpy.mock.calls[0][1]?.headers).get('Authorization'))
      .toBe('Bearer freshly-verified-access-token');
  });
});
