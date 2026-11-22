import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import OnboardingPage from './OnboardingPage.jsx';
import { ShopContext } from '../context/ShopContext.jsx';
import { AuthContext } from '../context/AuthContext.jsx';

function renderOnboarding({
  shopValue = {},
  authValue = {},
  initialEntries = ['/onboarding'],
} = {}) {
  const defaultShop = {
    createShop: vi.fn(),
    hasShop: false,
    loadingShops: false,
    shops: [],
    memberships: [],
    currentShop: null,
    ...shopValue,
  };

  const defaultAuth = {
    user: { id: 'usr-1', email: 'owner@kirana.store' },
    loading: false,
    signOut: vi.fn(),
    ...authValue,
  };

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <ShopContext.Provider value={defaultShop}>
          <MemoryRouter initialEntries={initialEntries}>
            <Routes>
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/" element={<div>Dashboard Destination</div>} />
            </Routes>
          </MemoryRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>
    ),
    shopContext: defaultShop,
    authContext: defaultAuth,
  };
}

describe('OnboardingPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the onboarding form with shop name input and submit button', () => {
    renderOnboarding();

    expect(screen.getByLabelText(/Shop Name/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Create Shop & Open Dashboard/i })
    ).toBeInTheDocument();
  });

  it('validates empty and whitespace-only shop name on client-side submit', async () => {
    const createShopMock = vi.fn();
    renderOnboarding({ shopValue: { createShop: createShopMock } });

    fireEvent.click(screen.getByRole('button', { name: /Create Shop & Open Dashboard/i }));

    expect(await screen.findByText('Shop name is required.')).toBeInTheDocument();
    expect(createShopMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Shop Name/i), {
      target: { value: '    ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Shop & Open Dashboard/i }));

    expect(await screen.findByText('Shop name is required.')).toBeInTheDocument();
    expect(createShopMock).not.toHaveBeenCalled();
  });

  it('validates shop name length not exceeding 120 characters', async () => {
    const createShopMock = vi.fn();
    renderOnboarding({ shopValue: { createShop: createShopMock } });

    const longName = 'A'.repeat(121);
    fireEvent.change(screen.getByLabelText(/Shop Name/i), {
      target: { value: longName },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Shop & Open Dashboard/i }));

    expect(await screen.findByText('Shop name cannot exceed 120 characters.')).toBeInTheDocument();
    expect(createShopMock).not.toHaveBeenCalled();
  });

  it('submits valid shop name to createShop API and displays success state', async () => {
    const createShopMock = vi
      .fn()
      .mockResolvedValueOnce({ id: 'shop-1', name: 'Sri Krishna Stores' });

    renderOnboarding({ shopValue: { createShop: createShopMock } });

    fireEvent.change(screen.getByLabelText(/Shop Name/i), {
      target: { value: 'Sri Krishna Stores' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Shop & Open Dashboard/i }));

    await waitFor(() => {
      expect(createShopMock).toHaveBeenCalledWith('Sri Krishna Stores');
    });

    expect(
      await screen.findByText(/Shop created successfully! Redirecting to your dashboard.../i)
    ).toBeInTheDocument();
  });

  it('displays readable error message when createShop fails', async () => {
    const createShopMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Shop name already in use or database error'));

    renderOnboarding({ shopValue: { createShop: createShopMock } });

    fireEvent.change(screen.getByLabelText(/Shop Name/i), {
      target: { value: 'Sri Krishna Stores' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Shop & Open Dashboard/i }));

    expect(
      await screen.findByText('Shop name already in use or database error')
    ).toBeInTheDocument();
  });

  it('displays notice and link to dashboard if user already has an active shop', () => {
    renderOnboarding({ shopValue: { hasShop: true } });

    expect(
      screen.getByText('You already have an active store membership.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Go to Dashboard/i })).toHaveAttribute(
      'href',
      '/'
    );
  });

  it('automatically redirects staff members with active shop membership to dashboard', async () => {
    renderOnboarding({
      shopValue: {
        hasShop: true,
        currentMembership: { role: 'staff' },
      },
    });

    expect(await screen.findByText('Dashboard Destination')).toBeInTheDocument();
  });
});
