import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Package,
  Tag,
  ShoppingBag,
  Building2,
  Users,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Store,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useShop } from '../context/ShopContext.jsx';

export default function HomePage() {
  const { user, signOut } = useAuth();
  const { currentShop, shops, memberships, hasPermission } = useShop();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(null);

  const currentMembership = memberships.find((m) => m.shop_id === currentShop?.id);
  const userRole = currentMembership?.role || 'owner';
  const isOwner = userRole === 'owner' || (user?.id && currentShop?.owner_id === user.id);

  // Permission derivation
  const canViewInventory = isOwner || (hasPermission ? hasPermission('inventory', 'view') : false);
  const canReceiveStock = isOwner || (hasPermission ? hasPermission('inventory', 'receive') : false);
  const canAdjustStock = isOwner || (hasPermission ? hasPermission('inventory', 'adjust') : false);
  const canAccessInventory = canViewInventory || canReceiveStock || canAdjustStock;

  const canManageProducts = isOwner || (hasPermission ? hasPermission('products', 'manage') : false);
  const canAccessProducts = true; // All shop members can browse product catalog

  const canManageSuppliers = isOwner || (hasPermission ? hasPermission('suppliers', 'manage') : false);
  const canAccessSuppliers = true; // All shop members can view supplier directory

  const canCreatePurchases = isOwner || (hasPermission ? hasPermission('purchases', 'create') : false);
  const canViewPurchases = isOwner || (hasPermission ? hasPermission('purchases', 'view') : false);
  const canAccessPurchases = canCreatePurchases || canViewPurchases;

  const canCreateSales = isOwner || (hasPermission ? hasPermission('sales', 'create') : false);
  const canViewSales = isOwner || (hasPermission ? hasPermission('sales', 'view') : false);
  const canAccessSales = canCreateSales || canViewSales;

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

  const operationalModules = [
    {
      id: 'sales',
      title: 'Sales & Billing',
      description: 'Point of sale checkout, invoice generation, customer billing, and receipts.',
      link: '/sales',
      icon: ShoppingCart,
      isAllowed: canAccessSales,
      actionLabel: canCreateSales ? 'New Sale / Billing' : 'View Sales History',
      badgeText: canCreateSales ? 'Billing Terminal' : canViewSales ? 'View Only' : 'Restricted',
    },
    {
      id: 'inventory',
      title: 'Inventory Operations',
      description: 'Stock tracking, FEFO batch expiry monitoring, and stock intake receipts.',
      link: '/inventory',
      icon: Package,
      isAllowed: canAccessInventory,
      actionLabel: canReceiveStock ? 'Receive & View Stock' : 'View Stock Levels',
      badgeText: canReceiveStock ? 'Intake & Stock' : canViewInventory ? 'View Only' : 'Restricted',
    },
    {
      id: 'products',
      title: canManageProducts ? 'Product Management' : 'Product Catalog',
      description: 'Store merchandise catalog, barcode registry, units, and customer pricing.',
      link: '/products',
      icon: Tag,
      isAllowed: canAccessProducts,
      actionLabel: canManageProducts ? 'Manage Products' : 'Browse Catalog',
      badgeText: canManageProducts ? 'Full Catalog Access' : 'View Catalog',
    },
    {
      id: 'purchases',
      title: 'Purchase Orders',
      description: 'Vendor purchase orders, line item order drafting, and incoming shipments.',
      link: '/purchases',
      icon: ShoppingBag,
      isAllowed: canAccessPurchases,
      actionLabel: canCreatePurchases ? 'Draft Purchase Order' : 'View Purchase Orders',
      badgeText: canCreatePurchases ? 'Order Creation' : canViewPurchases ? 'View Only' : 'Restricted',
    },
    {
      id: 'suppliers',
      title: canManageSuppliers ? 'Supplier Management' : 'Suppliers Directory',
      description: 'Vendor contact information, supplier directory, and product linkages.',
      link: '/suppliers',
      icon: Building2,
      isAllowed: canAccessSuppliers,
      actionLabel: canManageSuppliers ? 'Manage Suppliers' : 'View Suppliers',
      badgeText: canManageSuppliers ? 'Full Management' : 'Directory View',
    },
    ...(isOwner
      ? [
          {
            id: 'staff',
            title: 'Staff Management',
            description: 'Team invitations, role assignments, and granular module permissions.',
            link: '/staff',
            icon: Users,
            isAllowed: true,
            actionLabel: 'Manage Team Members',
            badgeText: 'Owner Only',
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-background">
      {/* Top Navigation */}
      <header className="bg-surface border-b border-border sticky top-0 z-10 shadow-xs">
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

          <div className="flex items-center space-x-3">
            {canAccessInventory && (
              <Link
                to="/inventory"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Inventory
              </Link>
            )}
            {canAccessProducts && (
              <Link
                to="/products"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Products
              </Link>
            )}
            {canAccessSuppliers && (
              <Link
                to="/suppliers"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Suppliers
              </Link>
            )}
            {canAccessPurchases && (
              <Link
                to="/purchases"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Purchases
              </Link>
            )}
            {canAccessSales && (
              <Link
                to="/sales"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Sales
              </Link>
            )}
            {isOwner && (
              <Link
                to="/staff"
                data-testid="nav-staff-link"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                Staff
              </Link>
            )}
            {isOwner && (
              <Link
                to="/onboarding"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
              >
                + New Shop
              </Link>
            )}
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
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {signOutError && (
          <div
            className="p-4 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-sm"
            role="alert"
          >
            {signOutError}
          </div>
        )}

        {/* Active Store Overview Banner */}
        <div className="bg-surface rounded-2xl border border-border p-6 sm:p-8 shadow-xs">
          <div className="flex items-start justify-between flex-wrap gap-4 pb-6 border-b border-border">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-accent uppercase tracking-wider">
                  Active Store
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-softGreen text-accent capitalize">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Role: {userRole}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-primary mt-1" data-testid="shop-name">
                {currentShop?.name || 'Kirana Shop'}
              </h1>
              <p className="text-sm text-secondary mt-1">
                {isOwner
                  ? 'Shop Owner — Full administrative access to store operations, inventory, and team management.'
                  : `Staff Operator Terminal — Assigned to ${currentShop?.name || 'this shop'}.`}
              </p>
            </div>

            {/* Quick action buttons for primary operations */}
            <div className="flex items-center gap-2 flex-wrap">
              {canCreateSales && (
                <Link
                  to="/sales"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-accent text-white text-xs font-semibold rounded-xl hover:bg-accent/95 shadow-xs transition-colors"
                >
                  <ShoppingCart className="w-4 h-4" />
                  Open POS Terminal
                </Link>
              )}
              {canReceiveStock && (
                <Link
                  to="/inventory"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-border text-primary text-xs font-semibold rounded-xl hover:bg-background transition-colors shadow-xs"
                >
                  <Package className="w-4 h-4 text-accent" />
                  Receive Stock
                </Link>
              )}
            </div>
          </div>

          {/* Operational Details Grid - Hides internal UUIDs for staff */}
          {isOwner ? (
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
          ) : (
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-background border border-border/80">
                <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                  Assigned Store
                </div>
                <div className="text-sm font-semibold text-primary">
                  {currentShop?.name || 'Active Store'}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-background border border-border/80">
                <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                  Terminal Operator
                </div>
                <div className="text-sm font-semibold text-primary truncate" data-testid="user-email">
                  {user?.email || 'N/A'}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-background border border-border/80">
                <div className="text-xs font-medium text-secondary uppercase tracking-wider mb-1">
                  Terminal Status
                </div>
                <div className="text-sm font-semibold text-accent flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
                  Verified Session
                </div>
              </div>
            </div>
          )}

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

        {/* Operational Modules Hub */}
        <div>
          <div className="mb-4">
            <h2 className="text-lg font-bold text-primary tracking-tight">Store Modules</h2>
            <p className="text-xs text-secondary mt-0.5">
              Select an operational section to manage daily store tasks and workflows.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {operationalModules.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.id}
                  className={`bg-surface rounded-2xl border p-5 shadow-xs flex flex-col justify-between transition-all ${
                    mod.isAllowed
                      ? 'border-border hover:border-accent/40 hover:shadow-sm'
                      : 'border-border/60 opacity-60 bg-gray-50/50'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="w-10 h-10 rounded-xl bg-softGreen text-accent flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          mod.isAllowed
                            ? 'bg-softGreen text-accent'
                            : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        {mod.badgeText}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-primary">{mod.title}</h3>
                    <p className="text-xs text-secondary mt-1 line-clamp-2 leading-relaxed">
                      {mod.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-border/80">
                    {mod.isAllowed ? (
                      <Link
                        to={mod.link}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent/90 transition-colors"
                      >
                        <span>{mod.actionLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Permission Required</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* User Session Profile Card (for owner or secondary reference) */}
        {isOwner && (
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-xs">
            <h2 className="text-base font-semibold text-primary mb-3">Owner Account Details</h2>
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
        )}
      </main>
    </div>
  );
}
