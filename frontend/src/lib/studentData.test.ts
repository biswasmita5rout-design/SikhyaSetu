import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudentProfile } from '../types';

const mocks = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  getRememberedStudentId: vi.fn(),
  getCachedProfile: vi.fn(),
}));

vi.mock('./api', () => ({
  ApiError: class ApiError extends Error {
    status = 500;
  },
  fetchMyStudentProfile: mocks.fetchProfile,
  fetchMyLearningHistory: vi.fn(),
  fetchNextLearning: vi.fn(),
}));

vi.mock('./offline', () => ({
  cacheLesson: vi.fn(),
  cacheStudentHistory: vi.fn(),
  cacheStudentProfile: vi.fn(),
  getCachedLesson: vi.fn(),
  getCachedLessons: vi.fn(),
  getCachedStudentHistory: vi.fn(),
  getCachedStudentProfile: mocks.getCachedProfile,
  getRememberedStudentId: mocks.getRememberedStudentId,
  rememberStudentId: vi.fn(),
}));

import { loadStudentProfile } from './studentData';

const userId = 'offline-user';
const profile: StudentProfile = {
  student_id: `auth-${userId}`,
  name: 'Cached learner',
  grade: 9,
  language: 'en',
  home_language: 'English',
  region: 'Odisha',
  learning_goal: 'Learn fractions.',
  coins: 0,
  streak: 0,
  skills: [],
};

describe('offline student profile loading', () => {
  beforeEach(() => {
    mocks.fetchProfile.mockRejectedValue(new TypeError('Network unavailable'));
    mocks.getRememberedStudentId.mockReturnValue(profile.student_id);
    mocks.getCachedProfile.mockImplementation(async (studentId: string) =>
      studentId === profile.student_id ? profile : undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('loads the current user profile cached under the auth-derived student ID', async () => {
    await expect(loadStudentProfile(userId)).resolves.toEqual({ profile, stale: true });
    expect(mocks.getCachedProfile).toHaveBeenCalledWith(profile.student_id);
  });
});
