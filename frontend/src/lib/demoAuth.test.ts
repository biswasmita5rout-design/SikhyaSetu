import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearOfflineAuthIdentity,
  readOfflineAuthSession,
  saveOfflineAuthIdentity,
  type AppSession,
} from './demoAuth';

const values = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
  removeItem: (key: string) => values.delete(key),
});

afterEach(() => {
  values.clear();
});

describe('offline authentication identity', () => {
  it('restores only the last signed-in identity while offline, without retaining a token', () => {
    const session: AppSession = {
      access_token: 'must-not-be-persisted',
      user: {
        id: 'student-123',
        email: 'student@example.test',
        app_metadata: { role: 'student', private_field: 'must-not-be-persisted' },
      },
    };

    saveOfflineAuthIdentity(session);

    expect(readOfflineAuthSession(false)).toBeNull();
    expect(readOfflineAuthSession(true)).toEqual({
      access_token: '',
      user: {
        id: 'student-123',
        email: 'student@example.test',
        app_metadata: { role: 'student' },
      },
    });
    const stored = [...values.values()].join('');
    expect(stored).not.toContain(session.access_token);
    expect(stored).not.toContain('private_field');
  });

  it('clears the cached identity on sign-out', () => {
    saveOfflineAuthIdentity({
      user: { id: 'student-123', app_metadata: { role: 'student' } },
    });

    clearOfflineAuthIdentity();

    expect(readOfflineAuthSession(true)).toBeNull();
  });

  it('uses the student role when a signed-in identity has no explicit role claim', () => {
    saveOfflineAuthIdentity({
      user: { id: 'student-123', app_metadata: {} },
    });

    expect(readOfflineAuthSession(true)?.user.app_metadata.role).toBe('student');
  });

  it('rejects cached identities with unsupported roles', () => {
    saveOfflineAuthIdentity({
      user: { id: 'student-123', app_metadata: { role: 'student' } },
    });
    values.set('sikhyasetu-offline-auth-identity', JSON.stringify({
      user: { id: 'student-123', role: 'admin' },
    }));

    expect(readOfflineAuthSession(true)).toBeNull();
  });
});
