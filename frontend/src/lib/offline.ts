import { openDB, type DBSchema } from 'idb';
import type { AgentResponse, AssessmentResult, Language, LearningPlan, StudentHistoryEvent, StudentProfile, TeacherDashboard } from '../types';
import { getCurrentAuthenticatedUserId, syncPendingEvent } from './api';

interface OfflineSchema extends DBSchema {
  events: {
    key: number;
    value: QueuedEvent;
    indexes: {
      'by-student': string;
    };
  };
  lessons: {
    key: string;
    value: LearningPlan;
  };
  attempts: {
    key: string;
    value: OfflineAssessment;
    indexes: {
      'by-student': string;
    };
  };
  notes: {
    key: string;
    value: SavedNote;
  };
  profiles: {
    key: string;
    value: StudentProfile;
  };
  histories: {
    key: string;
    value: { student_id: string; events: StudentHistoryEvent[] };
  };
  mitra: {
    key: string;
    value: SavedMitraExchange;
    indexes: {
      'by-student': string;
    };
  };
  teacherDashboards: {
    key: string;
    value: { teacher_id: string; dashboard: TeacherDashboard; saved_at: string };
  };
}

export interface SavedMitraExchange {
  request_id: string;
  student_id: string;
  question: string;
  response: AgentResponse;
  saved_at: string;
}

export interface OfflineAssessment {
  attempt_id: string;
  student_id: string;
  topic: string;
  language: Language;
  answers: Record<string, string>;
  result: AssessmentResult;
  saved_at: string;
  synced: boolean;
}

export interface SavedNote {
  student_id: string;
  topic: string;
  language: Language;
  title: string;
  content: string;
  saved_at: string;
}

export interface QueuedEvent {
  id?: number;
  event_id?: string;
  student_id: string;
  event_type: string;
  topic: string;
  score?: number | null;
  detail?: string | null;
  language?: Language;
  answers?: Record<string, string>;
  created_at: string;
  synced: boolean;
  retry_count?: number;
  next_retry_at?: string;
  last_error?: string;
}

const DB_NAME = 'sikhyasetu-offline';
const STUDENT_ID_PREFIX = 'sikhyasetu-student-id:';

export function getRememberedStudentId(userId: string) {
  return localStorage.getItem(`${STUDENT_ID_PREFIX}${userId}`) ?? `auth-${userId}`;
}

export function rememberStudentId(userId: string, studentId: string) {
  localStorage.setItem(`${STUDENT_ID_PREFIX}${userId}`, studentId);
}

async function getDb() {
  return openDB<OfflineSchema>(DB_NAME, 5, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('events')) {
        const store = db.createObjectStore('events', { keyPath: 'id', autoIncrement: true });
        store.createIndex('by-student', 'student_id');
      }
      if (!db.objectStoreNames.contains('lessons')) {
        db.createObjectStore('lessons');
      }
      if (!db.objectStoreNames.contains('attempts')) {
        const store = db.createObjectStore('attempts', { keyPath: 'attempt_id' });
        store.createIndex('by-student', 'student_id');
      }
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes');
      }
      if (!db.objectStoreNames.contains('profiles')) {
        db.createObjectStore('profiles');
      }
      if (!db.objectStoreNames.contains('histories')) {
        db.createObjectStore('histories');
      }
      if (!db.objectStoreNames.contains('mitra')) {
        const store = db.createObjectStore('mitra', { keyPath: 'request_id' });
        store.createIndex('by-student', 'student_id');
      }
      if (!db.objectStoreNames.contains('teacherDashboards')) {
        db.createObjectStore('teacherDashboards');
      }
    },
  });
}

export async function cacheStudentProfile(profile: StudentProfile) {
  const db = await getDb();
  await db.put('profiles', profile, profile.student_id);
}

export async function getCachedStudentProfile(studentId: string) {
  const db = await getDb();
  return db.get('profiles', studentId);
}

