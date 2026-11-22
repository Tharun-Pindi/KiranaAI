import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BrowserRouter } from 'react-router-dom';
import SalesPage from './SalesPage.jsx';

// Mock contexts
const mockCurrentShop = { id: 'shop-uuid-1', name: 'Kirana Store' };
let mockHasPermission = vi.fn(() => true);

vi.mock('../context/ShopContext.jsx', () => ({
  useShop: () => ({
    currentShop: mockCurrentShop,
    hasPermission: mockHasPermission,
  }),
}));

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'user-uuid-1', email: 'owner@kirana.ai' },
  }),
}));

// Mock API client
vi.mock('../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiClient } from '../lib/api.js';

const mockSalesList = [
  {
    id: 'sale-1',
    invoice_number: 'INV-001',
    created_at: '2026-03-01T10:00:00Z',
    total_amount: 500,
    payment_method: 'cash',
    payment_status: 'paid',
  },
  {
    id: 'sale-2',
    invoice_number: 'INV-002',
    created_at: '2026-03-05T12:00:00Z',
    total_amount: 1200,
    payment_method: 'card',
    payment_status: 'unpaid',
  },
];

describe('SalesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasPermission = vi.fn(() => true);
  });

  it('renders sales list and header correctly', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: mockSalesList } });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    expect(screen.getByText('Loading sales…')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('INV-001')).toBeInTheDocument();
      expect(screen.getByText('INV-002')).toBeInTheDocument();
    });

    const salesTable = screen.getByRole('table');
    expect(salesTable.parentElement).toHaveClass('overflow-x-auto');

    const navigation = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    expect(navigation).toHaveClass('md:flex');
    expect(screen.getByRole('link', { name: 'Sales' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(apiClient.get).toHaveBeenCalledWith('/sales?shop_id=shop-uuid-1');
  });

  it('filters sales by invoice search term', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: mockSalesList } });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('INV-001')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText('Search invoice...');
    fireEvent.change(searchInput, { target: { value: 'INV-002' } });

    expect(screen.queryByText('INV-001')).not.toBeInTheDocument();
    expect(screen.getByText('INV-002')).toBeInTheDocument();
  });

  it('wraps long invoice references within the existing scrollable sales table', async () => {
    const longInvoiceNumber = 'INVOICE-REFERENCE-'.repeat(10);
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ ...mockSalesList[0], invoice_number: longInvoiceNumber }],
      },
    });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    const invoiceCell = await screen.findByText(longInvoiceNumber);
    const table = screen.getByRole('table');
    expect(invoiceCell).toHaveClass('break-all');
    expect(table.parentElement).toHaveClass('overflow-x-auto');
  });

  it('shows empty state when no sales exist', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: [] } });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No sales found.')).toBeInTheDocument();
    });
  });

  it('shows error state and allows retry', async () => {
    apiClient.get.mockRejectedValueOnce(new Error('Network error loading sales'));
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: mockSalesList } });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Network error loading sales')).toBeInTheDocument();
    });

    const retryBtn = screen.getByText('Refresh');
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('INV-001')).toBeInTheDocument();
    });
  });

  it('hides Create Sale button when user lacks permission', async () => {
    mockHasPermission = vi.fn((_module, permission) => permission === 'view');
    // need to remock the module using vi.doMock? simpler: re-render after updating mock
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { success: true, data: mockSalesList } });

    render(
      <BrowserRouter>
        <SalesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('INV-001')).toBeInTheDocument();
    });

    expect(screen.queryByText('Create Sale')).not.toBeInTheDocument();
  });
});
