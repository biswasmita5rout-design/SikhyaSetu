export interface AppSession {
  access_token: string;
  expires_at?: number;
  user: {
    id: string;
    email?: string;
    app_metadata: Record<string, unknown>;
  };
}

const DEMO_SESSION_KEY = 'sikhyasetu-local-demo-session';
const OFFLINE_AUTH_IDENTITY_KEY = 'sikhyasetu-offline-auth-identity';

export const localDemoEnabled = import.meta.env.DEV
  && import.meta.env.VITE_LOCAL_DEMO_ENABLED === 'true';

export function readLocalDemoSession(): AppSession | null {
  try {
    const serialized = localStorage.getItem(DEMO_SESSION_KEY);
    if (!serialized) return null;
    const session = JSON.parse(serialized) as AppSession;
    if (!session.access_token || !session.user?.id
      || (session.expires_at !== undefined && session.expires_at * 1000 <= Date.now())) {
      localStorage.removeItem(DEMO_SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    localStorage.removeItem(DEMO_SESSION_KEY);
    return null;
  }
}

export function saveLocalDemoSession(session: AppSession) {
  localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
}

export function clearLocalDemoSession() {
  localStorage.removeItem(DEMO_SESSION_KEY);
}

export function readOfflineAuthSession(isOffline: boolean): AppSession | null {
  if (!isOffline) return null;
  try {
    const serialized = localStorage.getItem(OFFLINE_AUTH_IDENTITY_KEY);
    if (!serialized) return null;
    const identity = JSON.parse(serialized) as {
      user?: { id?: unknown; email?: unknown; role?: unknown };
    };
    if (typeof identity.user?.id !== 'string'
      || !identity.user.id
      || (identity.user.role !== 'student' && identity.user.role !== 'teacher')) {
      localStorage.removeItem(OFFLINE_AUTH_IDENTITY_KEY);
      return null;
    }
    return {
      access_token: '',
      user: {
        id: identity.user.id,
        email: typeof identity.user.email === 'string' ? identity.user.email : undefined,
        app_metadata: { role: identity.user.role },
      },
    };
  } catch {
    localStorage.removeItem(OFFLINE_AUTH_IDENTITY_KEY);
    return null;
  }
}

export function saveOfflineAuthIdentity(session: Pick<AppSession, 'user'>) {
  const role = session.user.app_metadata.role === 'teacher' ? 'teacher' : 'student';
  localStorage.setItem(OFFLINE_AUTH_IDENTITY_KEY, JSON.stringify({
    user: {
      id: session.user.id,
      email: session.user.email,
      role,
    },
  }));
}

export function clearOfflineAuthIdentity() {
  localStorage.removeItem(OFFLINE_AUTH_IDENTITY_KEY);
}
