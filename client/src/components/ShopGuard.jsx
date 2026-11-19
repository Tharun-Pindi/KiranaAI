import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useShop } from '../context/ShopContext.jsx';

export default function ShopGuard({ children }) {
  const { hasShop, loadingShops } = useShop();

  if (loadingShops) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background"
        data-testid="shop-guard-loading"
        aria-live="polite"
      >
        <div className="flex flex-col items-center space-y-3">
          <div className="w-8 h-8 border-4 border-border border-t-accent rounded-full animate-spin" />
          <p className="text-secondary text-sm font-medium">Loading store details...</p>
        </div>
      </div>
    );
  }

  if (!hasShop) {
    return <Navigate to="/onboarding" replace />;
  }

  return children ? children : <Outlet />;
}
