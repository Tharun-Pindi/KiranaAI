import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import HomePage from './HomePage.jsx';
import { ShopContext } from '../context/ShopContext.jsx';
import { AuthContext } from '../context/AuthContext.jsx';

describe('HomePage Staff and Owner Experience', () => {
  const shopId = 'shop-1111-2222-3333-4444';
  const ownerId = 'user-owner-001';
  const staffId = 'user-staff-002';

  const mockShop = {
    id: shopId,
    name: 'Super Kirana Mart',
    owner_id: ownerId,
  };

  const renderWithProviders = ({
    user = { id: ownerId, email: 'owner@kirana.ai' },
    role = 'owner',
    permissions = {},
    hasPermissionFn,
  } = {}) => {
    const isOwner = role === 'owner';
    const mockAuthContext = {
      user,
      signOut: vi.fn(),
      session: {},
      loading: false,
    };

    const mockShopContext = {
      currentShop: mockShop,
      shops: [mockShop],
      memberships: [
        {
          id: 'mem-1',
          shop_id: shopId,
          user_id: user.id,
          role,
          permissions,
        },
      ],
      hasPermission:
        hasPermissionFn ||
        vi.fn((module, perm) => {
          if (isOwner) return true;
          return permissions?.[module]?.[perm] === true;
        }),
      loadingShops: false,
    };

    return render(
      <AuthContext.Provider value={mockAuthContext}>
        <ShopContext.Provider value={mockShopContext}>
          <BrowserRouter>
            <HomePage />
          </BrowserRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>,
    );
  };

  it('renders owner dashboard with administrative controls and internal UUIDs', () => {
    renderWithProviders({
      role: 'owner',
      user: { id: ownerId, email: 'owner@kirana.ai' },
    });

    // Store name and owner role
    expect(screen.getByTestId('shop-name')).toHaveTextContent('Super Kirana Mart');
    expect(screen.getByText(/Role: owner/i)).toBeInTheDocument();

    // Owner administrative links
    expect(screen.getByTestId('nav-staff-link')).toBeInTheDocument();
    expect(screen.getByText('+ New Shop')).toBeInTheDocument();

    // Owner UUID diagnostics
    expect(screen.getByTestId('shop-id')).toHaveTextContent(shopId);
    expect(screen.getByTestId('shop-owner-id')).toHaveTextContent(ownerId);
    expect(screen.getByTestId('user-id')).toHaveTextContent(ownerId);

    // Operational cards include Staff Management
    expect(screen.getByText('Staff Management')).toBeInTheDocument();
  });

  it('opens permission-filtered mobile navigation and closes after selecting a route', () => {
    renderWithProviders({
      role: 'staff',
      user: { id: staffId, email: 'staff@kirana.ai' },
      permissions: {
        inventory: { view: true },
        sales: { view: true },
      },
    });

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Inventory' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sales' })).toBeInTheDocument();
    expect(screen.queryByTestId('nav-staff-link')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Sales' }));

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders staff operational terminal hiding owner controls and internal UUIDs', () => {
    renderWithProviders({
      role: 'staff',
      user: { id: staffId, email: 'staff@kirana.ai' },
      permissions: {
        sales: { create: true, view: true },
        inventory: { receive: true, view: true },
      },
    });

    // Store name and staff role
    expect(screen.getByTestId('shop-name')).toHaveTextContent('Super Kirana Mart');
    expect(screen.getByText(/Role: staff/i)).toBeInTheDocument();

    // Owner controls are hidden
    expect(screen.queryByTestId('nav-staff-link')).not.toBeInTheDocument();
    expect(screen.queryByText('+ New Shop')).not.toBeInTheDocument();
    expect(screen.queryByText('Staff Management')).not.toBeInTheDocument();

    // Internal UUIDs are completely hidden for staff
    expect(screen.queryByTestId('shop-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('shop-owner-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-id')).not.toBeInTheDocument();

    // Friendly staff details are shown
    expect(screen.getByText(/Staff Operator Terminal — Assigned to/i)).toBeInTheDocument();
    expect(screen.getByText('Assigned Store')).toBeInTheDocument();
    expect(screen.getByTestId('user-email')).toHaveTextContent('staff@kirana.ai');
  });

  it('respects staff permissions for module actions', () => {
    renderWithProviders({
      role: 'staff',
      user: { id: staffId, email: 'cashier@kirana.ai' },
      permissions: {
        sales: { create: true },
        // Lacks purchases and inventory
      },
    });

    // Sales has billing terminal access
    expect(screen.getByText('New Sale / Billing')).toBeInTheDocument();

    // Purchases shows restricted / permission required
    expect(screen.getByText('Purchase Orders')).toBeInTheDocument();
    expect(screen.getAllByText('Restricted').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Permission Required').length).toBeGreaterThan(0);

    // Products shows view catalog (since products.manage is false)
    expect(screen.getByText('Product Catalog')).toBeInTheDocument();
    expect(screen.getByText('Browse Catalog')).toBeInTheDocument();
  });
});
