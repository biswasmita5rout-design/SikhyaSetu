import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentResponse, AssessmentResult, LearningPlan, StudentProfile } from '../types';
import {
  cacheMitraExchange,
  cacheLesson,
  cacheNote,
  cacheStudentHistory,
  cacheStudentProfile,
  getCachedNote,
  getMitraExchanges,
  getCachedLesson,
  getCachedStudentHistory,
  getCachedStudentProfile,
  getLatestOfflineAssessment,
  getQueuedEvents,
  queueLearningEvent,
  removeQueuedEvent,
  saveOfflineAssessment,
  syncQueuedEvents,
} from './offline';
import { getCurrentAuthenticatedUserId, syncPendingEvent } from './api';
import { answerFromCachedCurriculum } from './offlineMitra';

vi.mock('./api', () => ({
  getCurrentAuthenticatedUserId: vi.fn(),
  syncPendingEvent: vi.fn(),
}));

const userId = 'offline-test-user';
const studentId = `offline-test-${crypto.randomUUID()}`;
const attemptId = crypto.randomUUID();
const testStorage = new Map<string, string>();

vi.stubGlobal('localStorage', {
  getItem: (key: string) => testStorage.get(key) ?? null,
  setItem: (key: string, value: string) => testStorage.set(key, value),
  removeItem: (key: string) => testStorage.delete(key),
});

const plan: LearningPlan = {
  student_id: studentId,
  topic: 'fractions',
  title: 'Fractions',
  language: 'en',
  mastery: 35,
  action: 'practice',
  reason: 'test',
  summary: 'test',
  lesson: {
    id: 'fractions',
    title: 'Fractions',
    summary: 'test',
    skill: 'mathematics',
    language: 'en',
    concept: 'Parts of a whole.',
    questions: [{ question: 'Which fraction is greater?', choices: ['1/2'], answer: '1/2' }],
  },
};

const result: AssessmentResult = {
  student_id: studentId,
  topic: 'fractions',
  score: 100,
  correct: 1,
  total: 1,
  previous_mastery: 35,
  new_mastery: 61,
  next_recommendation: {
    topic: 'Fractions',
    topic_id: 'fractions',
    action: 'assessment',
    reason: 'test',
    summary: 'test',
    language: 'en',
  },
  summary: 'Great work.',
  results: [{ question: 'Which fraction is greater?', your_answer: '1/2', correct_answer: '1/2', is_correct: true }],
};

const profile: StudentProfile = {
  student_id: studentId,
  name: 'Test Learner',
  grade: 9,
  language: 'en',
  home_language: 'English',
  region: 'Odisha',
  learning_goal: 'Learn mathematics.',
  coins: 0,
  streak: 1,
  skills: [{ topic: 'fractions', skill_name: 'mathematics', mastery: 35, attempts: 0 }],
};

const agentResponse: AgentResponse = {
  student_id: studentId,
  question: 'Explain fractions',
  language: 'en',
  answer: 'A fraction is part of a whole.',
  decision: { action: 'practice', reason: 'Review fractions.', topic: 'fractions', mastery: 35 },
  tools: [],
  source: 'gemini',
};

async function cleanupTestRecords() {
  const events = await getQueuedEvents();
  for (const event of events) {
    if (event.student_id === studentId && event.id !== undefined) await removeQueuedEvent(event.id);
  }
  const db = await openDB('sikhyasetu-offline');
  const transaction = db.transaction(['attempts', 'lessons', 'notes', 'profiles', 'histories', 'mitra'], 'readwrite');
  const attempts = await transaction.objectStore('attempts').getAll();
  for (const attempt of attempts) {
    if (attempt.student_id === studentId) transaction.objectStore('attempts').delete(attempt.attempt_id);
  }
  const lessonStore = transaction.objectStore('lessons');
  const lessonKeys = await lessonStore.getAllKeys();
  const lessons = await lessonStore.getAll();
  lessons.forEach((lesson, index) => {
    if (lesson.student_id === studentId) lessonStore.delete(lessonKeys[index]);
  });
  const noteStore = transaction.objectStore('notes');
  const noteKeys = await noteStore.getAllKeys();
  const notes = await noteStore.getAll();
  notes.forEach((note, index) => {
    if (note.student_id === studentId) noteStore.delete(noteKeys[index]);
  });
  transaction.objectStore('profiles').delete(studentId);
  transaction.objectStore('histories').delete(studentId);
  const mitraStore = transaction.objectStore('mitra');
  const exchanges = await mitraStore.index('by-student').getAll(studentId);
  for (const exchange of exchanges) mitraStore.delete(exchange.request_id);
  await transaction.done;
  db.close();
}