export async function cacheStudentHistory(studentId: string, events: StudentHistoryEvent[]) {
  const db = await getDb();
  await db.put('histories', { student_id: studentId, events }, studentId);
}

export async function getCachedStudentHistory(studentId: string) {
  const db = await getDb();
  return db.get('histories', studentId);
}

export async function cacheMitraExchange(exchange: Omit<SavedMitraExchange, 'saved_at'>) {
  const db = await getDb();
  const saved = { ...exchange, saved_at: new Date().toISOString() };
  await db.put('mitra', saved);
  return saved;
}

export async function getMitraExchanges(studentId: string) {
  const db = await getDb();
  return (await db.getAllFromIndex('mitra', 'by-student', studentId))
    .sort((left, right) => left.saved_at.localeCompare(right.saved_at));
}

export async function cacheTeacherDashboard(teacherId: string, dashboard: TeacherDashboard) {
  const db = await getDb();
  await db.put('teacherDashboards', {
    teacher_id: teacherId,
    dashboard,
    saved_at: new Date().toISOString(),
  }, teacherId);
}

export async function getCachedTeacherDashboard(teacherId: string) {
  const db = await getDb();
  const cached = await db.get('teacherDashboards', teacherId);
  return cached?.teacher_id === teacherId ? cached : undefined;
}

export async function cacheLesson(plan: LearningPlan) {
  const db = await getDb();
  await db.put('lessons', plan, `${plan.student_id}:${plan.topic}:${plan.language}`);
}

export async function getCachedLesson(studentId: string, topic: string, language: LearningPlan['language'] = 'or') {
  const db = await getDb();
  const cached = await db.get('lessons', `${studentId}:${topic}:${language}`)
    ?? await db.get('lessons', `${topic}:${language}`);
  return cached?.student_id === studentId ? cached : undefined;
}

export async function getCachedLessons(studentId: string) {
  const db = await getDb();
  return (await db.getAll('lessons')).filter((lesson) => lesson.student_id === studentId);
}

export async function cacheNote(note: Omit<SavedNote, 'saved_at'>) {
  const db = await getDb();
  const saved: SavedNote = { ...note, saved_at: new Date().toISOString() };
  await db.put('notes', saved, `${note.student_id}:${note.topic}:${note.language}`);
  return saved;
}

export async function getCachedNote(studentId: string, topic: string, language: Language) {
  const db = await getDb();
  const note = await db.get('notes', `${studentId}:${topic}:${language}`);
  return note?.student_id === studentId ? note : undefined;
}

export async function getCachedNotes(studentId: string) {
  const db = await getDb();
  return (await db.getAll('notes'))
    .filter((note) => note.student_id === studentId)
    .sort((left, right) => right.saved_at.localeCompare(left.saved_at));
}

export async function queueLearningEvent(event: Omit<QueuedEvent, 'created_at' | 'synced'>) {
  const db = await getDb();
  const queued: QueuedEvent = {
    ...event,
    event_id: event.event_id ?? crypto.randomUUID(),
    created_at: new Date().toISOString(),
    synced: false,
  };
  const id = await db.add('events', queued);
  return { ...queued, id };
}

