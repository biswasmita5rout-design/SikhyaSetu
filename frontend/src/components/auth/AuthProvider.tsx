import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { createLocalDemoSession, loginWithCredentials } from '../../lib/api';
import {
  clearLocalDemoSession,
  clearOfflineAuthIdentity,
  localDemoEnabled,
  readLocalDemoSession,
  readOfflineAuthSession,
  saveLocalDemoSession,
  saveOfflineAuthIdentity,
  type AppSession,
} from '../../lib/demoAuth';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { Link } from 'react-router-dom';

interface AuthContextValue {
  configured: boolean;
  demoEnabled: boolean;
  session: AppSession | null;
  loading: boolean;
  startDemo: (role: 'student' | 'teacher') => Promise<void>;
  signInWithCredentials: (userId: string, password: string, role: 'student' | 'teacher') => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function asAppSession(session: Session): AppSession {
  return {
    access_token: session.access_token,
    expires_at: session.expires_at,
    user: {
      id: session.user.id,
      email: session.user.email,
      app_metadata: session.user.app_metadata,
    },
  };
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<AppSession | null>(() =>
    readLocalDemoSession() ?? readOfflineAuthSession(!navigator.onLine));
  const [loading, setLoading] = useState(
    isSupabaseConfigured && !readLocalDemoSession() && readOfflineAuthSession(!navigator.onLine) === null,
  );

  useEffect(() => {
    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession) {
        clearLocalDemoSession();
        const appSession = asAppSession(nextSession);
        saveOfflineAuthIdentity(appSession);
        setSession(appSession);
      } else {
        if (navigator.onLine) clearOfflineAuthIdentity();
        setSession(readLocalDemoSession() ?? readOfflineAuthSession(!navigator.onLine));
      }
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isSupabaseConfigured,
    demoEnabled: localDemoEnabled,
    session,
    loading,
    startDemo: async (role) => {
      if (!localDemoEnabled) throw new Error('Local demonstration access is disabled in this build.');
      if (supabase) {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (data.session) {
          const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
          if (signOutError) throw signOutError;
        }
      }
      const response = await createLocalDemoSession(role);
      const nextSession: AppSession = {
        access_token: response.access_token,
        expires_at: response.expires_at,
        user: response.user,
      };
      clearOfflineAuthIdentity();
      saveLocalDemoSession(nextSession);
      setSession(nextSession);
      setLoading(false);
    },
    signInWithCredentials: async (userId, password, role) => {
      if (supabase) {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (data.session) {
          const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
          if (signOutError) throw signOutError;
        }
      }
      const response = await loginWithCredentials(userId, password, role);
      const nextSession: AppSession = {
        access_token: response.access_token,
        expires_at: response.expires_at,
        user: response.user,
      };
      clearOfflineAuthIdentity();
      saveLocalDemoSession(nextSession);
      setSession(nextSession);
      setLoading(false);
    },
    signOut: async () => {
      if (readLocalDemoSession()) {
        clearLocalDemoSession();
        clearOfflineAuthIdentity();
        setSession(null);
        return;
      }
      if (!supabase) return;
      const { error } = await supabase.auth.signOut({ scope: navigator.onLine ? 'global' : 'local' });
      if (error) throw error;
      clearOfflineAuthIdentity();
      setSession(null);
    },
  }), [session, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}

export function RequireRole({
  role,
  children,
  notConfigured,
  checking,
  required,
  denied,
}: PropsWithChildren<{
  role: 'student' | 'teacher';
  notConfigured?: ReactNode;
  checking?: ReactNode;
  required?: ReactNode;
  denied?: ReactNode;
}>) {
  const { configured, session, loading } = useAuth();

  if (!configured && !localDemoEnabled && !session) return notConfigured ?? <AuthRequiredMessage />;
  if (loading) return checking ?? <div className="panel auth-state">Checking your sign-in…</div>;
  if (!session) return required ?? <AuthRequiredMessage portal={role} />;

  const actualRole = session.user.app_metadata.role === 'teacher' ? 'teacher' : 'student';
  if (actualRole !== role) {
    return denied ?? <div className="panel auth-state" role="alert">This account does not have access to the {role} portal.</div>;
  }

  return children;
}

function AuthRequiredMessage({ portal = 'student' }: { portal?: 'student' | 'teacher' }) {
  return (
    <div className="panel auth-state">
      <h1 className="section-heading">Sign in required</h1>
      <p className="section-caption">Sign in to continue to your {portal} portal.</p>
      <Link className="primary-button" to={`/auth?portal=${portal}`}>Continue to sign in</Link>
    </div>
  );
}
