import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  KeyRound,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { supabase } from '../lib/supabase.js';

export default function ResetPasswordPage() {
  const {
    user,
    session,
    loading: authLoading,
    updatePassword,
    exchangeCodeForSession,
    setSessionDirect,
  } = useAuth();
  const navigate = useNavigate();

  // Status: 'verifying' | 'ready' | 'error' | 'success'
  const [status, setStatus] = useState('verifying');
  const [errorMessage, setErrorMessage] = useState(null);

  // Form states
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState(null);

  const verifiedRef = useRef(false);

  useEffect(() => {
    if (verifiedRef.current) return;

    const verifyRecovery = async () => {
      const searchParams = new URLSearchParams(window.location.search);
      const hashString = window.location.hash.startsWith('#')
        ? window.location.hash.substring(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashString);

      // Check for errors
      const urlError = searchParams.get('error') || hashParams.get('error');
      const urlErrorCode = searchParams.get('error_code') || hashParams.get('error_code');
      const urlErrorDescription =
        searchParams.get('error_description') || hashParams.get('error_description');

      if (urlError || urlErrorCode) {
        verifiedRef.current = true;
        setStatus('error');
        setErrorMessage(
          urlErrorDescription ||
            'This password recovery link has expired or is invalid. Please request a new password reset.'
        );
        return;
      }

      // Handle PKCE code
      const code = searchParams.get('code');
      if (code) {
        verifiedRef.current = true;
        try {
          if (exchangeCodeForSession) {
            await exchangeCodeForSession(code);
          } else if (supabase?.auth?.exchangeCodeForSession) {
            const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
            if (exchangeErr) throw exchangeErr;
          }
          setStatus('ready');
          return;
        } catch (err) {
          setStatus('error');
          setErrorMessage(
            err?.message || 'Failed to verify recovery code. Please request a new password reset.'
          );
          return;
        }
      }

      // Handle hash tokens
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      if (accessToken && refreshToken) {
        verifiedRef.current = true;
        try {
          if (setSessionDirect) {
            await setSessionDirect({ access_token: accessToken, refresh_token: refreshToken });
          } else if (supabase?.auth?.setSession) {
            const { error: sessionErr } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (sessionErr) throw sessionErr;
          }
          setStatus('ready');
          return;
        } catch (err) {
          setStatus('error');
          setErrorMessage(
            err?.message || 'Failed to authenticate recovery session from link.'
          );
          return;
        }
      }

      // Existing session
      if (session?.user || user) {
        verifiedRef.current = true;
        setStatus('ready');
        return;
      }

      if (authLoading) {
        return;
      }

      // Fallback getSession()
      try {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          verifiedRef.current = true;
          setStatus('ready');
          return;
        }
      } catch {}

      verifiedRef.current = true;
      setStatus('error');
      setErrorMessage(
        'No active password recovery link detected. Please request a password reset from the sign-in page.'
      );
    };

    verifyRecovery();
  }, [authLoading, session, user, exchangeCodeForSession, setSessionDirect]);

  const validate = () => {
    const errs = {};
    if (!password) {
      errs.password = 'Password is required.';
    } else if (password.length < 6) {
      errs.password = 'Password must be at least 6 characters.';
    }

    if (!confirmPassword) {
      errs.confirmPassword = 'Confirming your password is required.';
    } else if (confirmPassword !== password) {
      errs.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    if (!validate()) {
      return;
    }

    if (!user && !session) {
      setFormError('Authentication session was not found. Please click your password reset link again.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (updatePassword) {
        await updatePassword(password);
      } else {
        const { error: updateErr } = await supabase.auth.updateUser({ password });
        if (updateErr) throw updateErr;
      }

      setSuccessMessage('Password reset successfully! Redirecting to sign in...');
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 700);
    } catch (err) {
      const msg = err?.message || 'Failed to reset password. Please try again.';
      setFormError(msg);
      setIsSubmitting(false);
    }
  };

  if (status === 'verifying') {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background py-12 px-4"
        data-testid="recovery-verifying"
        aria-live="polite"
      >
        <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-softGreen text-accent flex items-center justify-center mx-auto mb-4 animate-pulse">
            <KeyRound className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-primary mb-1">Verifying Recovery Link</h2>
          <p className="text-xs text-secondary leading-relaxed mb-6">
            Establishing secure session from your password reset link...
          </p>
          <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8"
        data-testid="recovery-error-view"
      >
        <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-primary mb-2">Password Reset Link Invalid</h2>
          <p className="text-xs text-secondary leading-relaxed mb-6" data-testid="recovery-error-message">
            {errorMessage ||
              'This password recovery link has expired or is invalid. Please request a new password reset.'}
          </p>
          <Link
            to="/login"
            className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors"
          >
            Go to Sign In
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </div>
      </div>
    );
  }

  const displayEmail = user?.email || session?.user?.email || 'Account User';

  return (
    <div
      className="min-h-screen bg-background flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8"
      data-testid="reset-password-page"
    >
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-softGreen text-accent mb-3">
          <KeyRound className="w-7 h-7" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-primary">KiranaAI</h1>
        <p className="mt-2 text-sm text-secondary">
          Password Recovery & Reset
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface py-8 px-6 shadow-sm border border-border rounded-2xl sm:px-10">
          <div className="mb-6">
            <span className="inline-block px-2.5 py-0.5 text-xs font-semibold rounded-full bg-softGreen text-accent mb-2">
              Password Reset
            </span>
            <h2 className="text-xl font-bold text-primary">Choose a New Password</h2>
            <p className="mt-1 text-xs text-secondary leading-relaxed">
              Enter your new password below to regain access to your KiranaAI account.
            </p>
          </div>

          {/* Account Email Display */}
          <div className="mb-5 p-3 rounded-xl bg-background border border-border flex items-center justify-between">
            <div className="flex items-center space-x-2 min-w-0">
              <Lock className="w-4 h-4 text-secondary flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] text-secondary uppercase font-semibold">Account Email</div>
                <div className="text-xs font-medium text-primary truncate" data-testid="recovery-email-display">
                  {displayEmail}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center text-[11px] font-medium text-accent bg-softGreen px-2 py-0.5 rounded-full flex-shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              Verified
            </span>
          </div>

          {formError && (
            <div
              className="mb-5 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center space-x-2"
              role="alert"
              data-testid="recovery-form-error"
            >
              <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
              <span>{formError}</span>
            </div>
          )}

          {successMessage && (
            <div
              className="mb-5 p-3.5 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-xs flex items-center space-x-2"
              role="status"
              data-testid="recovery-success-alert"
            >
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-accent" />
              <span className="font-medium">{successMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="password"
                  className="block text-xs font-semibold text-primary uppercase tracking-wider"
                >
                  New Password <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs text-secondary hover:text-accent font-medium flex items-center space-x-1 focus:outline-none"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5 mr-0.5" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 mr-0.5" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
              <input
                id="password"
                data-testid="recovery-new-password-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({ ...prev, password: null }));
                  }
                }}
                placeholder="At least 6 characters"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                  fieldErrors.password ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                }`}
              />
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-red-600 font-medium" role="alert">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="confirmPassword"
                  className="block text-xs font-semibold text-primary uppercase tracking-wider"
                >
                  Confirm Password <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="text-xs text-secondary hover:text-accent font-medium flex items-center space-x-1 focus:outline-none"
                >
                  {showConfirmPassword ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5 mr-0.5" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 mr-0.5" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
              <input
                id="confirmPassword"
                data-testid="recovery-confirm-password-input"
                name="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: null }));
                  }
                }}
                placeholder="Re-enter your password"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                  fieldErrors.confirmPassword ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                }`}
              />
              {fieldErrors.confirmPassword && (
                <p className="mt-1 text-xs text-red-600 font-medium" role="alert">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>

            <div className="pt-2">
              <button
                type="submit"
                data-testid="recovery-submit-btn"
                disabled={isSubmitting || Boolean(successMessage)}
                className="w-full bg-accent hover:bg-[#126b4a] text-white py-2.5 px-4 rounded-lg font-medium text-xs shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                    <span>Updating Password...</span>
                  </>
                ) : (
                  <span>Update Password</span>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
