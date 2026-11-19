import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    typeof supabaseUrl === 'string' &&
    typeof supabaseAnonKey === 'string' &&
    supabaseUrl.trim() !== '' &&
    supabaseAnonKey.trim() !== ''
);

export function getMissingSupabaseConfigError() {
  const missing = [];
  if (!supabaseUrl || (typeof supabaseUrl === 'string' && supabaseUrl.trim() === '')) {
    missing.push('VITE_SUPABASE_URL');
  }
  if (!supabaseAnonKey || (typeof supabaseAnonKey === 'string' && supabaseAnonKey.trim() === '')) {
    missing.push('VITE_SUPABASE_ANON_KEY');
  }
  if (missing.length > 0) {
    return new Error(
      `Missing Supabase configuration: ${missing.join(' and ')} must be set in client environment variables.`
    );
  }
  return null;
}

const configError = getMissingSupabaseConfigError();
if (configError) {
  console.error(`[KiranaAI] ${configError.message}`);
}

export function validateSupabaseConfig() {
  const err = getMissingSupabaseConfigError();
  if (err) {
    throw err;
  }
}

// When configured, use real keys. When missing in development or test, initialize with a placeholder
// so that standard Supabase methods are present, while validateSupabaseConfig() guards mutating actions.
const effectiveUrl = isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co';
const effectiveKey = isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key';

export const supabase = createClient(effectiveUrl, effectiveKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
