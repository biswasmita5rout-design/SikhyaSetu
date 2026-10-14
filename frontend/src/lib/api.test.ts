import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAuthIdentity, fetchMyStudentProfile } from './api';
import { supabase } from './supabase';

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
  it('uses the supplied session token without re-reading a possibly stale stored session', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      user_id: 'verified-user',
      email: 'verified@example.test',
      role: 'student',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchAuthIdentity('freshly-verified-access-token');

    expect(supabase?.auth.getSession).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0][1]?.headers).toBeInstanceOf(Headers);
    expect(new Headers(fetchSpy.mock.calls[0][1]?.headers).get('Authorization'))
      .toBe('Bearer freshly-verified-access-token');
  });
});
