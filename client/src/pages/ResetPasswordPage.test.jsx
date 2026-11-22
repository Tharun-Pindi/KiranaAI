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

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/login" element={<div>Login Page Destination</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    ),
    authValue: defaultAuth,
  };
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete window.location;
    window.location = new URL('http://localhost:5173/reset-password');
  });

  it('exchanges recovery code, verifies session, and renders password reset form', async () => {
    window.location = new URL('http://localhost:5173/reset-password?code=recovery-code-123');

    const exchangeMock = vi.fn().mockResolvedValue({
      session: { user: { email: 'user@kirana.store' } },
      user: { email: 'user@kirana.store' },
    });

    renderResetPassword({
      authValue: {
        exchangeCodeForSession: exchangeMock,
        user: { email: 'user@kirana.store' },
        session: { user: { email: 'user@kirana.store' } },
      },
      initialEntries: ['/reset-password?code=recovery-code-123'],
    });

    await waitFor(() => {
      expect(exchangeMock).toHaveBeenCalledWith('recovery-code-123');
    });

    expect(await screen.findByText('Choose a New Password')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-email-display')).toHaveTextContent('user@kirana.store');
    expect(screen.getByTestId('recovery-new-password-input')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-confirm-password-input')).toBeInTheDocument();
  });

  it('validates password minimum length and confirmation match', async () => {
    window.location = new URL('http://localhost:5173/reset-password');

    const updatePasswordMock = vi.fn();
    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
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
    window.location = new URL('http://localhost:5173/reset-password');

    const updatePasswordMock = vi.fn().mockResolvedValue({
      user: { id: 'usr-1', email: 'user@kirana.store' },
    });

    renderResetPassword({
      authValue: {
        user: { id: 'usr-1', email: 'user@kirana.store' },
        session: { user: { id: 'usr-1', email: 'user@kirana.store' } },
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
    window.location = new URL(
      'http://localhost:5173/reset-password?error=access_denied&error_code=otp_expired&error_description=Recovery+link+is+invalid+or+has+expired'
    );

    renderResetPassword({
      initialEntries: [
        '/reset-password?error=access_denied&error_code=otp_expired&error_description=Recovery+link+is+invalid+or+has+expired',
      ],
    });

    expect(await screen.findByTestId('recovery-error-view')).toBeInTheDocument();
    expect(screen.getByText('Password Reset Link Invalid')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-error-message')).toHaveTextContent(
      'Recovery link is invalid or has expired'
    );
    expect(screen.getByRole('link', { name: /Go to Sign In/i })).toHaveAttribute('href', '/login');
  });

  it('displays error view when navigating to page without code or active session', async () => {
    window.location = new URL('http://localhost:5173/reset-password');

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
});
