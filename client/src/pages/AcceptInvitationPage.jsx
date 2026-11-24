import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Store,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  UserCheck,
  LogIn,
  LogOut,
  Mail,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useShop } from '../context/ShopContext.jsx';
import { apiClient } from '../lib/api.js';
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

  // Status: 'verifying' | 'ready' | 'needs_login' | 'email_mismatch' | 'accepting' | 'accepted' | 'error'
  const [status, setStatus] = useState('verifying');
  const [errorMessage, setErrorMessage] = useState(null);
  const [invitationData, setInvitationData] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  // Form states
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Capture raw token synchronously before URL scrubbing
  const tokenRef = useRef(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token')
      : null,
  );
  const verifiedRef = useRef(false);

  useEffect(() => {
    if (verifiedRef.current) return;

    const verifyInvitation = async () => {
      // 1. Inspect URL search query and hash fragments
      const searchParams = new window.URLSearchParams(window.location.search);
      const hashString = window.location.hash.startsWith('#')
        ? window.location.hash.substring(1)
        : window.location.hash;
      const hashParams = new window.URLSearchParams(hashString);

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
            'This staff invitation link has expired or has already been used. Please ask your store owner to send a new invitation.',
          );
        } else {
          setErrorMessage(
            urlErrorDescription ||
              'This invitation link is invalid or has expired. Please contact your store owner.',
          );
        }
        return;
      }

      // Check for password recovery type
      const flowType = searchParams.get('type') || hashParams.get('type');
      if (flowType === 'recovery') {
        verifiedRef.current = true;
        navigate('/reset-password' + window.location.search + window.location.hash, {
          replace: true,
        });
        return;
      }

      // 2. Handle PKCE code in query params (if present)
      const code = searchParams.get('code');
      if (code) {
        try {
          if (exchangeCodeForSession) {
            await exchangeCodeForSession(code);
          } else if (supabase?.auth?.exchangeCodeForSession) {
            const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
            if (exchangeErr) throw exchangeErr;
          }
        } catch (err) {
          verifiedRef.current = true;
          setStatus('error');
          setErrorMessage(
            err?.message?.includes('expired')
              ? 'This invitation link has expired or has already been used. Please ask your store owner to re-send the invitation.'
              : err?.message || 'Failed to verify invitation code. Please request a new invitation.',
          );
          return;
        }
      }

      // 3. Handle explicit tokens in hash fragment
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      if (accessToken && refreshToken) {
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
        } catch (err) {
          verifiedRef.current = true;
          setStatus('error');
          setErrorMessage(
            err?.message || 'Failed to authenticate invitation session from link.',
          );
          return;
        }
      }

      // 4. If auth is still initializing, let it finish
      if (authLoading) {
        return;
      }

      // 5. SEC-07A: Verify custom invitation token if present
      const rawToken = tokenRef.current;
      if (rawToken && /^[a-f0-9]{64}$/.test(rawToken.trim())) {
        try {
          const res = await apiClient.post('/invitations/verify', { token: rawToken.trim() });
          const result = res.data?.data;
          if (result?.valid) {
            setInvitationData(result);
          } else if (result?.code === 'invitation_expired') {
            verifiedRef.current = true;
            setStatus('error');
            setErrorMessage('This staff invitation link has expired or has already been used. Please ask your store owner to send a new invitation.');
            return;
          } else if (result?.code === 'invitation_revoked') {
            verifiedRef.current = true;
            setStatus('error');
            setErrorMessage('This invitation has been revoked by the store owner.');
            return;
          }
        } catch {
          // Fall through to standard auth handling
        }
      }

      // 6. Scrub URL now that tokens have been captured and auth initialized
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      verifiedRef.current = true;

      // 7. Check session state
      if (session?.user || user) {
        setStatus('ready');
        return;
      }

      try {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          setStatus('ready');
          return;
        }
      } catch {
        // Ignore
      }

      // If we have an invitation token without a session, show login prompt
      if (rawToken && /^[a-f0-9]{64}$/.test(rawToken.trim())) {
        setStatus('needs_login');
        return;
      }

      // No code, no token, and no active session found
      setStatus('error');
      setErrorMessage(
        'No active invitation link detected. If you received an invitation email, please click the link provided in the email to activate your account.',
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

    // If password fields are present and being set, validate
    const hasPasswordInput = password.length > 0 || confirmPassword.length > 0 || !tokenRef.current;
    if (hasPasswordInput && !validate()) {
      return;
    }

    if (!user && !session) {
      setFormError('Authentication session was not found. Please click your invitation link again.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Update password if provided
      if (password) {
        if (updatePassword) {
          await updatePassword(password);
        } else {
          const { error: updateErr } = await supabase.auth.updateUser({ password });
          if (updateErr) throw updateErr;
        }
      }

      // 2. Accept SEC-07A invitation if token is present
      if (tokenRef.current) {
        await apiClient.post('/invitations/accept', { token: tokenRef.current.trim() });
      }

      setSuccessMessage('Password created successfully! Opening your store dashboard...');

      // Refresh shop context to resolve staff memberships
      if (fetchMemberships) {
        try {
          await fetchMemberships();
        } catch {
          // Ignore
        }
      }

      setTimeout(() => {
        navigate('/');
      }, 100);
    } catch (err) {
      const errCode = err.response?.data?.error?.code;
      const errMsg = err.response?.data?.error?.message;

      if (errCode === 'email_mismatch') {
        setStatus('email_mismatch');
        setErrorMessage(
          errMsg ||
            `This invitation was issued to ${invitationData?.invitedEmailMasked || 'a different email'}. You are signed in as ${user?.email}.`,
        );
      } else {
        setFormError(
          errMsg ||
            err?.message ||
            'Failed to activate staff account. Please try again or contact your store owner.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (supabase?.auth?.signOut) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ignore
    }
    setStatus('needs_login');
  };

  const effectiveEmail = user?.email || session?.user?.email || invitationData?.invitedEmailMasked || 'Staff Member';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center items-center gap-2">
          <Store className="w-10 h-10 text-emerald-600" />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            KiranaAI
          </h1>
        </div>
        <h2 className="mt-3 text-center text-lg font-semibold text-slate-700">
          Staff Invitation Consent
        </h2>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white py-8 px-6 shadow-sm border border-slate-200 rounded-xl sm:px-10">
          {/* VERIFYING STATE */}
          {status === 'verifying' && (
            <div className="text-center py-8">
              <div
                role="status"
                className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-emerald-500 border-t-transparent mb-4"
              />
              <p className="text-slate-600 font-medium">
                Verifying staff invitation link...
              </p>
              <p className="text-slate-400 text-xs mt-1">
                Securing your authentication session
              </p>
            </div>
          )}

          {/* ERROR STATE */}
          {status === 'error' && (
            <div className="text-center py-4" data-testid="invitation-error-view">
              <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4 text-red-600">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900 mb-2">
                Invitation Link Expired or Invalid
              </h3>
              <p className="text-slate-600 text-sm mb-6 leading-relaxed" data-testid="invitation-error-message">
                {errorMessage}
              </p>
              <div className="flex flex-col gap-2">
                <Link
                  to="/login"
                  className="w-full inline-flex justify-center items-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none"
                >
                  Go to Sign In
                </Link>
                <Link
                  to="/"
                  className="w-full inline-flex justify-center items-center py-2.5 px-4 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
                >
                  Return to Home
                </Link>
              </div>
            </div>
          )}

          {/* EMAIL MISMATCH STATE */}
          {status === 'email_mismatch' && (
            <div className="text-center py-4">
              <div className="w-12 h-12 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-4 text-amber-600">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900 mb-2">
                Account Mismatch
              </h3>
              <p className="text-slate-600 text-sm mb-4 leading-relaxed">
                {errorMessage}
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 focus:outline-none"
              >
                <LogOut className="w-4 h-4" />
                Sign Out & Switch Account
              </button>
            </div>
          )}

          {/* NEEDS LOGIN STATE */}
          {status === 'needs_login' && (
            <div className="py-2">
              <div className="w-12 h-12 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-4 text-emerald-600">
                <Mail className="w-6 h-6" />
              </div>
              <h3 className="text-center text-lg font-semibold text-slate-900 mb-1">
                You're Invited!
              </h3>
              <p className="text-center text-sm text-slate-600 mb-4">
                You have been invited to join{' '}
                <strong className="text-slate-900">
                  {invitationData?.shopName || 'Store'}
                </strong>{' '}
                as a staff member.
              </p>
              {invitationData?.invitedEmailMasked && (
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 mb-6 text-xs text-slate-600 text-center">
                  Invitation sent to:{' '}
                  <span className="font-semibold text-slate-800">
                    {invitationData.invitedEmailMasked}
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-3">
                <Link
                  to="/login"
                  className="w-full inline-flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In to Accept
                </Link>
                <Link
                  to="/register"
                  className="w-full inline-flex justify-center items-center py-2.5 px-4 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
                >
                  Create Account
                </Link>
              </div>
            </div>
          )}

          {/* READY / FORM STATE */}
          {(status === 'ready' || status === 'accepting' || status === 'accepted') && (
            <div>
              <div className="text-center mb-6">
                <div className="w-12 h-12 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-3 text-emerald-600">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-slate-900">
                  Create Your Password
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Invitation for{' '}
                  <span
                    className="font-semibold text-slate-700"
                    data-testid="staff-email-display"
                  >
                    {effectiveEmail}
                  </span>
                </p>
              </div>

              {formError && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center space-x-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {successMessage && (
                <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  <span>{successMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      data-testid="new-password-input"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      disabled={isSubmitting || status === 'accepted'}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 pr-10 ${
                        fieldErrors.password ? 'border-red-500' : 'border-slate-300'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="text-xs text-red-600 mt-1">{fieldErrors.password}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      data-testid="confirm-password-input"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat your password"
                      disabled={isSubmitting || status === 'accepted'}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 pr-10 ${
                        fieldErrors.confirmPassword ? 'border-red-500' : 'border-slate-300'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {fieldErrors.confirmPassword && (
                    <p className="text-xs text-red-600 mt-1">{fieldErrors.confirmPassword}</p>
                  )}
                </div>

                <button
                  type="submit"
                  data-testid="submit-password-btn"
                  disabled={isSubmitting || status === 'accepted'}
                  className="w-full mt-2 inline-flex justify-center items-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-500 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <div className="inline-block animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                  ) : (
                    <>
                      <span>Activate Staff Account</span>
                      <ArrowRight className="w-4 h-4 ml-1.5" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
