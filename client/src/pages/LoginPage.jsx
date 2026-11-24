import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { sanitizeRedirectUrl } from '../lib/navigation.js';

export default function LoginPage() {
  const { signIn, isConfigured, resetPasswordForEmail, error: authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState(null);
  const [forgotSuccess, setForgotSuccess] = useState(null);
  const [isSendingForgot, setIsSendingForgot] = useState(false);

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setForgotError(null);
    setForgotSuccess(null);

    const trimmed = forgotEmail.trim();
    if (!trimmed) {
      setForgotError('Please enter your email address.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setForgotError('Please enter a valid email address.');
      return;
    }

    setIsSendingForgot(true);
    try {
      if (resetPasswordForEmail) {
        await resetPasswordForEmail(trimmed, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
      }
      setForgotSuccess(
        `If an account exists for ${trimmed}, a password reset link has been sent. Check your inbox.`
      );
    } catch (err) {
      setForgotError(err?.message || 'Failed to send password reset email. Please try again.');
    } finally {
      setIsSendingForgot(false);
    }
  };

  const validateForm = () => {
    const newErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      newErrors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      newErrors.email = 'Please enter a valid email address.';
    }

    if (!password) {
      newErrors.password = 'Password is required.';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    try {
      await signIn({
        email: email.trim(),
        password,
      });

      const searchParams = typeof window !== 'undefined' && window.URLSearchParams
        ? new window.URLSearchParams(location.search)
        : null;
      const redirectParam = searchParams ? searchParams.get('redirect') : null;
      const rawFromState = typeof location.state?.from === 'string'
        ? location.state.from
        : location.state?.from?.pathname
          ? `${location.state.from.pathname}${location.state.from.search || ''}${location.state.from.hash || ''}`
          : null;

      // Sanitize redirect parameter first; if invalid/absent fall back to sanitized location.state.from, then '/'
      const fromPath = redirectParam
        ? sanitizeRedirectUrl(redirectParam, rawFromState ? sanitizeRedirectUrl(rawFromState, '/') : '/')
        : (rawFromState ? sanitizeRedirectUrl(rawFromState, '/') : '/');

      navigate(fromPath, { replace: true });
    } catch (err) {
      let message = err?.message || 'Failed to sign in. Please try again.';
      if (err?.message?.includes('Invalid login credentials')) {
        message = 'Invalid email or password. Please verify your credentials.';
      } else if (err?.message?.includes('Email not confirmed')) {
        message = 'Your email address has not been confirmed yet. Please check your inbox.';
      }
      setFormError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-softGreen text-accent mb-3">
          <svg
            className="w-7 h-7"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
            />
          </svg>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-primary">KiranaAI</h1>
        <p className="mt-2 text-sm text-secondary">
          Smart Inventory & Business Management for Independent Retailers
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface py-8 px-6 shadow-sm border border-border rounded-2xl sm:px-10">
          <h2 className="text-xl font-semibold text-primary mb-6">Sign in to your account</h2>

          {!isConfigured && (
            <div
              className="mb-6 p-4 rounded-xl bg-warning border border-[#F3E2C6] text-primary text-sm"
              role="alert"
            >
              <div className="font-semibold text-accent mb-1">Configuration Required</div>
              <p className="text-xs text-secondary leading-relaxed">
                Supabase client environment variables are not configured. Set{' '}
                <code className="font-mono bg-white px-1 py-0.5 rounded text-primary">
                  VITE_SUPABASE_URL
                </code>{' '}
                and{' '}
                <code className="font-mono bg-white px-1 py-0.5 rounded text-primary">
                  VITE_SUPABASE_ANON_KEY
                </code>{' '}
                in your client environment.
              </p>
            </div>
          )}

          {formError && (
            <div
              className="mb-6 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-sm flex items-start space-x-2"
              role="alert"
            >
              <svg
                className="w-5 h-5 flex-shrink-0 mt-0.5 text-[#B91C1C]"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-primary mb-1.5">
                Email Address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'email-error' : undefined}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
                }}
                placeholder="storeowner@example.com"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                  errors.email ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                }`}
              />
              {errors.email && (
                <p id="email-error" className="mt-1.5 text-xs text-red-600 font-medium" role="alert">
                  {errors.email}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="password" className="block text-sm font-medium text-primary">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs text-secondary hover:text-accent font-medium focus:outline-none"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'password-error' : undefined}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                }}
                placeholder="••••••••"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                  errors.password ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                }`}
              />
              {errors.password && (
                <p
                  id="password-error"
                  className="mt-1.5 text-xs text-red-600 font-medium"
                  role="alert"
                >
                  {errors.password}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end -mt-2">
              <button
                type="button"
                onClick={() => {
                  setShowForgotModal(true);
                  setForgotError(null);
                  setForgotSuccess(null);
                  setForgotEmail(email.trim());
                }}
                className="text-xs text-accent hover:underline font-medium focus:outline-none"
                data-testid="forgot-password-link"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !isConfigured}
              className="w-full bg-accent hover:bg-[#126b4a] text-white py-2.5 px-4 rounded-lg font-medium text-sm transition-all focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center shadow-sm"
            >
              {isSubmitting ? (
                <>
                  <svg
                    className="animate-spin -ml-1 mr-2 h-4 w-4 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>Signing in...</span>
                </>
              ) : (
                'Sign In'
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-border text-center">
            <p className="text-sm text-secondary">
              Don't have an account?{' '}
              <Link
                to="/register"
                className="font-medium text-accent hover:text-[#126b4a] underline-offset-2 hover:underline focus:outline-none focus:ring-1 focus:ring-accent rounded"
              >
                Create one now
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/40 flex items-center justify-center p-4"
          data-testid="forgot-password-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-border shadow-xl max-w-md w-full p-6 sm:p-8">
            <div className="flex items-center justify-between pb-3 border-b border-border mb-4">
              <h3 className="text-lg font-bold text-primary">Reset Your Password</h3>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="text-secondary hover:text-primary text-xs font-semibold px-2 py-1 rounded"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-secondary mb-4 leading-relaxed">
              Enter your account email address and we'll send you a link to reset your password.
            </p>

            {forgotError && (
              <div
                className="mb-4 p-3 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs"
                role="alert"
                data-testid="forgot-password-error"
              >
                {forgotError}
              </div>
            )}

            {forgotSuccess && (
              <div
                className="mb-4 p-3 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-xs font-medium"
                role="status"
                data-testid="forgot-password-success"
              >
                {forgotSuccess}
              </div>
            )}

            <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="forgotEmail" className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1">
                  Email Address
                </label>
                <input
                  id="forgotEmail"
                  data-testid="forgot-email-input"
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="you@kirana.store"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="px-4 py-2 border border-border rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="send-reset-link-btn"
                  disabled={isSendingForgot}
                  className="px-4 py-2 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors disabled:opacity-50"
                >
                  {isSendingForgot ? 'Sending...' : 'Send Reset Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
