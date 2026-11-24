import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AcceptInvitationPage from './AcceptInvitationPage.jsx';
import { AuthContext } from '../context/AuthContext.jsx';
import { ShopContext } from '../context/ShopContext.jsx';

function renderAcceptInvitation({
  authValue = {},
  shopValue = {},
  initialEntries = ['/accept-invitation'],
} = {}) {
  const defaultAuth = {
    user: null,
    session: null,
    loading: false,
    updatePassword: vi.fn().mockResolvedValue({ user: { email: 'staff@kirana.store' } }),
    exchangeCodeForSession: vi.fn().mockResolvedValue({
      session: { user: { email: 'staff@kirana.store' } },
      user: { email: 'staff@kirana.store' },
    }),
    setSessionDirect: vi.fn().mockResolvedValue({
      session: { user: { email: 'staff@kirana.store' } },
      user: { email: 'staff@kirana.store' },
    }),
    ...authValue,
  };

  const defaultShop = {
    fetchMemberships: vi.fn().mockResolvedValue([]),
    ...shopValue,
  };

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <ShopContext.Provider value={defaultShop}>
          <MemoryRouter initialEntries={initialEntries}>
            <Routes>
              <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
              <Route path="/reset-password" element={<div>Reset Password Page</div>} />
              <Route path="/" element={<div>Dashboard Destination</div>} />
              <Route path="/login" element={<div>Login Page</div>} />
            </Routes>
          </MemoryRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>
    ),
    authValue: defaultAuth,
    shopValue: defaultShop,
  };
}

