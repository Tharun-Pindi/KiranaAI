import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { vi } from 'vitest';
import SuppliersPage from './SuppliersPage.jsx';

// Mock the ShopContext hook
vi.mock('../context/ShopContext.jsx', () => ({
  useShop: vi.fn(),
}));

// Mock apiClient
vi.mock('../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { useShop } from '../context/ShopContext.jsx';
import { apiClient } from '../lib/api.js';

describe('SuppliersPage cancellation and empty response handling', () => {
  const mockShop = { id: 'shop-uuid', owner_id: 'user-uuid' };

  beforeEach(() => {
    // Reset all mock call history and implementations
    vi.resetAllMocks();
    // Re‑apply the mock for useShop after reset
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => true),
    });
  });

  test('does not show an error when a request is canceled (component unmount)', async () => {
    // Create a promise that will be rejected with a cancellation error
    let rejectFn;
    const cancelPromise = new Promise((_, reject) => {
      rejectFn = reject;
    });
    apiClient.get.mockReturnValueOnce(cancelPromise);

    // Render the component and immediately unmount it
    const { unmount } = render(<SuppliersPage />);
    unmount();

    // Trigger the cancellation error
    rejectFn({ code: 'ERR_CANCELED', name: 'CanceledError' });

    // Wait a tick and ensure no error message appears
    await waitFor(() => {
      expect(screen.queryByText(/Failed to fetch suppliers/i)).not.toBeInTheDocument();
    });
  });

  test('shows empty state when no suppliers are returned', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    render(<SuppliersPage />);
    await waitFor(() => {
      expect(screen.getByText('No suppliers found.')).toBeInTheDocument();
    });
  });
});

