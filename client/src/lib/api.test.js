import { describe, it, expect, vi, beforeEach } from 'vitest';
import apiClient from './api.js';
import { supabase } from './supabase.js';

describe('API Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('is initialized with an API base URL and JSON header', () => {
    expect(apiClient.defaults.headers['Content-Type']).toBe('application/json');
    expect(apiClient.defaults.baseURL).toMatch(/\/api\/v1/);
  });

  it('attaches the Supabase access token to request headers when available', async () => {
    const mockToken = 'mock-access-token-12345';
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({
      data: {
        session: {
          access_token: mockToken,
        },
      },
      error: null,
    });

    // Run the request interceptor handler
    const requestInterceptor = apiClient.interceptors.request.handlers[0];
    const initialConfig = { headers: {} };
    const modifiedConfig = await requestInterceptor.fulfilled(initialConfig);

    expect(modifiedConfig.headers.Authorization).toBe(`Bearer ${mockToken}`);
  });

  it('does not attach authorization header when no session exists', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });

    const requestInterceptor = apiClient.interceptors.request.handlers[0];
    const initialConfig = { headers: {} };
    const modifiedConfig = await requestInterceptor.fulfilled(initialConfig);

    expect(modifiedConfig.headers.Authorization).toBeUndefined();
  });

  it('safely handles 401 response without redirect loops when on auth pages', async () => {
    const responseInterceptor = apiClient.interceptors.response.handlers[0];
    const originalPathname = window.location.pathname;

    window.history.pushState({}, '', '/login');

    const error401 = {
      response: {
        status: 401,
        data: { message: 'Unauthorized' },
      },
    };

    await expect(responseInterceptor.rejected(error401)).rejects.toEqual(error401);
    // Path should remain /login, avoiding redirect loops
    expect(window.location.pathname).toBe('/login');

    window.history.pushState({}, '', originalPathname);
  });
});
