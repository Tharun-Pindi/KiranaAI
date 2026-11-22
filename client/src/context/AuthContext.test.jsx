import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, renderHook } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext.jsx';
import { supabase } from '../lib/supabase.js';

describe('AuthContext', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('throws an error if useAuth is accessed outside AuthProvider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useAuth())).toThrow(
      'useAuth must be used within an AuthProvider'
    );
    consoleSpy.mockRestore();
  });

  it('restores persisted session on mount and sets user and loading to false', async () => {
    const mockUser = { id: 'usr-123', email: 'owner@kirana.store' };
    const mockSession = { access_token: 'tok-123', user: mockUser };

    vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({
      data: { session: mockSession },
      error: null,
    });

    function TestComponent() {
      const { user, session, loading } = useAuth();
      if (loading) return <div>Loading...</div>;
      return (
        <div>
          <span data-testid="user-email">{user?.email}</span>
          <span data-testid="has-session">{session ? 'yes' : 'no'}</span>
        </div>
      );
    }

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    expect(screen.getByText('Loading...')).toBeInTheDocument();

    const userEmailEl = await screen.findByTestId('user-email');
    expect(userEmailEl).toHaveTextContent('owner@kirana.store');
    expect(screen.getByTestId('has-session')).toHaveTextContent('yes');
  });

  it('waits for Supabase URL callback initialization before restoring session', async () => {
    let finishInitialization;
    const initializeSpy = vi
      .spyOn(supabase.auth, 'initialize')
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishInitialization = resolve;
        })
      );
    const getSessionSpy = vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({
      data: { session: { user: { id: 'usr-recovery', email: 'recovery@kirana.store' } } },
      error: null,
    });
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValueOnce({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    function TestComponent() {
      const { loading, user } = useAuth();
      return <div>{loading ? 'Initializing...' : user?.email}</div>;
    }

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    expect(screen.getByText('Initializing...')).toBeInTheDocument();
    expect(initializeSpy).toHaveBeenCalledOnce();
    expect(getSessionSpy).not.toHaveBeenCalled();

    await act(async () => {
      finishInitialization({ error: null });
    });

    expect(await screen.findByText('recovery@kirana.store')).toBeInTheDocument();
    expect(getSessionSpy).toHaveBeenCalledOnce();
  });

  it('cleans up onAuthStateChange subscription on unmount', async () => {
    const unsubscribeMock = vi.fn();
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockReturnValueOnce({
      data: { subscription: { unsubscribe: unsubscribeMock } },
    });

    const { unmount } = render(
      <AuthProvider>
        <div>Content</div>
      </AuthProvider>
    );

    unmount();
    expect(unsubscribeMock).toHaveBeenCalled();
  });

  it('delegates signInWithPassword to supabase auth and handles response', async () => {
    const mockUser = { id: 'usr-1', email: 'test@example.com' };
    const mockSession = { access_token: 'abc', user: mockUser };

    const signInSpy = vi
      .spyOn(supabase.auth, 'signInWithPassword')
      .mockResolvedValueOnce({
        data: { user: mockUser, session: mockSession },
        error: null,
      });

    let auth;
    function Consumer() {
      auth = useAuth();
      return <div>Ready</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await act(async () => {
      const res = await auth.signIn('test@example.com', 'password123');
      expect(res.user.email).toBe('test@example.com');
    });

    expect(signInSpy).toHaveBeenCalledWith({
      email: 'test@example.com',
      password: 'password123',
    });
  });

  it('delegates signOut to supabase auth and clears user and session', async () => {
    const signOutSpy = vi
      .spyOn(supabase.auth, 'signOut')
      .mockResolvedValueOnce({ error: null });

    let auth;
    function Consumer() {
      auth = useAuth();
      return (
        <div>
          <span data-testid="status">{auth.user ? 'logged-in' : 'logged-out'}</span>
        </div>
      );
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await act(async () => {
      await auth.signOut();
    });

    expect(signOutSpy).toHaveBeenCalled();
    expect(screen.getByTestId('status')).toHaveTextContent('logged-out');
  });

  it('delegates updatePassword to supabase auth updateUser', async () => {
    const updateSpy = vi
      .spyOn(supabase.auth, 'updateUser')
      .mockResolvedValueOnce({
        data: { user: { id: 'usr-1', email: 'user@example.com' } },
        error: null,
      });

    let auth;
    function Consumer() {
      auth = useAuth();
      return <div>Ready</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await act(async () => {
      const res = await auth.updatePassword('newSecurePassword123');
      expect(res.user.email).toBe('user@example.com');
    });

    expect(updateSpy).toHaveBeenCalledWith({
      password: 'newSecurePassword123',
    });
  });

  it('delegates exchangeCodeForSession to supabase auth', async () => {
    const exchangeSpy = vi
      .spyOn(supabase.auth, 'exchangeCodeForSession')
      .mockResolvedValueOnce({
        data: {
          session: { access_token: 'new-token' },
          user: { id: 'usr-1' },
        },
        error: null,
      });

    let auth;
    function Consumer() {
      auth = useAuth();
      return <div>Ready</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await act(async () => {
      const res = await auth.exchangeCodeForSession('test-pkce-code');
      expect(res.session.access_token).toBe('new-token');
    });

    expect(exchangeSpy).toHaveBeenCalledWith('test-pkce-code');
  });

  it('delegates resetPasswordForEmail to supabase auth', async () => {
    const resetSpy = vi
      .spyOn(supabase.auth, 'resetPasswordForEmail')
      .mockResolvedValueOnce({
        data: {},
        error: null,
      });

    let auth;
    function Consumer() {
      auth = useAuth();
      return <div>Ready</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await act(async () => {
      await auth.resetPasswordForEmail('user@example.com', {
        redirectTo: 'http://localhost:5173/reset-password',
      });
    });

    expect(resetSpy).toHaveBeenCalledWith('user@example.com', {
      redirectTo: 'http://localhost:5173/reset-password',
    });
  });
});