export async function saveOfflineAssessment(
  event: Omit<QueuedEvent, 'created_at' | 'synced'>,
  result: AssessmentResult,
  answers: Record<string, string>,
) {
  const db = await getDb();
  const eventId = event.event_id ?? crypto.randomUUID();
  const queued: QueuedEvent = {
    ...event,
    event_id: eventId,
    answers: { ...answers },
    created_at: new Date().toISOString(),
    synced: false,
  };
  const attempt: OfflineAssessment = {
    attempt_id: eventId,
    student_id: queued.student_id,
    topic: queued.topic,
    language: queued.language ?? 'or',
    answers: { ...answers },
    result,
    saved_at: queued.created_at,
    synced: false,
  };
  const transaction = db.transaction(['events', 'attempts', 'profiles', 'histories'], 'readwrite');
  const eventStore = transaction.objectStore('events');
  const attemptStore = transaction.objectStore('attempts');
  const previousAttempt = await attemptStore.get(eventId);
  const existingEvents = await eventStore.getAll();
  const existing = existingEvents.find((item) => item.student_id === queued.student_id && item.event_id === eventId);
  const id = existing?.id ?? await eventStore.add(queued);
  await attemptStore.put(attempt);
  if (!previousAttempt) {
    const profileStore = transaction.objectStore('profiles');
    const profile = await profileStore.get(queued.student_id);
    const skill = profile?.skills.find((item) => item.topic === queued.topic);
    if (profile && skill) {
      await profileStore.put({
        ...profile,
        skills: profile.skills.map((item) => item.topic === queued.topic
          ? { ...item, mastery: result.new_mastery, attempts: item.attempts + 1, last_practiced: queued.created_at }
          : item),
      }, queued.student_id);
    }
    const historyStore = transaction.objectStore('histories');
    const history = await historyStore.get(queued.student_id);
    if (history?.student_id === queued.student_id) {
      await historyStore.put({
        ...history,
        events: [...history.events, {
          event_type: 'assessment',
          topic: queued.topic,
          score: result.score,
          created_at: queued.created_at,
          attempt_id: eventId,
        }].sort((left, right) => right.created_at.localeCompare(left.created_at)),
      }, queued.student_id);
    }
  }
  await transaction.done;
  return { ...queued, id };
}

export async function getLatestOfflineAssessment(studentId: string, topic: string, language: Language) {
  const db = await getDb();
  const attempts = await db.getAllFromIndex('attempts', 'by-student', studentId);
  return attempts
    .filter((attempt) => attempt.topic === topic && attempt.language === language)
    .sort((left, right) => right.saved_at.localeCompare(left.saved_at))[0];
}

export async function markOfflineAssessmentSynced(studentId: string, attemptId: string) {
  const db = await getDb();
  const transaction = db.transaction('attempts', 'readwrite');
  const attempt = await transaction.store.get(attemptId);
  if (attempt?.student_id === studentId) {
    await transaction.store.put({ ...attempt, synced: true });
  }
  await transaction.done;
}

export async function reconcileOfflineAssessment(studentId: string, attemptId: string, result: AssessmentResult) {
  const db = await getDb();
  const transaction = db.transaction(['attempts', 'profiles', 'histories'], 'readwrite');
  const attempt = await transaction.objectStore('attempts').get(attemptId);
  if (attempt?.student_id === studentId) {
    await transaction.objectStore('attempts').put({ ...attempt, result, synced: true });
  }
  const profileStore = transaction.objectStore('profiles');
  const profile = await profileStore.get(studentId);
  if (profile) {
    await profileStore.put({
      ...profile,
      skills: profile.skills.map((skill) => skill.topic === result.topic
        ? { ...skill, mastery: result.new_mastery }
        : skill),
    }, studentId);
  }
  const historyStore = transaction.objectStore('histories');
  const history = await historyStore.get(studentId);
  if (history?.student_id === studentId) {
    await historyStore.put({
      ...history,
      events: history.events.map((event) => event.attempt_id === attemptId
        ? { ...event, score: result.score }
        : event),
    }, studentId);
  }
  await transaction.done;
}

export async function ensureQueuedEventId(event: QueuedEvent): Promise<string> {
  if (event.event_id) return event.event_id;
  if (event.id === undefined) {
    throw new Error('The pending event is missing its local database ID.');
  }
  const eventId = crypto.randomUUID();
  const db = await getDb();
  await db.put('events', { ...event, event_id: eventId });
  return eventId;
}

export async function getQueuedEvents(): Promise<QueuedEvent[]> {
  const db = await getDb();
  return db.getAll('events');
}

export async function clearQueuedEvents() {
  const db = await getDb();
  const queued = await getQueuedEvents();
  for (const item of queued) {
    if (item.id !== undefined) {
      await db.delete('events', item.id);
    }
  }
}