describe('AcceptInvitationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete window.location;
    window.location = new URL('http://localhost:5173/accept-invitation');
  });

  it('exchanges PKCE code, verifies session, and renders password setup form with staff email', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation?code=valid-pkce-code');

    const exchangeMock = vi.fn().mockImplementation(async () => {
      return {
        session: { user: { email: 'invited-staff@kirana.store' } },
        user: { email: 'invited-staff@kirana.store' },
      };
    });

    renderAcceptInvitation({
      authValue: {
        exchangeCodeForSession: exchangeMock,
        user: { email: 'invited-staff@kirana.store' },
        session: { user: { email: 'invited-staff@kirana.store' } },
      },
      initialEntries: ['/accept-invitation?code=valid-pkce-code'],
    });

    await waitFor(() => {
      expect(exchangeMock).toHaveBeenCalledWith('valid-pkce-code');
    });

    expect(await screen.findByText('Create Your Password')).toBeInTheDocument();
    expect(screen.getByTestId('staff-email-display')).toHaveTextContent('invited-staff@kirana.store');
    expect(screen.getByTestId('new-password-input')).toBeInTheDocument();
    expect(screen.getByTestId('confirm-password-input')).toBeInTheDocument();
  });

  it('authenticates session from hash fragment tokens and displays password setup form', async () => {
    window.location = new URL(
      'http://localhost:5173/accept-invitation#access_token=token-abc&refresh_token=refresh-xyz&type=invite'
    );

    const setSessionMock = vi.fn().mockResolvedValue({});

    renderAcceptInvitation({
      authValue: {
        setSessionDirect: setSessionMock,
        user: { email: 'hash-staff@kirana.store' },
        session: { user: { email: 'hash-staff@kirana.store' } },
      },
      initialEntries: [
        '/accept-invitation#access_token=token-abc&refresh_token=refresh-xyz&type=invite',
      ],
    });

    await waitFor(() => {
      expect(setSessionMock).toHaveBeenCalledWith({
        access_token: 'token-abc',
        refresh_token: 'refresh-xyz',
      });
    });

    expect(await screen.findByText('Create Your Password')).toBeInTheDocument();
  });

  it('validates password minimum length and password matching before submission', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation');

    const updatePasswordMock = vi.fn();
    renderAcceptInvitation({
      authValue: {
        user: { id: 'usr-1', email: 'staff@kirana.store' },
        session: { user: { id: 'usr-1', email: 'staff@kirana.store' } },
        updatePassword: updatePasswordMock,
      },
    });

    expect(await screen.findByText('Create Your Password')).toBeInTheDocument();

    // 1. Submit empty -> error
    fireEvent.click(screen.getByTestId('submit-password-btn'));
    expect(await screen.findByText('Password is required.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();

    // 2. Short password (< 6 chars)
    fireEvent.change(screen.getByTestId('new-password-input'), {
      target: { value: '12345' },
    });
    fireEvent.change(screen.getByTestId('confirm-password-input'), {
      target: { value: '12345' },
    });
    fireEvent.click(screen.getByTestId('submit-password-btn'));
    expect(await screen.findByText('Password must be at least 6 characters.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();

    // 3. Password mismatch
    fireEvent.change(screen.getByTestId('new-password-input'), {
      target: { value: 'validPassword123' },
    });
    fireEvent.change(screen.getByTestId('confirm-password-input'), {
      target: { value: 'differentPassword456' },
    });
    fireEvent.click(screen.getByTestId('submit-password-btn'));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(updatePasswordMock).not.toHaveBeenCalled();
  });

  it('successfully sets password via updateUser, refreshes memberships, and redirects to dashboard', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation');

    const updatePasswordMock = vi.fn().mockResolvedValue({
      user: { id: 'usr-1', email: 'staff@kirana.store' },
    });
    const fetchMembershipsMock = vi.fn().mockResolvedValue([
      { shop_id: 'shop-1', role: 'staff' },
    ]);

    renderAcceptInvitation({
      authValue: {
        user: { id: 'usr-1', email: 'staff@kirana.store' },
        session: { user: { id: 'usr-1', email: 'staff@kirana.store' } },
        updatePassword: updatePasswordMock,
      },
      shopValue: {
        fetchMemberships: fetchMembershipsMock,
      },
    });

    expect(await screen.findByText('Create Your Password')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('new-password-input'), {
      target: { value: 'superSecurePassword42' },
    });
    fireEvent.change(screen.getByTestId('confirm-password-input'), {
      target: { value: 'superSecurePassword42' },
    });

    fireEvent.click(screen.getByTestId('submit-password-btn'));

    await waitFor(() => {
      expect(updatePasswordMock).toHaveBeenCalledWith('superSecurePassword42');
    });

    expect(
      await screen.findByText(/Password created successfully! Opening your store dashboard.../)
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMembershipsMock).toHaveBeenCalled();
    });

    // Verify redirection to dashboard
    expect(await screen.findByText('Dashboard Destination')).toBeInTheDocument();
  });

  it('displays user-friendly error when invitation link is expired or invalid', async () => {
    window.location = new URL(
      'http://localhost:5173/accept-invitation?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );

    renderAcceptInvitation({
      initialEntries: [
        '/accept-invitation?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      ],
    });

    expect(await screen.findByTestId('invitation-error-view')).toBeInTheDocument();
    expect(screen.getByText('Invitation Link Expired or Invalid')).toBeInTheDocument();
    expect(screen.getByTestId('invitation-error-message')).toHaveTextContent(
      /expired or has already been used/i
    );
    expect(screen.getByRole('link', { name: /Go to Sign In/i })).toHaveAttribute(
      'href',
      '/login'
    );
    expect(screen.queryByTestId('new-password-input')).not.toBeInTheDocument();
  });

  it('displays error when PKCE code exchange fails (e.g. invalid or already used code)', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation?code=bad-code');

    const exchangeMock = vi.fn().mockRejectedValueOnce(new Error('Invalid or expired code'));

    renderAcceptInvitation({
      authValue: {
        exchangeCodeForSession: exchangeMock,
      },
      initialEntries: ['/accept-invitation?code=bad-code'],
    });

    expect(await screen.findByTestId('invitation-error-view')).toBeInTheDocument();
    expect(screen.getByTestId('invitation-error-message')).toHaveTextContent(
      /expired or has already been used/i
    );
    expect(screen.queryByTestId('new-password-input')).not.toBeInTheDocument();
  });

  it('displays error when visiting page without any invitation token or code', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation');

    renderAcceptInvitation({
      authValue: {
        user: null,
        session: null,
      },
    });

    expect(await screen.findByTestId('invitation-error-view')).toBeInTheDocument();
    expect(screen.getByTestId('invitation-error-message')).toHaveTextContent(
      /No active invitation link detected/i
    );
  });

  it('redirects to /reset-password if type=recovery is present in hash', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation#type=recovery');

    renderAcceptInvitation({
      initialEntries: ['/accept-invitation#type=recovery'],
    });

    expect(await screen.findByText('Reset Password Page')).toBeInTheDocument();
  });

  it('redirects to /reset-password if type=recovery is present in search query', async () => {
    window.location = new URL('http://localhost:5173/accept-invitation?type=recovery');

    renderAcceptInvitation({
      initialEntries: ['/accept-invitation?type=recovery'],
    });

    expect(await screen.findByText('Reset Password Page')).toBeInTheDocument();
  });
});
