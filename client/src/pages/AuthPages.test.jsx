import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
