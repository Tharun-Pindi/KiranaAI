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
      currentMembership: membership,
      hasPermission: vi.fn(() => true),
    });
  });

  test('uses the current staff membership to hide supplier costs', async () => {
    const supplier = {
      id: 'supplier-1',
      name: 'Acme',
      is_active: true,
    };
    useShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: 'staff' },
      hasPermission: vi.fn(() => true),
    });
    apiClient.get.mockImplementation((url) => {
      if (url.startsWith('/suppliers?')) {
        return Promise.resolve({ data: { data: [supplier] } });
      }
      if (url.includes(`/suppliers/${supplier.id}/products`)) {
        return Promise.resolve({
          data: {
            data: [{
              id: 'assoc-1',
              product_id: 'prod-1',
              last_purchase_cost: 10.5,
            }],
          },
        });
      }
      if (url.startsWith('/products?')) {
        return Promise.resolve({
          data: { data: [{ id: 'prod-1', name: 'Product One', is_archived: false }] },
        });
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    render(<SuppliersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Manage products' }));

    await screen.findByText('Product One');
    expect(screen.queryByText('Last Purchase Cost')).not.toBeInTheDocument();
    expect(screen.queryByText('10.5')).not.toBeInTheDocument();
    expect(screen.queryByText('Last Purchase Cost (optional)')).not.toBeInTheDocument();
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

  test('wraps the heading actions and contains long supplier names in the scrollable table', async () => {
    const longSupplierName = 'VeryLongSupplierName'.repeat(8);
    const longSupplierEmail = `${'contact'.repeat(12)}@example.test`;
    apiClient.get.mockResolvedValueOnce({
      data: {
        data: [{
          id: 'long-name',
          name: longSupplierName,
          email: longSupplierEmail,
          is_active: true,
        }],
      },
    });

    render(<SuppliersPage />);

    const heading = screen.getByRole('heading', { name: 'Suppliers' });
    await screen.findByText(longSupplierName);

    expect(heading.parentElement).toHaveClass('flex-col', 'sm:flex-row');

    const addButton = screen.getByRole('button', { name: 'Add Supplier' });
    const refreshButton = screen.getByRole('button', { name: 'Refresh' });
    expect(addButton.parentElement).toHaveClass('flex-wrap');
    expect(addButton).toHaveClass('min-h-11');
    expect(refreshButton).toHaveClass('min-h-11');

    const supplierCell = screen.getByText(longSupplierName).closest('td');
    const table = supplierCell.closest('table');
    const scrollContainer = supplierCell.closest('.overflow-x-auto');
    expect(screen.getByText(longSupplierName)).toHaveClass('break-words');
    expect(screen.getByText(longSupplierEmail)).toHaveClass('break-all');
    expect(table).toHaveClass('min-w-[56rem]');
    expect(scrollContainer).toHaveClass('overflow-x-auto');
    expect(scrollContainer).toContainElement(table);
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
