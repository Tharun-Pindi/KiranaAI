import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useShop } from '../context/ShopContext.jsx';

export default function HomePage() {
  const { user, signOut } = useAuth();
  const { currentShop, shops, memberships } = useShop();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(null);

  const currentMembership = memberships.find((m) => m.shop_id === currentShop?.id);
  const userRole = currentMembership?.role || 'owner';

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (err) {
      setSignOutError(err?.message || 'Failed to sign out. Please try again.');
      setIsSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Top Navigation */}
      <header className="bg-surface border-b border-border sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-lg bg-softGreen text-accent flex items-center justify-center font-bold text-lg">
              K
            </div>
            <div>
              <span className="text-lg font-bold text-primary tracking-tight">KiranaAI</span>
              <span className="hidden sm:inline-block ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-softGreen text-accent">
                {currentShop?.name || 'Store Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <Link
              to="/inventory"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Inventory
            </Link>
            <Link
              to="/products"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Products
            </Link>
            <Link
              to="/suppliers"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Suppliers
            </Link>
            <Link
              to="/purchases"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Purchases
            </Link>
            <Link
              to="/sales"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Sales
            </Link>
            <Link
              to="/onboarding"
              className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              + New Shop
            </Link>
            <span className="hidden md:inline-block text-xs font-medium text-secondary truncate max-w-xs">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="inline-flex items-center px-3.5 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 transition-colors disabled:opacity-50"
            >
              {isSigningOut ? 'Signing out...' : 'Sign Out'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {signOutError && (
          <div
            className="mb-6 p-4 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-sm"
            role="alert"
          >
            {signOutError}
          </div>
        )}

        {/* Shop Card */}
        <div className="bg-surface rounded-2xl border border-border p-6 sm:p-8 shadow-sm mb-6">
          <div className="flex items-start justify-between flex-wrap gap-4 pb-6 border-b border-border">
            <div>
              <span className="text-xs font-semibold text-accent uppercase tracking-wider">
                Active Store
              </span>
              <h1 className="text-2xl font-bold text-primary mt-0.5" data-testid="shop-name">
                {currentShop?.name || 'Kirana Shop'}
              </h1>
              <p className="text-sm text-secondary mt-1">
                Shop membership verified. Store operations foundation initialized.
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-softGreen text-accent capitalize">
                Role: {userRole}
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-background border border-border/80">
              <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                Store ID
              </div>
              <div
                className="text-xs font-mono font-medium text-primary break-all"
                data-testid="shop-id"
              >
                {currentShop?.id || 'N/A'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-background border border-border/80">
              <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                Owner ID
              </div>
              <div
                className="text-xs font-mono font-medium text-primary break-all"
                data-testid="shop-owner-id"
              >
                {currentShop?.owner_id || user?.id || 'N/A'}
              </div>
            </div>
          </div>

          {shops.length > 1 && (
            <div className="mt-4 pt-4 border-t border-border">
              <div className="text-xs font-medium text-secondary mb-2">
                All Store Memberships ({shops.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {shops.map((s) => (
                  <span
                    key={s.id}
                    className={`px-3 py-1 text-xs rounded-lg border font-medium ${
                      s.id === currentShop?.id
                        ? 'bg-softGreen text-accent border-accent/30'
                        : 'bg-white text-secondary border-border'
                    }`}
                  >
                    {s.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* User Session Card */}
        <div className="bg-surface rounded-2xl border border-border p-6 shadow-sm mb-6">
          <h2 className="text-base font-semibold text-primary mb-4">Authenticated User Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                Account Email
              </div>
              <div className="text-sm font-semibold text-primary truncate" data-testid="user-email">
                {user?.email || 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                User UUID
              </div>
              <div
                className="text-xs font-mono font-medium text-primary break-all"
                data-testid="user-id"
              >
                {user?.id || 'N/A'}
              </div>
            </div>
          </div>
        </div>

        {/* Phase Info */}
        <div className="bg-surface rounded-2xl border border-border p-6 shadow-sm">
          <h2 className="text-base font-semibold text-primary mb-2">Phase 2 Completed</h2>
          <p className="text-sm text-secondary leading-relaxed">
            Shop onboarding and membership architecture is active. Subsequent phases will introduce
            product inventory tracking, supplier management, and sales transactions.
          </p>
        </div>
      </main>
    </div>
  );
}
