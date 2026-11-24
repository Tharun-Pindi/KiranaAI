import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import LoginPage from './LoginPage.jsx';
import RegisterPage from './RegisterPage.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import ShopGuard from '../components/ShopGuard.jsx';
import { AuthContext } from '../context/AuthContext.jsx';
import { ShopContext } from '../context/ShopContext.jsx';

function renderWithAuth(ui, authValue = {}, initialEntries = ['/']) {
  const defaultAuth = {
    user: null,
    session: null,
    loading: false,
    error: null,
    isConfigured: true,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    resetPasswordForEmail: vi.fn().mockResolvedValue({}),
    ...authValue,
  };

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    ),
    authValue: defaultAuth,
  };
}

describe('LoginPage', () => {
  it('renders email, password, and sign-in button', () => {
    renderWithAuth(<LoginPage />, {}, ['/login']);

    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Create one now/i })).toHaveAttribute(
      'href',
      '/register'
    );
  });

  it('validates required fields on client-side submit', async () => {
    const signInMock = vi.fn();
    renderWithAuth(<LoginPage />, { signIn: signInMock }, ['/login']);

    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByText('Email address is required.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('validates email format and minimum password length', async () => {
    const signInMock = vi.fn();
    renderWithAuth(<LoginPage />, { signIn: signInMock }, ['/login']);

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'invalid-email' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: '123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByText('Please enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 6 characters.')).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('calls signIn with credentials when valid', async () => {
    const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
    renderWithAuth(<LoginPage />, { signIn: signInMock }, ['/login']);

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'owner@kirana.store' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'password123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(signInMock).toHaveBeenCalledWith({
        email: 'owner@kirana.store',
        password: 'password123',
      });
    });
  });

  it('opens forgot password modal and triggers password recovery email', async () => {
    const resetPasswordMock = vi.fn().mockResolvedValue({});
    renderWithAuth(<LoginPage />, { resetPasswordForEmail: resetPasswordMock }, ['/login']);

    fireEvent.click(screen.getByTestId('forgot-password-link'));

    expect(screen.getByTestId('forgot-password-modal')).toBeInTheDocument();
    expect(screen.getByText('Reset Your Password')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('forgot-email-input'), {
      target: { value: 'user@kirana.store' },
    });

    fireEvent.click(screen.getByTestId('send-reset-link-btn'));

    await waitFor(() => {
      expect(resetPasswordMock).toHaveBeenCalledWith('user@kirana.store', {
        redirectTo: expect.stringContaining('/reset-password'),
      });
    });

    expect(await screen.findByTestId('forgot-password-success')).toHaveTextContent(
      'password reset link has been sent'
    );
  });

  describe('SEC-08: login redirect handling', () => {
    function renderLoginWithRoutes(initialEntries, signInMock) {
      return renderWithAuth(
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/inventory" element={<div>Inventory Page Mock</div>} />
          <Route path="/accept-invitation" element={<div>Accept Invitation Page Mock</div>} />
          <Route path="/sales" element={<div>Sales Page Mock</div>} />
          <Route path="/" element={<div>Dashboard Home Mock</div>} />
        </Routes>,
        { signIn: signInMock },
        initialEntries
      );
    }

    async function fillAndSubmitLogin() {
      fireEvent.change(screen.getByLabelText(/Email Address/i), {
        target: { value: 'owner@kirana.store' },
      });
      fireEvent.change(screen.getByLabelText(/^Password/i), {
        target: { value: 'password123' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
      });
    }

    it('navigates to valid internal route from ?redirect query param', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login?redirect=/inventory'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Inventory Page Mock')).toBeInTheDocument();
      expect(screen.queryByText('Dashboard Home Mock')).not.toBeInTheDocument();
    });

    it('preserves query parameters on internal redirect (e.g. staff invitation token)', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'staff@kirana.store' } });
      renderLoginWithRoutes(
        ['/login?redirect=%2Faccept-invitation%3Ftoken%3Dd1b2c3d4e5f64a1b8c2d3e4f5a6b7c01'],
        signInMock
      );

      await fillAndSubmitLogin();

      expect(await screen.findByText('Accept Invitation Page Mock')).toBeInTheDocument();
    });

    it('rejects external URL https://evil.example and falls back safely to root', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login?redirect=https://evil.example'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
      expect(screen.queryByText(/External navigation is not allowed/i)).not.toBeInTheDocument();
    });

    it('rejects protocol-relative URL //evil.example and falls back safely to root', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login?redirect=%2F%2Fevil.example'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
    });

    it('rejects backslash bypass /\\evil.example and falls back safely to root', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login?redirect=%2F%5Cevil.example'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
    });

    it('rejects unsafe scheme javascript:alert(1) and falls back safely to root', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login?redirect=javascript%3Aalert(1)'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
    });

    it('navigates to location.state.from when no redirect query param is present', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(
        [{ pathname: '/login', state: { from: { pathname: '/sales' } } }],
        signInMock
      );

      await fillAndSubmitLogin();

      expect(await screen.findByText('Sales Page Mock')).toBeInTheDocument();
    });

    it('sanitizes malicious location.state.from and falls back safely to root', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(
        [{ pathname: '/login', state: { from: { pathname: 'https://evil.example' } } }],
        signInMock
      );

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
    });

    it('falls back to location.state.from when ?redirect is malicious', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(
        [
          {
            pathname: '/login',
            search: '?redirect=https://evil.example',
            state: { from: { pathname: '/inventory' } },
          },
        ],
        signInMock
      );

      await fillAndSubmitLogin();

      expect(await screen.findByText('Inventory Page Mock')).toBeInTheDocument();
    });

    it('defaults to root "/" when both redirect param and location.state.from are missing', async () => {
      const signInMock = vi.fn().mockResolvedValueOnce({ user: { email: 'owner@kirana.store' } });
      renderLoginWithRoutes(['/login'], signInMock);

      await fillAndSubmitLogin();

      expect(await screen.findByText('Dashboard Home Mock')).toBeInTheDocument();
    });
  });
});

