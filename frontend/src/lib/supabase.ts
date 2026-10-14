import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export type SupabaseConfigurationIssue =
  | 'missing-url'
  | 'missing-key'
  | 'invalid-url'
  | 'insecure-url'
  | 'invalid-public-key'
  | 'secret-key';

function isLegacyAnonKey(key: string): boolean {
  const parts = key.split('.');
  if (parts.length !== 3) return false;

  try {
    const encodedPayload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(encodedPayload.padEnd(Math.ceil(encodedPayload.length / 4) * 4, '='))) as { role?: unknown };
    return payload.role === 'anon';
  } catch {
    return false;
  }
}

function getConfigurationIssue(): SupabaseConfigurationIssue | null {
  if (!supabaseUrl) return 'missing-url';
  if (!supabaseAnonKey) return 'missing-key';

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    return 'invalid-url';
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
    return 'invalid-url';
  }
  if (parsedUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname)) {
    return 'insecure-url';
  }

  if (supabaseAnonKey.startsWith('sb_secret_')) return 'secret-key';
  if ((supabaseAnonKey.startsWith('sb_publishable_') && supabaseAnonKey.length > 'sb_publishable_'.length)
    || isLegacyAnonKey(supabaseAnonKey)) return null;
  return 'invalid-public-key';
}

export const supabaseConfigurationIssue = getConfigurationIssue();
export const isSupabaseConfigured = supabaseConfigurationIssue === null;
export const supabase = supabaseUrl && supabaseAnonKey && isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
  })
  : null;
