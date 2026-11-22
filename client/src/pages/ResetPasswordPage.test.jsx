import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ResetPasswordPage from './ResetPasswordPage.jsx';
import { AuthContext } from '../context/AuthContext.jsx';

function renderResetPassword({
  authValue = {},
  initialEntries = ['/reset-password'],
} = {}) {
  const defaultAuth = {
    user: null,
    session: null,
    loading: false,
    initializationError: null,
    isPasswordRecovery: false,
    updatePassword: vi.fn().mockResolvedValue({ user: { email: 'user@kirana.store' } }),
    exchangeCodeForSession: vi.fn().mockResolvedValue({
      session: { user: { email: 'user@kirana.store' } },
      user: { email: 'user@kirana.store' },
    }),
    setSessionDirect: vi.fn().mockResolvedValue({
      session: { user: { email: 'user@kirana.store' } },
      user: { email: 'user@kirana.store' },
    }),
    ...authValue,
  };

  const renderPage = (value) => (
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/login" element={<div>Login Page Destination</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
  const rendered = render(renderPage(defaultAuth));

  return {
    ...rendered,
    authValue: defaultAuth,
    rerenderWithAuth: (overrides = {}) => {
      Object.assign(defaultAuth, overrides);
      rendered.rerender(renderPage(defaultAuth));
    },
  };
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete window.location;
    window.location = new window.URL('http://localhost:5173/reset-password');
  });

  it('uses the session established by Supabase for a PKCE recovery callback without exchanging twice', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password?code=recovery-code-123');

    const exchangeMock = vi.fn().mockResolvedValue({
      session: { user: { email: 'user@kirana.store' } },
      user: { email: 'user@kirana.store' },
    });

    renderResetPassword({
      authValue: {
        exchangeCodeForSession: exchangeMock,
        user: { email: 'user@kirana.store' },
        session: { user: { email: 'user@kirana.store' } },
        isPasswordRecovery: true,
      },
      initialEntries: ['/reset-password?code=recovery-code-123'],
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();
    expect(exchangeMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('recovery-email-display')).toHaveTextContent('user@kirana.store');
    expect(screen.getByTestId('recovery-new-password-input')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-confirm-password-input')).toBeInTheDocument();
  });

  it('accepts a hash-token recovery callback after Supabase has established its session', async () => {
    window.location = new window.URL(
      'http://localhost:5173/reset-password#access_token=access-token&refresh_token=refresh-token&type=recovery'
    );
    const setSessionMock = vi.fn();

    renderResetPassword({
      authValue: {
        user: { email: 'user@kirana.store' },
        session: { user: { email: 'user@kirana.store' } },
        isPasswordRecovery: true,
        setSessionDirect: setSessionMock,
      },
      initialEntries: [
        '/reset-password#access_token=access-token&refresh_token=refresh-token&type=recovery',
      ],
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();
    expect(setSessionMock).not.toHaveBeenCalled();
  });

  it('waits for Supabase callback initialization before verifying the recovery session', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password?code=recovery-code-123');

    const rendered = renderResetPassword({
      authValue: { loading: true },
      initialEntries: ['/reset-password?code=recovery-code-123'],
    });

    expect(screen.getByTestId('recovery-verifying')).toBeInTheDocument();
    expect(screen.queryByTestId('recovery-error-view')).not.toBeInTheDocument();

    rendered.rerenderWithAuth({
      loading: false,
      session: { user: { email: 'user@kirana.store' } },
      user: { email: 'user@kirana.store' },
      isPasswordRecovery: true,
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();
  });

  it('validates password minimum length and confirmation match', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password');

    const updatePasswordMock = vi.fn();
    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
        isPasswordRecovery: true,
        updatePassword: updatePasswordMock,
      },
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();

    // 1. Submit empty
    fireEvent.click(screen.getByTestId('recovery-submit-btn'));
    expect(await screen.findByText('Password is required.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();

    // 2. Short password (< 6 chars)
    fireEvent.change(screen.getByTestId('recovery-new-password-input'), {
      target: { value: '123' },
    });
    fireEvent.change(screen.getByTestId('recovery-confirm-password-input'), {
      target: { value: '123' },
    });
    fireEvent.click(screen.getByTestId('recovery-submit-btn'));
    expect(await screen.findByText('Password must be at least 6 characters.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();

    // 3. Password mismatch
    fireEvent.change(screen.getByTestId('recovery-new-password-input'), {
      target: { value: 'validPassword123' },
    });
    fireEvent.change(screen.getByTestId('recovery-confirm-password-input'), {
      target: { value: 'differentPassword456' },
    });
    fireEvent.click(screen.getByTestId('recovery-submit-btn'));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();
  });

  it('successfully updates password and redirects to login page', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password');

    const updatePasswordMock = vi.fn().mockResolvedValue({
      user: { id: 'usr-1', email: 'user@kirana.store' },
    });

    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
        isPasswordRecovery: true,
        updatePassword: updatePasswordMock,
      },
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('recovery-new-password-input'), {
      target: { value: 'brandNewSecurePassword99' },
    });
    fireEvent.change(screen.getByTestId('recovery-confirm-password-input'), {
      target: { value: 'brandNewSecurePassword99' },
    });

    fireEvent.click(screen.getByTestId('recovery-submit-btn'));

    await waitFor(() => {
      expect(updatePasswordMock).toHaveBeenCalledWith('brandNewSecurePassword99');
    });

    expect(
      await screen.findByText('Password reset successfully! Redirecting to sign in...')
    ).toBeInTheDocument();

    expect(await screen.findByText('Login Page Destination')).toBeInTheDocument();
  });

  it('displays error view when recovery link is expired or invalid', async () => {
    window.location = new window.URL(
      'http://localhost:5173/reset-password?error=access_denied&error_code=otp_expired&error_description=Recovery+link+is+invalid+or+has+expired'
    );

    const rendered = renderResetPassword({
      authValue: { loading: true },
      initialEntries: [
        '/reset-password?error=access_denied&error_code=otp_expired&error_description=Recovery+link+is+invalid+or+has+expired',
      ],
    });

    expect(screen.getByTestId('recovery-verifying')).toBeInTheDocument();
    rendered.rerenderWithAuth({ loading: false });

    expect(await screen.findByTestId('recovery-error-view')).toBeInTheDocument();
    expect(screen.getByText('Password Reset Link Invalid')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-error-message')).toHaveTextContent(
      'Recovery link is invalid or has expired'
    );
    expect(screen.getByRole('link', { name: /Go to Sign In/i })).toHaveAttribute('href', '/login');
  });

  it('displays error view when navigating to page without code or active session', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password');

    renderResetPassword({
      authValue: {
        user: null,
        session: null,
      },
    });

    expect(await screen.findByTestId('recovery-error-view')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-error-message')).toHaveTextContent(
      /No active password recovery link detected/i
    );
  });

  it('rejects a pre-existing session when the recovery callback failed', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password?code=expired-code');

    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
        initializationError: 'Recovery code is invalid or expired',
      },
      initialEntries: ['/reset-password?code=expired-code'],
    });

    expect(await screen.findByTestId('recovery-error-view')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-error-message')).toHaveTextContent(
      'Recovery code is invalid or expired'
    );
  });

  it('does not treat an unprocessed PKCE code and existing session as recovery proof', async () => {
    window.location = new window.URL('http://localhost:5173/reset-password?code=unused-code');

    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
      },
      initialEntries: ['/reset-password?code=unused-code'],
    });

    expect(await screen.findByTestId('recovery-error-view')).toBeInTheDocument();
    expect(screen.queryByTestId('recovery-new-password-input')).not.toBeInTheDocument();
  });
});
