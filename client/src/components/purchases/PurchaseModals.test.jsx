import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import CreatePurchaseModal from './CreatePurchaseModal.jsx';
import ReceivePurchaseModal from './ReceivePurchaseModal.jsx';

vi.mock('../../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiClient } from '../../lib/api.js';

const mockShopId = 'shop-123';

const mockSuppliers = [
  { id: 'sup-1', name: 'Metro Cash & Carry', is_active: true },
];

const mockProducts = [
  { id: 'prod-1', name: 'Tata Salt 1kg', sku: 'SALT-01', purchase_cost: 20, is_archived: false },
  { id: 'prod-2', name: 'Aashirvaad Atta 5kg', sku: 'ATTA-05', purchase_cost: 220, is_archived: false },
];

describe('CreatePurchaseModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads suppliers and products and calculates line and grand totals', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
        isOwner={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Metro Cash & Carry')).toBeInTheDocument();
      expect(screen.getByText(/Tata Salt 1kg/)).toBeInTheDocument();
    });

    // Select supplier
    fireEvent.change(screen.getByLabelText(/Supplier \*/i), {
      target: { value: 'sup-1' },
    });

    // Select first product
    const productSelects = screen.getAllByRole('combobox');
    fireEvent.change(productSelects[1], { target: { value: 'prod-1' } });

    // Enter quantity and cost
    const qtyInput = screen.getByPlaceholderText('0');
    fireEvent.change(qtyInput, { target: { value: '10' } });

    const costInput = screen.getByPlaceholderText('0.00');
    fireEvent.change(costInput, { target: { value: '25' } });

    // Total should be ₹250.00
    expect(screen.getAllByText('₹250.00')).toHaveLength(2);
  });

  it('prevents duplicate product selection in line items', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
        isOwner={true}
      />,
    );

    await waitFor(() => screen.getByText('Metro Cash & Carry'));

    fireEvent.change(screen.getByLabelText(/Supplier \*/i), {
      target: { value: 'sup-1' },
    });

    // Add another item
    fireEvent.click(screen.getByText('Add Product'));

    const productSelects = screen.getAllByRole('combobox');
    // Set both to prod-1
    fireEvent.change(productSelects[1], { target: { value: 'prod-1' } });
    fireEvent.change(productSelects[2], { target: { value: 'prod-1' } });

    const qtyInputs = screen.getAllByPlaceholderText('0');
    fireEvent.change(qtyInputs[0], { target: { value: '5' } });
    fireEvent.change(qtyInputs[1], { target: { value: '10' } });

    const costInputs = screen.getAllByPlaceholderText('0.00');
    fireEvent.change(costInputs[0], { target: { value: '20' } });
    fireEvent.change(costInputs[1], { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create Purchase Order' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Duplicate products detected/),
      ).toBeInTheDocument();
    });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('submits purchase order successfully with payload matching contract', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    apiClient.post.mockResolvedValueOnce({
      data: { success: true, data: { id: 'po-101' } },
    });

    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={onClose}
        shopId={mockShopId}
        onSuccess={onSuccess}
        isOwner={true}
      />,
    );

    await waitFor(() => screen.getByText('Metro Cash & Carry'));

    fireEvent.change(screen.getByLabelText(/Supplier \*/i), {
      target: { value: 'sup-1' },
    });
    fireEvent.change(screen.getByLabelText(/Purchase Order Number \*/i), {
      target: { value: 'PO-TEST-001' },
    });

    const productSelects = screen.getAllByRole('combobox');
    fireEvent.change(productSelects[1], { target: { value: 'prod-1' } });

    const qtyInput = screen.getByPlaceholderText('0');
    fireEvent.change(qtyInput, { target: { value: '20' } });

    const costInput = screen.getByPlaceholderText('0.00');
    fireEvent.change(costInput, { target: { value: '18.5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create Purchase Order' }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/purchases', {
        shop_id: mockShopId,
        supplier_id: 'sup-1',
        purchase_order_number: 'PO-TEST-001',
        items: [
          {
            product_id: 'prod-1',
            ordered_quantity: 20,
            unit_cost: 18.5,
          },
        ],
        notes: undefined,
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('allows staff purchase creation without any cost fields', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });
    apiClient.post.mockResolvedValueOnce({
      data: { success: true, data: { id: 'po-staff-101' } },
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
        isOwner={false}
      />,
    );

    await waitFor(() => screen.getByText('Metro Cash & Carry'));
    fireEvent.change(screen.getByLabelText(/Supplier \*/i), {
      target: { value: 'sup-1' },
    });
    fireEvent.change(screen.getByLabelText(/Purchase Order Number \*/i), {
      target: { value: 'PO-STAFF-001' },
    });
    fireEvent.change(screen.getAllByRole('combobox')[1], {
      target: { value: 'prod-1' },
    });
    fireEvent.change(screen.getByPlaceholderText('0'), {
      target: { value: '4' },
    });

    expect(screen.queryByText('Unit Cost (₹)')).not.toBeInTheDocument();
    expect(screen.queryByText('Line Total')).not.toBeInTheDocument();
    expect(screen.queryByText('Grand Total:')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create Purchase Order' }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/purchases', {
        shop_id: mockShopId,
        supplier_id: 'sup-1',
        purchase_order_number: 'PO-STAFF-001',
        items: [{ product_id: 'prod-1', ordered_quantity: 4 }],
        notes: undefined,
      });
    });
    const submittedItem = apiClient.post.mock.calls[0][1].items[0];
    expect(submittedItem).not.toHaveProperty('unit_cost');
    expect(submittedItem).not.toHaveProperty('line_total');
  });

  it('keeps owner unit-cost validation in place', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
        isOwner={true}
      />,
    );

    await waitFor(() => screen.getByText('Metro Cash & Carry'));
    fireEvent.change(screen.getByLabelText(/Supplier \*/i), {
      target: { value: 'sup-1' },
    });
    fireEvent.change(screen.getAllByRole('combobox')[1], {
      target: { value: 'prod-1' },
    });
    fireEvent.change(screen.getByPlaceholderText('0'), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Purchase Order' }));

    await waitFor(() => {
      expect(
        screen.getByText('Line item 1 unit cost must be nonnegative'),
      ).toBeInTheDocument();
    });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('populates suppliers when supplier API succeeds but product API fails', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: mockSuppliers } });
      }
      if (url.includes('/products')) {
        return Promise.reject(new Error('Products unavailable'));
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    await waitFor(() => {
      // Supplier state is populated
      expect(screen.getByText('Metro Cash & Carry')).toBeInTheDocument();
      // Product error is displayed
      expect(screen.getByText('Products unavailable')).toBeInTheDocument();
    });
  });

  it('populates products when product API succeeds but supplier API fails', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.reject(new Error('Suppliers unavailable'));
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    await waitFor(() => {
      // Product state is populated
      expect(screen.getByText(/Tata Salt 1kg/)).toBeInTheDocument();
      // Supplier error is displayed
      expect(screen.getByText('Suppliers unavailable')).toBeInTheDocument();
    });
  });

  it('displays separate errors when both supplier and product APIs fail', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.reject(new Error('Suppliers service down'));
      }
      if (url.includes('/products')) {
        return Promise.reject(new Error('Products service down'));
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Suppliers service down')).toBeInTheDocument();
      expect(screen.getByText('Products service down')).toBeInTheDocument();
    });
  });

  it('does not include inactive suppliers in the dropdown', async () => {
    const suppliersWithInactive = [
      { id: 'sup-active', name: 'Active Supplier', is_active: true },
      { id: 'sup-inactive', name: 'Inactive Supplier', is_active: false },
    ];

    apiClient.get.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        return Promise.resolve({ data: { success: true, data: suppliersWithInactive } });
      }
      if (url.includes('/products')) {
        return Promise.resolve({ data: { success: true, data: mockProducts } });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <CreatePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Active Supplier')).toBeInTheDocument();
    });

    expect(screen.queryByText('Inactive Supplier')).not.toBeInTheDocument();
  });
});

