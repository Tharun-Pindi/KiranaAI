import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn((url, key, options) => ({ url, key, options })),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { loadEnv } from './env.js';
import { createSupabaseClients } from './supabase.js';

const baseEnv = {
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-sb-secret-key',
};

describe('Supabase service-role JWT configuration', () => {
  beforeEach(() => {
    createClient.mockClear();
  });

  it('keeps the existing service client configuration when no JWT override is provided', () => {
    const env = loadEnv(baseEnv);
    const { authClient, serviceClient } = createSupabaseClients(env);

    expect(env.supabaseServiceRoleJwt).toBeUndefined();
    expect(authClient.options).toEqual({
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
    expect(serviceClient).toEqual({
      url: baseEnv.SUPABASE_URL,
      key: baseEnv.SUPABASE_SERVICE_ROLE_KEY,
      options: authClient.options,
    });
  });

  it('uses the JWT override as Authorization while retaining the service-role API key', () => {
    const jwt = 'local-service-role-jwt';
    const env = loadEnv({
      ...baseEnv,
      SUPABASE_SERVICE_ROLE_JWT: jwt,
    });
    const { authClient, serviceClient } = createSupabaseClients(env);

    expect(env.supabaseServiceRoleJwt).toBe(jwt);
    expect(serviceClient.key).toBe(baseEnv.SUPABASE_SERVICE_ROLE_KEY);
    expect(serviceClient.options).toEqual({
      ...authClient.options,
      global: {
        headers: {
          Authorization: `Bearer ${jwt}`,
        },
      },
    });
  });

  it('rejects SUPABASE_SERVICE_ROLE_JWT when NODE_ENV is production', () => {
    expect(() =>
      loadEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        SUPABASE_SERVICE_ROLE_JWT: 'local-jwt-token',
      }),
    ).toThrow(/Invalid server environment configuration: SUPABASE_SERVICE_ROLE_JWT/);
  });

  it('allows SUPABASE_SERVICE_ROLE_JWT in development environment', () => {
    const env = loadEnv({
      ...baseEnv,
      NODE_ENV: 'development',
      SUPABASE_SERVICE_ROLE_JWT: 'dev-jwt-token',
    });
    expect(env.supabaseServiceRoleJwt).toBe('dev-jwt-token');
    expect(env.nodeEnv).toBe('development');
  });

  it('allows production startup when SUPABASE_SERVICE_ROLE_JWT is absent', () => {
    const env = loadEnv({
      ...baseEnv,
      NODE_ENV: 'production',
    });
    expect(env.supabaseServiceRoleJwt).toBeUndefined();
    expect(env.nodeEnv).toBe('production');

    const { serviceClient } = createSupabaseClients(env);
    expect(serviceClient.key).toBe(baseEnv.SUPABASE_SERVICE_ROLE_KEY);
    expect(serviceClient.options.global).toBeUndefined();
  });
});