describe('RegisterPage', () => {
  it('validates password confirmation match', async () => {
    const signUpMock = vi.fn();
    renderWithAuth(<RegisterPage />, { signUp: signUpMock }, ['/register']);

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'owner@kirana.store' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'mismatch456' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(signUpMock).not.toHaveBeenCalled();
  });

  it('submits signup with full_name metadata for Supabase profile trigger', async () => {
    const signUpMock = vi.fn().mockResolvedValueOnce({
      user: { id: 'usr-1', email: 'owner@kirana.store' },
      session: { access_token: 'token-abc' },
    });

    renderWithAuth(<RegisterPage />, { signUp: signUpMock }, ['/register']);

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Ramesh Patel' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'owner@kirana.store' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'password123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(signUpMock).toHaveBeenCalledWith({
        email: 'owner@kirana.store',
        password: 'password123',
        options: {
          data: {
            full_name: 'Ramesh Patel',
          },
        },
      });
    });
  });
});

describe('ProtectedRoute', () => {
  it('redirects unauthenticated user to /login', () => {
    renderWithAuth(
      <Routes>
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <div>Secret Dashboard</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<div>Login Page Mock</div>} />
      </Routes>,
      { user: null, loading: false },
      ['/dashboard']
    );

    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
    expect(screen.getByText('Login Page Mock')).toBeInTheDocument();
  });

  it('renders protected child component when user is authenticated', () => {
    renderWithAuth(
      <Routes>
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <div>Secret Dashboard</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      { user: { id: 'u-1', email: 'owner@kirana.store' }, loading: false },
      ['/dashboard']
    );

    expect(screen.getByText('Secret Dashboard')).toBeInTheDocument();
  });
});

describe('ShopGuard Routing', () => {
  it('redirects authenticated user without a shop to /onboarding', () => {
    const defaultAuth = {
      user: { id: 'usr-1', email: 'owner@kirana.store' },
      loading: false,
    };
    const mockShopValue = {
      hasShop: false,
      loadingShops: false,
    };

    render(
      <AuthContext.Provider value={defaultAuth}>
        <ShopContext.Provider value={mockShopValue}>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <div>Dashboard Protected Content</div>
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route path="/onboarding" element={<div>Onboarding Form Page</div>} />
            </Routes>
          </MemoryRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>
    );

    expect(screen.queryByText('Dashboard Protected Content')).not.toBeInTheDocument();
    expect(screen.getByText('Onboarding Form Page')).toBeInTheDocument();
  });

  it('allows access to dashboard when user has an active shop', () => {
    const defaultAuth = {
      user: { id: 'usr-1', email: 'owner@kirana.store' },
      loading: false,
    };
    const mockShopValue = {
      hasShop: true,
      loadingShops: false,
    };

    render(
      <AuthContext.Provider value={defaultAuth}>
        <ShopContext.Provider value={mockShopValue}>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <div>Dashboard Protected Content</div>
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route path="/onboarding" element={<div>Onboarding Form Page</div>} />
            </Routes>
          </MemoryRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>
    );

    expect(screen.getByText('Dashboard Protected Content')).toBeInTheDocument();
  });
});
