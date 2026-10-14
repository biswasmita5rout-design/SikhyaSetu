import { ApiError, fetchMyLearningHistory, fetchMyStudentProfile, fetchNextLearning } from './api';
import {
  cacheLesson,
  cacheStudentHistory,
  cacheStudentProfile,
  getCachedLesson,
  getCachedLessons,
  getCachedStudentHistory,
  getCachedStudentProfile,
  getRememberedStudentId,
  rememberStudentId,
} from './offline';
import type { Language, LearningPlan, StudentProfile } from '../types';

function canUseOfflineCache(error: unknown) {
  return error instanceof TypeError || (error instanceof ApiError && error.status >= 500);
}

export async function loadStudentProfile(userId: string): Promise<{ profile: StudentProfile; stale: boolean }> {
  try {
    const profile = await fetchMyStudentProfile();
    rememberStudentId(userId, profile.student_id);
    await cacheStudentProfile(profile);
    return { profile, stale: false };
  } catch (error) {
    if (!canUseOfflineCache(error)) throw error;
    const rememberedId = getRememberedStudentId(userId);
    const cached = await getCachedStudentProfile(rememberedId);
    if (cached) return { profile: cached, stale: true };
    throw error;
  }
}

export async function loadStudentHistory(studentId: string): Promise<{ events: Awaited<ReturnType<typeof fetchMyLearningHistory>>['events']; stale: boolean }> {
  try {
    const history = await fetchMyLearningHistory();
    await cacheStudentHistory(studentId, history.events);
    return { events: history.events, stale: false };
  } catch (error) {
    if (!canUseOfflineCache(error)) throw error;
    const cached = await getCachedStudentHistory(studentId);
    if (cached?.student_id === studentId) return { events: cached.events, stale: true };
    throw error;
  }
}

export async function loadLearningPlan(
  studentId: string,
  language: Language,
  topic?: string,
): Promise<{ plan: LearningPlan; stale: boolean }> {
  try {
    const plan = await fetchNextLearning(studentId, language, topic);
    await cacheLesson(plan);
    return { plan, stale: false };
  } catch (error) {
    if (!canUseOfflineCache(error)) throw error;
    const cached = topic
      ? await getCachedLesson(studentId, topic, language)
      : (await getCachedLessons(studentId))
        .filter((plan) => plan.language === language)
        .sort((left, right) => left.mastery - right.mastery)[0];
    if (cached) return { plan: cached, stale: true };
    throw error;
  }
}

export async function loadCachedProfile(userId: string) {
  const rememberedId = getRememberedStudentId(userId);
  return getCachedStudentProfile(rememberedId);
}
