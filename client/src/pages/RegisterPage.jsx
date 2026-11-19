import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function RegisterPage() {
  const { signUp, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [successInfo, setSuccessInfo] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your password.';
    } else if (confirmPassword !== password) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);
    setSuccessInfo(null);

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const data = await signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
        },
      });

      // If user session is granted immediately, navigate to authenticated home
      if (data?.session) {
        navigate('/', { replace: true });
      } else {
        // When email confirmation is enabled, Supabase returns a user but no active session
        setSuccessInfo(
          'Registration successful! Please check your email to confirm your account before signing in.'
        );
      }
    } catch (err) {
      let message = err?.message || 'Failed to create account. Please try again.';
      if (err?.message?.includes('User already registered')) {
        message = 'An account with this email address already exists. Please sign in instead.';
      } else if (err?.message?.includes('Password should be at least')) {
        message = 'Password must be at least 6 characters long.';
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
          Register your store owner account to get started
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface py-8 px-6 shadow-sm border border-border rounded-2xl sm:px-10">
          <h2 className="text-xl font-semibold text-primary mb-6">Create an account</h2>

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

          {successInfo ? (
            <div className="space-y-4">
              <div
                className="p-4 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-sm"
                role="status"
              >
                <div className="font-semibold mb-1">Check Your Email</div>
                <p className="text-xs text-secondary leading-relaxed">{successInfo}</p>
              </div>
              <Link
                to="/login"
                className="w-full bg-accent hover:bg-[#126b4a] text-white py-2.5 px-4 rounded-lg font-medium text-sm transition-all flex items-center justify-center shadow-sm"
              >
                Proceed to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {formError && (
                <div
                  className="p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-sm flex items-start space-x-2"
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

              <div>
                <label htmlFor="fullName" className="block text-sm font-medium text-primary mb-1">
                  Full Name <span className="text-secondary text-xs">(Optional)</span>
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ramesh Kumar"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-primary mb-1">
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
                  <p id="email-error" className="mt-1 text-xs text-red-600 font-medium" role="alert">
                    {errors.email}
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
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
                  autoComplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                  }}
                  placeholder="At least 6 characters"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                    errors.password ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                  }`}
                />
                {errors.password && (
                  <p
                    id="password-error"
                    className="mt-1 text-xs text-red-600 font-medium"
                    role="alert"
                  >
                    {errors.password}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="confirmPassword"
                  className="block text-sm font-medium text-primary mb-1"
                >
                  Confirm Password
                </label>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid={Boolean(errors.confirmPassword)}
                  aria-describedby={errors.confirmPassword ? 'confirm-password-error' : undefined}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (errors.confirmPassword) {
                      setErrors((prev) => ({ ...prev, confirmPassword: null }));
                    }
                  }}
                  placeholder="Repeat your password"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                    errors.confirmPassword
                      ? 'border-red-400 bg-red-50/20'
                      : 'border-border bg-white'
                  }`}
                />
                {errors.confirmPassword && (
                  <p
                    id="confirm-password-error"
                    className="mt-1 text-xs text-red-600 font-medium"
                    role="alert"
                  >
                    {errors.confirmPassword}
                  </p>
                )}
              </div>

              <div className="pt-2">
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
                      <span>Creating Account...</span>
                    </>
                  ) : (
                    'Create Account'
                  )}
                </button>
              </div>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-border text-center">
            <p className="text-sm text-secondary">
              Already have an account?{' '}
              <Link
                to="/login"
                className="font-medium text-accent hover:text-[#126b4a] underline-offset-2 hover:underline focus:outline-none focus:ring-1 focus:ring-accent rounded"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
