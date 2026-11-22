import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BrowserRouter } from 'react-router-dom';
import PurchasesPage from './PurchasesPage.jsx';

// Mock contexts
const mockCurrentShop = { id: 'shop-uuid-1', name: 'Kirana Store' };
let mockCurrentMembership = { role: 'owner' };
let mockHasPermission = vi.fn(() => true);

vi.mock('../context/ShopContext.jsx', () => ({
  useShop: () => ({
    currentShop: mockCurrentShop,
    currentMembership: mockCurrentMembership,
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

const mockPurchasesList = [
  {
    id: 'po-1',
    purchase_order_number: 'PO-2026-001',
    status: 'ordered',
    total_amount: 1500,
    ordered_at: '2026-02-01T10:00:00Z',
    supplier: { id: 'sup-1', name: 'Metro Cash & Carry' },
  },
  {
    id: 'po-2',
    purchase_order_number: 'PO-2026-002',
    status: 'partially_received',
    total_amount: 3200,
    ordered_at: '2026-02-05T12:00:00Z',
    supplier: { id: 'sup-2', name: 'ITC Limited' },
  },
];

describe('PurchasesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentMembership = { role: 'owner' };
    mockHasPermission = vi.fn((module, perm) => true);
  });

  it('uses the current staff membership to hide purchase costs in the create modal', async () => {
    mockCurrentMembership = {
      role: 'staff',
      permissions: { purchases: { create: true } },
    };
    apiClient.get.mockImplementation((url) => {
      if (url.startsWith('/purchases?')) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url.startsWith('/suppliers?')) {
        return Promise.resolve({
          data: { success: true, data: [{ id: 'sup-1', name: 'Supplier', is_active: true }] },
        });
      }
      if (url.startsWith('/products?')) {
        return Promise.resolve({
          data: { success: true, data: [{ id: 'prod-1', name: 'Product', is_archived: false }] },
        });
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New Purchase Order' }));
    await screen.findByLabelText(/Supplier \*/i);

    expect(screen.queryByText('Unit Cost (₹)')).not.toBeInTheDocument();
    expect(screen.queryByText('Line Total')).not.toBeInTheDocument();
    expect(screen.queryByText('Grand Total:')).not.toBeInTheDocument();
  });

  it('renders purchase orders list and header correctly', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchasesList },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    expect(screen.getByText('Loading purchase orders...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
      expect(screen.getByText('Metro Cash & Carry')).toBeInTheDocument();
      expect(screen.getByText('PO-2026-002')).toBeInTheDocument();
      expect(screen.getByText('ITC Limited')).toBeInTheDocument();
    });

    const navigation = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    expect(navigation).toHaveClass('md:flex');
    expect(screen.getByRole('link', { name: 'Purchases' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(apiClient.get).toHaveBeenCalledWith('/purchases?shop_id=shop-uuid-1');
  });

  it('wraps long purchase references and supplier names inside the scrollable table', async () => {
    const longPurchaseNumber = 'PO-REFERENCE-'.repeat(8);
    const longSupplierName = 'SupplierName'.repeat(10);
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{
          ...mockPurchasesList[0],
          purchase_order_number: longPurchaseNumber,
          supplier: { id: 'supplier-long', name: longSupplierName },
        }],
      },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await screen.findByText(longPurchaseNumber);

    const table = screen.getByRole('table');
    expect(table).toHaveClass('min-w-[60rem]');
    expect(table.closest('.overflow-x-auto')).toContainElement(table);
    expect(screen.getByText(longPurchaseNumber)).toHaveClass('break-all');
    expect(screen.getByText(longSupplierName)).toHaveClass('break-words');
  });

  it('filters purchase orders by search term and status', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchasesList },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
    });

    // Search by PO number
    const searchInput = screen.getByPlaceholderText(
      'Search by PO number or supplier...',
    );
    fireEvent.change(searchInput, { target: { value: 'PO-2026-002' } });

    expect(screen.queryByText('PO-2026-001')).not.toBeInTheDocument();
    expect(screen.getByText('PO-2026-002')).toBeInTheDocument();

    // Reset search, filter by status
    fireEvent.change(searchInput, { target: { value: '' } });
    const statusSelect = screen.getByRole('combobox');
    fireEvent.change(statusSelect, { target: { value: 'ordered' } });

    expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
    expect(screen.queryByText('PO-2026-002')).not.toBeInTheDocument();
  });

  it('renders empty state when no purchase orders exist', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: [] },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No purchase orders found')).toBeInTheDocument();
    });
  });

  it('renders error state and retries on click', async () => {
    apiClient.get.mockRejectedValueOnce(new Error('Network error loading POs'));
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchasesList },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Network error loading POs')).toBeInTheDocument();
    });

    const retryBtn = screen.getByText('Retry');
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
    });
  });

  it('hides create and receive buttons if user lacks permissions', async () => {
    mockHasPermission = vi.fn((module, perm) => false);

    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchasesList },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
    });

    expect(screen.queryByText('New Purchase Order')).not.toBeInTheDocument();
    expect(screen.queryByText('Receive')).not.toBeInTheDocument();
    // View Details is still visible for viewing
    expect(screen.getAllByText('View Details')).toHaveLength(2);
  });

  it('opens details modal and displays full purchase items', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchasesList },
    });

    // Details endpoint mock
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...mockPurchasesList[0],
          items: [
            {
              id: 'item-1',
              ordered_quantity: 50,
              received_quantity: 0,
              unit_cost: 30,
              line_total: 1500,
              product: { name: 'Basmati Rice 1kg', sku: 'RICE-01', unit: 'kg' },
            },
          ],
          receipts: [],
        },
      },
    });

    render(
      <BrowserRouter>
        <PurchasesPage />
      </BrowserRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('PO-2026-001')).toBeInTheDocument();
    });

    const viewBtns = screen.getAllByText('View Details');
    fireEvent.click(viewBtns[0]);

    await waitFor(() => {
      expect(screen.getByText('Basmati Rice 1kg')).toBeInTheDocument();
      expect(screen.getByText('Ordered Line Items')).toBeInTheDocument();
      expect(screen.getByText('Receipt History (0)')).toBeInTheDocument();
    });
  });
});