describe('ReceivePurchaseModal', () => {
  const mockPurchaseForReceive = {
    id: 'po-201',
    purchase_order_number: 'PO-2026-REC',
    status: 'ordered',
    items: [
      {
        id: 'item-101',
        ordered_quantity: 50,
        received_quantity: 10,
        unit_cost: 100,
        product: { name: 'Cooking Oil 1L', unit: 'L' },
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prevents receiving more than the remaining quantity', async () => {
    render(
      <ReceivePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        purchase={mockPurchaseForReceive}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    expect(screen.getByText('Cooking Oil 1L')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument(); // remaining is 50 - 10 = 40

    // Set qty to receive > 40
    const qtyInput = screen.getByRole('spinbutton');
    fireEvent.change(qtyInput, { target: { value: '45' } });

    // Confirm checkbox
    fireEvent.click(
      screen.getByText(/I confirm that the above quantities have been physically inspected/),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Stock Receipt' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Remaining quantity is only 40/),
      ).toBeInTheDocument();
    });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('wraps long purchase and product values in the receipt modal', () => {
    const longOrderNumber = 'PO-REFERENCE-'.repeat(10);
    const longProductName = 'UnusuallyLongProductName'.repeat(8);

    render(
      <ReceivePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        purchase={{
          ...mockPurchaseForReceive,
          purchase_order_number: longOrderNumber,
          items: [{
            ...mockPurchaseForReceive.items[0],
            product: { name: longProductName, unit: 'L' },
          }],
        }}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', {
      name: `Receive Stock: ${longOrderNumber}`,
    })).toHaveClass('break-all');
    expect(screen.getByText(longProductName)).toHaveClass('break-words');
    expect(screen.getByText(/Ordered: 50 \| Remaining:/)).toHaveClass('break-words');
  });

  it('reuses the same idempotency key when retrying after a failure', async () => {
    // First attempt fails
    apiClient.post.mockRejectedValueOnce(new Error('Temporary network glitch'));

    render(
      <ReceivePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        purchase={mockPurchaseForReceive}
        shopId={mockShopId}
        onSuccess={vi.fn()}
      />,
    );

    const qtyInput = screen.getByRole('spinbutton');
    fireEvent.change(qtyInput, { target: { value: '25' } });

    fireEvent.click(
      screen.getByText(/I confirm that the above quantities have been physically inspected/),
    );

    // Submit attempt 1
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Stock Receipt' }));

    await waitFor(() => {
      expect(
        screen.getByText('Temporary network glitch'),
      ).toBeInTheDocument();
    });

    const firstCallKey =
      apiClient.post.mock.calls[0][1].idempotency_key;
    expect(firstCallKey).toMatch(/^rcpt-/);

    // Second attempt succeeds
    apiClient.post.mockResolvedValueOnce({
      data: { success: true, data: { status: 'partially_received' } },
    });

    // Retry submit
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Stock Receipt' }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledTimes(2);
    });

    const secondCallKey =
      apiClient.post.mock.calls[1][1].idempotency_key;
    // CRITICAL: Must be identical idempotency key on retry!
    expect(secondCallKey).toBe(firstCallKey);
  });
});
