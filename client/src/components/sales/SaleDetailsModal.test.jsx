import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import SaleDetailsModal from './SaleDetailsModal.jsx';

// Mock contexts
vi.mock('../../context/ShopContext.jsx', () => ({
  useShop: () => ({
    currentShop: { id: 'shop-uuid-1', name: 'Kirana Store' },
    hasPermission: vi.fn(() => true),
  }),
}));

vi.mock('../../context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 'user-uuid-1', email: 'owner@kirana.ai' },
  }),
}));

// Mock API client
vi.mock('../../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiClient } from '../../lib/api.js';

const mockSale = {
  id: 'sale-1',
  invoice_number: 'INV-001',
  created_at: '2026-03-01T10:00:00Z',
  total_amount: 190,
  payment_method: 'cash',
  payment_status: 'paid',
  sale_items: [
    {
      product_name: 'Product A',
      quantity: 2,
      line_discount: 10,
      line_total: 90,
    },
    {
      product_name: 'Product B',
      quantity: 1,
      line_discount: 0,
      line_total: 100,
    },
  ],
};

describe('SaleDetailsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches and displays sale details', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: mockSale } });

    render(
      <SaleDetailsModal saleId="sale-1" shopId="shop-uuid-1" isOpen={true} onClose={vi.fn()} />,
    );

    expect(screen.getByText('Loading…')).toBeInTheDocument();

    await waitFor(() => {
      // Header fields
      expect(screen.getByText('Invoice:')).toBeInTheDocument();
      expect(screen.getByText('INV-001')).toBeInTheDocument();
      // Product rows
      expect(screen.getByText('Product A')).toBeInTheDocument();
      expect(screen.getByText('Product B')).toBeInTheDocument();
      // Quantities
      expect(screen.getAllByText('2')[0]).toBeInTheDocument(); // quantity 2
      expect(screen.getAllByText('1')[0]).toBeInTheDocument(); // quantity 1
      // Discounts
      expect(screen.getByText('₹10.00')).toBeInTheDocument();
      expect(screen.getByText('₹0.00')).toBeInTheDocument();
      // Line totals
      expect(screen.getByText('₹90.00')).toBeInTheDocument();
      expect(screen.getByText('₹100.00')).toBeInTheDocument();
      // Sale total (sum of line totals)
      expect(screen.getByText('₹190.00')).toBeInTheDocument();
    });

    expect(apiClient.get).toHaveBeenCalledWith('/sales/sale-1?shop_id=shop-uuid-1');
  });

  it('keeps the item table scrollable and the modal actions visible with long product names', async () => {
    const longProductName = 'LongProductNameWithoutSpaces'.repeat(8);
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...mockSale,
          sale_items: [{ ...mockSale.sale_items[0], product_name: longProductName }],
        },
      },
    });

    render(
      <SaleDetailsModal saleId="sale-1" shopId="shop-uuid-1" isOpen={true} onClose={vi.fn()} />,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Sale Details' });
    const modal = dialog;
    expect(modal).toHaveClass('max-h-[90vh]', 'flex-col', 'overflow-hidden');

    const header = screen.getByTestId('sale-details-header');
    const content = screen.getByTestId('sale-details-scroll-content');
    const footer = screen.getByTestId('sale-details-footer');
    expect(modal.children[0]).toBe(header);
    expect(modal.children[1]).toBe(content);
    expect(modal.children[2]).toBe(footer);
    expect(content).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto', 'overflow-x-hidden');

    const table = screen.getByRole('table');
    const scrollContainer = screen.getByTestId('sale-items-scroll');
    expect(scrollContainer).toHaveClass('max-w-full', 'overflow-x-auto');
    expect(scrollContainer).toContainElement(table);
    expect(table).toHaveClass('min-w-[36rem]', 'table-fixed');
    expect(screen.getByText(longProductName)).toHaveClass('break-words');

    expect(within(footer).getByRole('button', { name: 'Refresh' })).toHaveClass('min-h-11');
    expect(within(footer).getByRole('button', { name: 'Close' })).toHaveClass('min-h-11');
  });

  it('shows error state on fetch failure', async () => {
    apiClient.get.mockRejectedValueOnce(new Error('Network error'));

    render(
      <SaleDetailsModal saleId="sale-1" shopId="shop-uuid-1" isOpen={true} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });
  });

  it('closes when Close button clicked', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { success: true, data: mockSale } });
    const onClose = vi.fn();
    render(
      <SaleDetailsModal saleId="sale-1" shopId="shop-uuid-1" isOpen={true} onClose={onClose} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Invoice:')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();
  });
});