export async function markQueuedEventSynced(id: number) {
  const db = await getDb();
  const item = await db.get('events', id);
  if (item) {
    await db.put('events', { ...item, synced: true });
  }
}

export async function removeQueuedEvent(id: number) {
  const db = await getDb();
  await db.delete('events', id);
}

async function updateQueuedEvent(id: number, set: Pick<QueuedEvent, 'retry_count' | 'next_retry_at' | 'last_error' | 'answers'>) {
  const db = await getDb();
  const event = await db.get('events', id);
  if (event) await db.put('events', { ...event, ...set });
}

interface QueueSyncResult {
  synced: number;
  failures: string[];
}

const activeSyncs = new Map<string, Promise<QueueSyncResult>>();

export function syncQueuedEvents(studentId: string, force = false): Promise<QueueSyncResult> {
  const activeSync = activeSyncs.get(studentId);
  if (activeSync) return activeSync;
  const request = performQueuedEventSync(studentId, force).finally(() => activeSyncs.delete(studentId));
  activeSyncs.set(studentId, request);
  return request;
}

async function performQueuedEventSync(studentId: string, force: boolean): Promise<QueueSyncResult> {
  const pending = (await getQueuedEvents()).filter((event) =>
    event.student_id === studentId
    && !event.synced
    && (force || !event.next_retry_at || Date.parse(event.next_retry_at) <= Date.now()));
  const failures: string[] = [];
  let synced = 0;

  if (pending.length) {
    const userId = await getCurrentAuthenticatedUserId();
    if (!userId) {
      return { synced, failures: ['Sign in to synchronize this saved learning data.'] };
    }
    if (getRememberedStudentId(userId) !== studentId) {
      return { synced, failures: ['This saved learning data belongs to a different signed-in account.'] };
    }
  }

  for (const event of pending) {
    if (event.id === undefined) {
      failures.push('A pending event is missing its local database ID.');
      continue;
    }
    try {
      let answers = event.answers;
      if (event.event_type === 'assessment_completed' && !answers && event.event_id) {
        const db = await getDb();
        const attempt = await db.get('attempts', event.event_id);
        if (attempt?.student_id === studentId
          && attempt.topic === event.topic
          && attempt.language === (event.language ?? 'or')) {
          answers = attempt.answers;
          await updateQueuedEvent(event.id, { answers });
        }
      }
      const acknowledgement = await syncPendingEvent({
        event_id: await ensureQueuedEventId(event),
        student_id: event.student_id,
        event_type: event.event_type,
        topic: event.topic,
        score: event.score,
        detail: event.detail,
        language: event.language,
        answers,
      });
      const expectedEventType = event.event_type === 'assessment_completed' ? 'assessment' : event.event_type;
      if (acknowledgement.status !== 'synced'
        || acknowledgement.student_id !== event.student_id
        || acknowledgement.event_type !== expectedEventType) {
        throw new Error('The server did not confirm this learning event.');
      }
      if (event.event_type === 'assessment_completed' && event.event_id) {
        if (acknowledgement.assessment) {
          await reconcileOfflineAssessment(studentId, event.event_id, acknowledgement.assessment);
        } else {
          await markOfflineAssessmentSynced(studentId, event.event_id);
        }
      }
      await removeQueuedEvent(event.id);
      synced += 1;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Sync failed';
      const retryCount = (event.retry_count ?? 0) + 1;
      const delayMs = Math.min(5 * 60_000, 1_000 * 2 ** Math.min(retryCount, 8));
      await updateQueuedEvent(event.id, {
        retry_count: retryCount,
        next_retry_at: new Date(Date.now() + delayMs).toISOString(),
        last_error: message,
      });
      failures.push(message);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sikhyasetu:sync-complete', {
      detail: { studentId, synced },
    }));
  }
  return { synced, failures };
}
