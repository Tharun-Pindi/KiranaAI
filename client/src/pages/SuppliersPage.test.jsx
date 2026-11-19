import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import SuppliersPage from './SuppliersPage.jsx';

// Mock the ShopContext hook
vi.mock('../context/ShopContext.jsx', () => {
  return {
    useShop: vi.fn(),
  };
});

// Mock apiClient
vi.mock('../lib/api.js', () => {
  return {
    apiClient: {
      get: vi.fn(),
      post: vi.fn(),
    },
  };
});

import { useShop } from '../context/ShopContext.jsx';
import { apiClient } from '../lib/api.js';

describe('SuppliersPage', () => {
  const mockShop = { id: 'shop-uuid', owner_id: 'user-uuid' };
  const membership = { role: 'owner', permissions: {} };

  beforeEach(() => {
    vi.clearAllMocks();
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => true),
    });
  });

  test('displays supplier list from API', async () => {
    const suppliers = [
      { id: '1', name: 'Acme', contact_person: 'John', email: 'j@acme.com', phone: '123', is_active: true },
    ];
    apiClient.get.mockResolvedValueOnce({ data: { data: suppliers } });

    render(<SuppliersPage />);

    // Wait for loading to finish and table to appear
    await waitFor(() => {
      expect(screen.getByText('Acme')).toBeInTheDocument();
    });
    expect(screen.getByText('John')).toBeInTheDocument();
    expect(screen.getByText('j@acme.com')).toBeInTheDocument();
  });

  test('Add Supplier button visible for owner', async () => {
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => true),
    });
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    render(<SuppliersPage />);
    await waitFor(() => {
      expect(screen.getByText('Add Supplier')).toBeInTheDocument();
    });
  });

  test('Add Supplier button hidden for staff without permission', async () => {
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => false),
    });
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    render(<SuppliersPage />);
    await waitFor(() => {
      expect(screen.queryByText('Add Supplier')).not.toBeInTheDocument();
    });
  });

  test('successful creation refreshes list', async () => {
    const suppliersInitial = [];
    const suppliersAfter = [
      { id: '1', name: 'NewCo', contact_person: '', email: '', phone: '', is_active: true },
    ];
    // first fetch returns empty
    apiClient.get.mockResolvedValueOnce({ data: { data: suppliersInitial } });
    // post succeeds
    apiClient.post.mockResolvedValueOnce({ data: { success: true, data: {} } });
    // second fetch returns new list
    apiClient.get.mockResolvedValueOnce({ data: { data: suppliersAfter } });

    render(<SuppliersPage />);
    // open modal
    await waitFor(() => {
      expect(screen.getByText('Add Supplier')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Add Supplier'));
    // fill name and submit
    fireEvent.change(screen.getByTestId('supplier-name-input'), { target: { value: 'NewCo' } });
    fireEvent.click(screen.getByTestId('submit-supplier'));
    // wait for post call and refresh
    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalled();
    });
    // after refresh, new supplier should appear
    await waitFor(() => {
      expect(screen.getByText('NewCo')).toBeInTheDocument();
    });
  });
});
