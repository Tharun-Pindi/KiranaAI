
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from '../App.jsx';

vi.mock('../context/AuthContext.jsx', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    user: { id: 'user-uuid-1', email: 'owner@kirana.ai' },
    loading: false,
  }),
}));

vi.mock('../context/ShopContext.jsx', () => ({
  ShopProvider: ({ children }) => children,
  useShop: () => ({
    currentShop: { id: 'shop-uuid-1', name: 'Kirana Store' },
    hasShop: true,
    loadingShops: false,
    hasPermission: () => true,
  }),
}));

vi.mock('../pages/SalesPage.jsx', () => ({
  __esModule: true,
  default: () => (
    <div>
      <h1>Sales</h1>
      <button>Create Sale</button>
    </div>
  ),
}));

vi.mock('../lib/api.js', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({
      data: { success: true, data: [] },
    }),
    post: vi.fn(),
  },
}));

describe('Sales route integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, '', '/sales');
  });

  it('renders SalesPage for an authenticated user with a selected shop', async () => {
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Sales' }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: /create sale/i }),
    ).toBeInTheDocument();
  });
});
