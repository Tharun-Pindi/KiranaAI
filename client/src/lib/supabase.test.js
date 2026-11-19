import { describe, it, expect } from 'vitest';
import {
  isSupabaseConfigured,
  getMissingSupabaseConfigError,
} from './supabase.js';

describe('Supabase Client Configuration', () => {
  it('exposes configuration state', () => {
    expect(typeof isSupabaseConfigured).toBe('boolean');
  });

  it('provides a descriptive error when required env vars are missing', () => {
    const error = getMissingSupabaseConfigError();
    if (!isSupabaseConfigured) {
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toContain('Missing Supabase configuration');
      expect(error.message).toMatch(/VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY/);
    } else {
      expect(error).toBeNull();
    }
  });
});
