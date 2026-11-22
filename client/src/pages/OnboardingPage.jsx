import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useShop } from '../context/ShopContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function OnboardingPage() {
  const { createShop, hasShop, loadingShops, currentMembership, memberships } = useShop();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const isStaff =
    currentMembership?.role === 'staff' ||
    (memberships && memberships.some((m) => m.role === 'staff'));

  React.useEffect(() => {
    if (!loadingShops && hasShop && isStaff) {
      navigate('/', { replace: true });
    }
  }, [loadingShops, hasShop, isStaff, navigate]);

  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [fieldError, setFieldError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState(null);

  const validate = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setFieldError('Shop name is required.');
      return false;
    }
    if (trimmed.length > 120) {
      setFieldError('Shop name cannot exceed 120 characters.');
      return false;
    }
    setFieldError(null);
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    try {
      await createShop(name.trim());
      setSuccessMessage('Shop created successfully! Redirecting to your dashboard...');
      setTimeout(() => {
        navigate('/', { replace: true });
      }, 700);
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to create shop. Please try again.';
      setError(msg);
      setIsSubmitting(false);
    }
  };

  if (loadingShops) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background"
        data-testid="onboarding-loading"
        aria-live="polite"
      >
        <div className="flex flex-col items-center space-y-3">
          <div className="w-8 h-8 border-4 border-border border-t-accent rounded-full animate-spin" />
          <p className="text-secondary text-sm font-medium">Loading store details...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      {/* Top Bar for authenticated user info */}
      <div className="sm:mx-auto sm:w-full sm:max-w-lg mb-6 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 rounded-lg bg-softGreen text-accent flex items-center justify-center font-bold text-sm">
            K
          </div>
          <span className="text-base font-bold text-primary">KiranaAI</span>
        </div>
        <div className="flex items-center space-x-3 text-xs text-secondary">
          <span className="hidden sm:inline-block truncate max-w-xs">{user?.email}</span>
          <button
            type="button"
            onClick={() => signOut()}
            className="text-secondary hover:text-primary underline-offset-2 hover:underline focus:outline-none"
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="bg-surface py-8 px-6 shadow-sm border border-border rounded-2xl sm:px-10">
          <div className="mb-6">
            <span className="inline-block px-2.5 py-1 text-xs font-semibold rounded-full bg-softGreen text-accent mb-2">
              Phase 2: Store Setup
            </span>
            <h1 className="text-2xl font-bold text-primary">Set Up Your Kirana Shop</h1>
            <p className="mt-1.5 text-sm text-secondary">
              Enter the name of your grocery or retail business to initialize your store management
              dashboard.
            </p>
          </div>

          {hasShop && (
            <div className="mb-6 p-3.5 rounded-xl bg-softBlue border border-[#D5E3F2] text-[#1E3A8A] text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span>You already have an active store membership.</span>
              <Link
                to="/"
                className="font-semibold text-accent hover:underline flex-shrink-0"
              >
                Go to Dashboard &rarr;
              </Link>
            </div>
          )}

          {error && (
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
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div
              className="mb-6 p-3.5 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-sm flex items-center space-x-2"
              role="status"
            >
              <svg
                className="w-5 h-5 flex-shrink-0 text-accent"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="font-medium">{successMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div>
              <label htmlFor="shopName" className="block text-sm font-medium text-primary mb-1.5">
                Shop Name <span className="text-red-500">*</span>
              </label>
              <input
                id="shopName"
                name="name"
                type="text"
                autoComplete="organization"
                required
                aria-required="true"
                aria-invalid={Boolean(fieldError)}
                aria-describedby={fieldError ? 'shop-name-error' : undefined}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldError) setFieldError(null);
                }}
                placeholder="e.g. Sri Krishna General Stores"
                maxLength={120}
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent transition-colors ${
                  fieldError ? 'border-red-400 bg-red-50/20' : 'border-border bg-white'
                }`}
              />
              <div className="flex items-center justify-between mt-1">
                {fieldError ? (
                  <p
                    id="shop-name-error"
                    className="text-xs text-red-600 font-medium"
                    role="alert"
                  >
                    {fieldError}
                  </p>
                ) : (
                  <p className="text-xs text-secondary">
                    Between 1 and 120 characters as required by store policies.
                  </p>
                )}
                <span className="text-xs text-secondary ml-auto">{name.trim().length}/120</span>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting || Boolean(successMessage)}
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
                    <span>Creating Shop...</span>
                  </>
                ) : (
                  'Create Shop & Open Dashboard'
                )}
              </button>
            </div>
          </form>

          <div className="mt-8 pt-6 border-t border-border">
            <h3 className="text-xs font-semibold text-primary uppercase tracking-wider mb-2">
              Security & Ownership Notice
            </h3>
            <p className="text-xs text-secondary leading-relaxed">
              Upon shop creation, you are automatically assigned as the verified shop owner via
              atomic database function execution. Shop ownership is immutable and staff permissions
              are owner-controlled.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