describe('offline lesson and assessment persistence', () => {
  beforeEach(() => {
    testStorage.clear();
    vi.mocked(getCurrentAuthenticatedUserId).mockResolvedValue(userId);
    vi.mocked(syncPendingEvent).mockReset();
    localStorage.setItem(`sikhyasetu-student-id:${userId}`, studentId);
  });

  afterEach(async () => {
    await cleanupTestRecords();
    localStorage.removeItem(`sikhyasetu-student-id:${userId}`);
  });

  it('stores the assessment and its stable sync event together', async () => {
    await cacheLesson(plan);
    await saveOfflineAssessment({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'assessment_completed',
      topic: 'fractions',
      language: 'en',
    }, result, { '0': '1/2' });

    const [pending] = await getQueuedEvents();
    const attempt = await getLatestOfflineAssessment(studentId, 'fractions', 'en');
    const cachedLesson = await getCachedLesson(studentId, 'fractions', 'en');
    expect(cachedLesson?.lesson.concept).toBe('Parts of a whole.');
    expect(pending.event_id).toBe(attemptId);
    expect(pending.answers).toEqual({ '0': '1/2' });
    expect(attempt?.attempt_id).toBe(attemptId);
    expect(attempt?.result.score).toBe(100);
    expect(attempt?.answers).toEqual({ '0': '1/2' });

    const db = await openDB('sikhyasetu-offline');
    db.close();
    expect((await getCachedLesson(studentId, 'fractions', 'en'))?.lesson.concept).toBe('Parts of a whole.');
    expect((await getLatestOfflineAssessment(studentId, 'fractions', 'en'))?.answers).toEqual({ '0': '1/2' });
    expect((await getQueuedEvents()).some((event) => event.event_id === attemptId)).toBe(true);
  });

  it('persists generated notes for the owning student only', async () => {
    await cacheNote({
      student_id: studentId,
      topic: 'fractions',
      language: 'en',
      title: 'Fractions',
      content: 'A fraction represents part of a whole.',
    });

    expect((await getCachedNote(studentId, 'fractions', 'en'))?.content)
      .toBe('A fraction represents part of a whole.');
    expect(await getCachedNote(`${studentId}-other`, 'fractions', 'en')).toBeUndefined();
  });

  it('keeps profile, progress history, and saved Mitra answers isolated by student', async () => {
    await cacheStudentProfile(profile);
    await cacheStudentHistory(studentId, [{ event_type: 'assessment', topic: 'fractions', score: 100, created_at: '2026-01-01T00:00:00Z' }]);
    await cacheMitraExchange({
      request_id: attemptId,
      student_id: studentId,
      question: 'Explain fractions',
      response: agentResponse,
    });

    expect((await getCachedStudentProfile(studentId))?.name).toBe('Test Learner');
    expect(await getCachedStudentProfile(`${studentId}-other`)).toBeUndefined();
    expect((await getCachedStudentHistory(studentId))?.events).toHaveLength(1);
    expect((await getMitraExchanges(studentId))[0].response.answer).toBe('A fraction is part of a whole.');
    expect(await getMitraExchanges(`${studentId}-other`)).toEqual([]);
  });

  it('answers offline follow-ups from cached lessons using the saved topic mastery', async () => {
    await cacheLesson(plan);
    const conversation = [
      { role: 'user' as const, content: 'What are fractions?' },
      { role: 'assistant' as const, content: 'Fractions represent parts of a whole.' },
    ];

    const answer = await answerFromCachedCurriculum(
      studentId,
      'Can you give another example?',
      'en',
      profile,
      [],
      conversation,
    );

    expect(answer?.source).toBe('local_curriculum');
    expect(answer?.decision.topic).toBe('fractions');
    expect(answer?.decision.mastery).toBe(35);
    expect(answer?.answer).toContain('Parts of a whole.');
  });

  it('applies an offline assessment once and does not duplicate its queued event', async () => {
    await cacheStudentProfile(profile);
    await cacheStudentHistory(studentId, []);
    const event = {
      event_id: attemptId,
      student_id: studentId,
      event_type: 'assessment_completed',
      topic: 'fractions',
      language: 'en' as const,
      answers: { '0': '1/2' },
    };

    await saveOfflineAssessment(event, result, event.answers);
    await saveOfflineAssessment(event, result, event.answers);

    expect((await getQueuedEvents()).filter((item) => item.event_id === attemptId)).toHaveLength(1);
    expect((await getCachedStudentProfile(studentId))?.skills[0]).toMatchObject({ mastery: 61, attempts: 1 });
    expect((await getCachedStudentHistory(studentId))?.events).toHaveLength(1);
  });

  it('reconciles the offline result with the server-confirmed assessment', async () => {
    await cacheStudentProfile(profile);
    await cacheStudentHistory(studentId, []);
    const localResult = { ...result, score: 50, correct: 1, total: 2 };
    const serverResult = { ...result, score: 100, correct: 2, total: 2 };
    await saveOfflineAssessment({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'assessment_completed',
      topic: 'fractions',
      language: 'en',
      answers: { '0': '3/5', '1': '1/2' },
    }, localResult, { '0': '3/5', '1': '1/2' });
    vi.mocked(syncPendingEvent).mockResolvedValueOnce({
      status: 'synced',
      student_id: studentId,
      event_type: 'assessment',
      assessment: serverResult,
    });

    const synced = await syncQueuedEvents(studentId, true);

    expect(synced.synced).toBe(1);
    expect((await getLatestOfflineAssessment(studentId, 'fractions', 'en'))).toMatchObject({
      synced: true,
      result: { score: 100, correct: 2 },
    });
    expect((await getCachedStudentHistory(studentId))?.events[0].score).toBe(100);
  });

  it('recovers answers from a saved attempt for a legacy queued assessment', async () => {
    const answers = { '0': '1/2' };
    await saveOfflineAssessment({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'assessment_completed',
      topic: 'fractions',
      language: 'en',
    }, result, answers);

    const db = await openDB('sikhyasetu-offline');
    const transaction = db.transaction('events', 'readwrite');
    const [queued] = await transaction.store.getAll();
    await transaction.store.put({ ...queued, answers: undefined });
    await transaction.done;
    db.close();

    vi.mocked(syncPendingEvent).mockResolvedValueOnce({
      status: 'synced',
      student_id: studentId,
      event_type: 'assessment',
    });

    const response = await syncQueuedEvents(studentId, true);

    expect(response.synced).toBe(1);
    expect(syncPendingEvent).toHaveBeenCalledWith(expect.objectContaining({ answers }));
  });

  it('retains failed syncs and marks a quiz confirmed only after server success', async () => {
    await saveOfflineAssessment({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'assessment_completed',
      topic: 'fractions',
      language: 'en',
      answers: { '0': '1/2' },
    }, result, { '0': '1/2' });

    vi.mocked(syncPendingEvent).mockRejectedValueOnce(new Error('temporary failure'));
    const failed = await syncQueuedEvents(studentId, true);
    expect(failed.failures).toHaveLength(1);
    expect((await getQueuedEvents()).some((event) => event.event_id === attemptId)).toBe(true);
    expect((await getLatestOfflineAssessment(studentId, 'fractions', 'en'))?.synced).toBe(false);

    vi.mocked(syncPendingEvent).mockResolvedValueOnce({ status: 'synced', student_id: studentId, event_type: 'assessment' });
    const retried = await syncQueuedEvents(studentId, true);
    expect(retried.synced).toBe(1);
    expect(retried.failures).toHaveLength(0);
    expect((await getQueuedEvents()).some((event) => event.event_id === attemptId)).toBe(false);
    expect((await getLatestOfflineAssessment(studentId, 'fractions', 'en'))?.synced).toBe(true);
  });

  it('retains queued events when the response does not confirm that event', async () => {
    await queueLearningEvent({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'offline_checkpoint',
      topic: 'fractions',
    });
    vi.mocked(syncPendingEvent).mockResolvedValueOnce({
      status: 'synced',
      student_id: `${studentId}-other`,
      event_type: 'offline_checkpoint',
    });

    const response = await syncQueuedEvents(studentId, true);

    expect(response.synced).toBe(0);
    expect(response.failures).toContain('The server did not confirm this learning event.');
    expect((await getQueuedEvents()).some((event) => event.event_id === attemptId)).toBe(true);
  });

  it('shares an in-progress sync so repeated requests send an event only once', async () => {
    await queueLearningEvent({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'offline_checkpoint',
      topic: 'fractions',
    });
    vi.mocked(syncPendingEvent).mockResolvedValue({
      status: 'synced',
      student_id: studentId,
      event_type: 'offline_checkpoint',
    });

    const [first, second] = await Promise.all([
      syncQueuedEvents(studentId, true),
      syncQueuedEvents(studentId, true),
    ]);

    expect(first.synced).toBe(1);
    expect(second.synced).toBe(1);
    expect(syncPendingEvent).toHaveBeenCalledTimes(1);
  });

  it('does not send pending student data until a user is authenticated', async () => {
    await queueLearningEvent({
      event_id: attemptId,
      student_id: studentId,
      event_type: 'offline_checkpoint',
      topic: 'fractions',
    });
    vi.mocked(getCurrentAuthenticatedUserId).mockResolvedValueOnce(null);

    const result = await syncQueuedEvents(studentId, true);

    expect(result.synced).toBe(0);
    expect(result.failures[0]).toContain('Sign in');
    expect(syncPendingEvent).not.toHaveBeenCalled();
    expect((await getQueuedEvents()).some((event) => event.event_id === attemptId)).toBe(true);
  });
});
