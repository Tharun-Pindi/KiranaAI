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
import { useShop } from '../context/ShopContext.jsx';
import { supabase } from '../lib/supabase.js';

export default function AcceptInvitationPage() {
  const {
    user,
    session,
    loading: authLoading,
    updatePassword,
    exchangeCodeForSession,
    setSessionDirect,
  } = useAuth();
  const { fetchMemberships } = useShop();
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

  // Track if verification ran to prevent repeated execution in StrictMode
  const verifiedRef = useRef(false);

  useEffect(() => {
    if (verifiedRef.current) return;

    const verifyInvitation = async () => {
      // 1. Inspect URL search query and hash fragments
      const searchParams = new URLSearchParams(window.location.search);
      const hashString = window.location.hash.startsWith('#')
        ? window.location.hash.substring(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashString);

      // Check for error parameters in search or hash
      const urlError = searchParams.get('error') || hashParams.get('error');
      const urlErrorCode = searchParams.get('error_code') || hashParams.get('error_code');
      const urlErrorDescription =
        searchParams.get('error_description') || hashParams.get('error_description');

      if (urlError || urlErrorCode) {
        verifiedRef.current = true;
        setStatus('error');
        if (
          urlErrorCode === 'otp_expired' ||
          urlErrorDescription?.toLowerCase().includes('expired')
        ) {
          setErrorMessage(
            'This staff invitation link has expired or has already been used. Please ask your store owner to send a new invitation.'
          );
        } else {
          setErrorMessage(
            urlErrorDescription ||
              'This invitation link is invalid or has expired. Please contact your store owner.'
          );
        }
        return;
      }

      // Check for password recovery type (should not be handled as invitation)
      const flowType = searchParams.get('type') || hashParams.get('type');
      if (flowType === 'recovery') {
        verifiedRef.current = true;
        navigate('/reset-password' + window.location.hash, { replace: true });
        return;
      }

      // 2. Handle PKCE authorization code in query parameters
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
            err?.message?.includes('expired')
              ? 'This invitation link has expired or has already been used. Please ask your store owner to re-send the invitation.'
              : err?.message || 'Failed to verify invitation code. Please request a new invitation.'
          );
          return;
        }
      }

      // 3. Handle explicit tokens in hash fragment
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
            err?.message || 'Failed to authenticate invitation session from link.'
          );
          return;
        }
      }

      // 4. Handle session already established (e.g. by Supabase detectSessionInUrl)
      if (session?.user || user) {
        verifiedRef.current = true;
        setStatus('ready');
        return;
      }

      // 5. If auth is still initializing, let it finish before determining if missing
      if (authLoading) {
        return;
      }

      // 6. Check once more directly from supabase client getSession()
      try {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          verifiedRef.current = true;
          setStatus('ready');
          return;
        }
      } catch {
        // Ignore session read error
      }

      // No code, no token, and no active session found
      verifiedRef.current = true;
      setStatus('error');
      setErrorMessage(
        'No active invitation link detected. If you received an invitation email, please click the link provided in the email to activate your account.'
      );
    };

    verifyInvitation();
  }, [
    authLoading,
    session,
    user,
    exchangeCodeForSession,
    setSessionDirect,
    navigate,
  ]);

  // Validation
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

    // Assert active session exists
    if (!user && !session) {
      setFormError('Authentication session was not found. Please click your invitation link again.');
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

      setSuccessMessage('Password created successfully! Opening your store dashboard...');

      // Refresh shop context to resolve staff memberships
      if (fetchMemberships) {
        try {
          await fetchMemberships();
        } catch {
          // Proceed even if background fetch finishes after redirect
        }
      }

      setTimeout(() => {
        navigate('/', { replace: true });
      }, 700);
    } catch (err) {
      const msg =
        err?.message || 'Failed to set account password. Please try again or request a new invite.';
      setFormError(msg);
      setIsSubmitting(false);
    }
  };

  // 1. Verifying / Loading State
  if (status === 'verifying') {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background py-12 px-4"
        data-testid="invitation-verifying"
        aria-live="polite"
      >
        <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-softGreen text-accent flex items-center justify-center mx-auto mb-4 animate-pulse">
            <KeyRound className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-primary mb-1">Verifying Staff Invitation</h2>
          <p className="text-xs text-secondary leading-relaxed mb-6">
            Establishing secure session from your invitation link...
          </p>
          <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  // 2. Error / Expired Link State
  if (status === 'error') {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8"
        data-testid="invitation-error-view"
      >
        <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-primary mb-2">Invitation Link Expired or Invalid</h2>
          <p className="text-xs text-secondary leading-relaxed mb-6" data-testid="invitation-error-message">
            {errorMessage ||
              'This invitation link is invalid or has expired. Please contact your store owner to request a new invitation.'}
          </p>
          <div className="space-y-3">
            <Link
              to="/login"
              className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors"
            >
              Go to Sign In
              <ArrowRight className="w-4 h-4 ml-1.5" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 3. Ready State: Dedicated Password Setup Form
  const displayEmail = user?.email || session?.user?.email || 'Invited Staff Member';

  return (
    <div
      className="min-h-screen bg-background flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8"
      data-testid="accept-invitation-page"
    >
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-softGreen text-accent mb-3">
          <KeyRound className="w-7 h-7" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-primary">KiranaAI</h1>
        <p className="mt-2 text-sm text-secondary">
          Staff Account Activation & Password Setup
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface py-8 px-6 shadow-sm border border-border rounded-2xl sm:px-10">
          <div className="mb-6">
            <span className="inline-block px-2.5 py-0.5 text-xs font-semibold rounded-full bg-softGreen text-accent mb-2">
              Staff Invitation Verified
            </span>
            <h2 className="text-xl font-bold text-primary">Create Your Password</h2>
            <p className="mt-1 text-xs text-secondary leading-relaxed">
              Set a secure password for your staff account to access your assigned store and manage daily operations.
            </p>
          </div>

          {/* Account Email Display */}
          <div className="mb-5 p-3 rounded-xl bg-background border border-border flex items-center justify-between">
            <div className="flex items-center space-x-2 min-w-0">
              <Lock className="w-4 h-4 text-secondary flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] text-secondary uppercase font-semibold">Account Email</div>
                <div className="text-xs font-medium text-primary truncate" data-testid="staff-email-display">
                  {displayEmail}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center text-[11px] font-medium text-accent bg-softGreen px-2 py-0.5 rounded-full flex-shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              Verified
            </span>
          </div>

          {/* Error Banner */}
          {formError && (
            <div
              className="mb-5 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center space-x-2"
              role="alert"
              data-testid="form-error-alert"
            >
              <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
              <span>{formError}</span>
            </div>
          )}

          {/* Success Banner */}
          {successMessage && (
            <div
              className="mb-5 p-3.5 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-xs flex items-center space-x-2"
              role="status"
              data-testid="success-status-alert"
            >
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-accent" />
              <span className="font-medium">{successMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* New Password */}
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
                data-testid="new-password-input"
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

            {/* Confirm Password */}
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
                data-testid="confirm-password-input"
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

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                data-testid="submit-password-btn"
                disabled={isSubmitting || Boolean(successMessage)}
                className="w-full bg-accent hover:bg-[#126b4a] text-white py-2.5 px-4 rounded-lg font-medium text-xs shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                    <span>Saving Password...</span>
                  </>
                ) : (
                  <span>Set Password & Open Dashboard</span>
                )}
              </button>
            </div>
          </form>

          <div className="mt-6 pt-5 border-t border-border text-center">
            <p className="text-xs text-secondary leading-relaxed">
              Once your password is set, you will be directed to your assigned store dashboard and can log in normally anytime with this password.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
