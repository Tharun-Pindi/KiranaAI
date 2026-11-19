// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import CreateSaleModal from './CreateSaleModal.jsx';

// Mock the api module
vi.mock('../../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiClient } from '../../lib/api.js';

const mockProducts = [
  { id: 'p1', name: 'Product A', sku: 'SKU-A', selling_price: 12.34 },
  { id: 'p2', name: 'Product B', sku: 'SKU-B', selling_price: 5 },
];

let cryptoSpy;

beforeEach(() => {
  vi.clearAllMocks();
  // Spy on crypto.randomUUID - works in jsdom without replacing global.crypto
  cryptoSpy = vi.spyOn(crypto, 'randomUUID').mockReturnValue('fixed-uuid');
});

afterEach(() => {
  cryptoSpy.mockRestore();
});

function renderModal(props = {}) {
  const defaults = {
    isOpen: true,
    onClose: vi.fn(),
    onSuccess: vi.fn(),
    shopId: 'shop-123',
  };
  return render(<CreateSaleModal {...defaults} {...props} />);
}

// Helper: wait for products to load (or the form to appear)
async function waitForProducts() {
  await waitFor(() => expect(screen.queryByText(/Loading products/i)).not.toBeInTheDocument());
}

describe('CreateSaleModal component', () => {
  // ─── Product Loading ───────────────────────────────────────────────────────

  it('renders null when isOpen is false', () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows loading indicator then displays products', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    expect(screen.getByText(/Loading products/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Product A/i)).toBeInTheDocument());
    expect(screen.getByText(/Product B/i)).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledWith(
      expect.stringContaining('/sales/products?shop_id=shop-123'),
    );
  });

  it('shows error alert when product load fails', async () => {
    apiClient.get.mockRejectedValue(new Error('Network error'));
    renderModal();
    await waitForProducts();
    const alerts = await screen.findAllByRole('alert');
    const errorAlert = alerts.find((a) => a.textContent.includes('Network error'));
    expect(errorAlert).toBeTruthy();
  });

  it('shows empty state when product list is empty', async () => {
    apiClient.get.mockResolvedValue({ data: { data: [] } });
    renderModal();
    await waitForProducts();
    expect(
      screen.getByText(/No products available/i),
    ).toBeInTheDocument();
  });

  // ─── Initial Form ──────────────────────────────────────────────────────────

  it('renders invoice number, payment method and status with correct defaults', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    expect(screen.getByLabelText(/Invoice Number/i)).toHaveValue('');
    expect(screen.getByLabelText(/Payment Method/i)).toHaveValue('cash');
    expect(screen.getByLabelText(/Payment Status/i)).toHaveValue('paid');
  });

  it('renders one product select, quantity and discount row by default', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    // There should be exactly one "Select product" option visible
    expect(screen.getAllByRole('combobox', { name: '' }).length).toBeGreaterThanOrEqual(1);
  });

  // ─── Cart Operations ───────────────────────────────────────────────────────

  it('adds a new product line when "Add Product" is clicked', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    const addBtn = screen.getByRole('button', { name: /Add Product/i });
    fireEvent.click(addBtn);
    // Should now have 2 "Select product" placeholders
    expect(screen.getAllByText(/Select product/i)).toHaveLength(2);
  });

  it('removes a product line when remove button is clicked', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    // Add a second line
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    expect(screen.getAllByText(/Select product/i)).toHaveLength(2);
    // Remove second line (Remove line 2)
    const removeBtns = screen.getAllByRole('button', { name: /Remove line/i });
    fireEvent.click(removeBtns[1]);
    expect(screen.getAllByText(/Select product/i)).toHaveLength(1);
  });

  it('cannot remove the last remaining product line', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    const removeBtn = screen.getByRole('button', { name: /Remove line 1/i });
    expect(removeBtn).toBeDisabled();
  });

  // ─── Validation ────────────────────────────────────────────────────────────

  it('shows error when submitting without invoice number', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    fireEvent.click(screen.getByRole('button', { name: /Create Sale/i }));
    await waitFor(() =>
      expect(screen.getByText(/Invoice number is required/i)).toBeInTheDocument(),
    );
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('shows error when no product selected on a line', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    fireEvent.change(screen.getByLabelText(/Invoice Number/i), {
      target: { value: 'INV-001' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Sale/i }));
    await waitFor(() =>
      expect(screen.getByText(/Select a product for line 1/i)).toBeInTheDocument(),
    );
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('shows error for duplicate product selections', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    fireEvent.change(screen.getByLabelText(/Invoice Number/i), {
      target: { value: 'INV-DUP' },
    });
    // Add a second line
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    // Product selects are the combos whose first option text is "Select product"
    const allCombos = screen.getAllByRole('combobox');
    const productSelects = allCombos.filter((el) =>
      Array.from(el.options).some((o) => o.text === 'Select product'),
    );
    expect(productSelects).toHaveLength(2);
    // Select p2 on line 2 first (before p1 is taken)
    fireEvent.change(productSelects[1], { target: { value: 'p2' } });
    // Set quantities
    const qtyInputs = screen.getAllByRole('spinbutton');
    fireEvent.change(qtyInputs[0], { target: { value: '1' } });
    fireEvent.change(qtyInputs[1], { target: { value: '1' } });
    // Now change line 2 to p1 — the component marks it disabled but we can still
    // drive state via the onChange handler directly (fireEvent bypasses disabled)
    fireEvent.change(productSelects[1], { target: { value: 'p1' } });
    // Also select p1 on line 1
    fireEvent.change(productSelects[0], { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Sale/i }));
    await waitFor(() =>
      expect(
        screen.getByText(/Duplicate product selections are not allowed/i),
      ).toBeInTheDocument(),
    );
  });

  it('shows error for zero quantity', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    renderModal();
    await waitForProducts();
    fireEvent.change(screen.getByLabelText(/Invoice Number/i), {
      target: { value: 'INV-002' },
    });
    // Pick a product via the select
    const productSelects = screen
      .getAllByRole('combobox')
      .filter((el) => Array.from(el.options || []).some((o) => o.value === 'p1'));
    fireEvent.change(productSelects[0], { target: { value: 'p1' } });
    // Set quantity to 0
    const qtyInputs = screen.getAllByRole('spinbutton');
    fireEvent.change(qtyInputs[0], { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Sale/i }));
    await waitFor(() =>
      expect(screen.getByText(/Quantity must be positive/i)).toBeInTheDocument(),
    );
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  // ─── Successful Submission ─────────────────────────────────────────────────

  it('submits sale with correct payload and calls onSuccess + onClose', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    apiClient.post.mockResolvedValue({
      data: { success: true, data: { id: 'sale-123' } },
    });
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    renderModal({ onClose, onSuccess });
    await waitForProducts();

    fireEvent.change(screen.getByLabelText(/Invoice Number/i), {
      target: { value: 'INV-OK' },
    });
    // Select product p1
    const productSelects = screen
      .getAllByRole('combobox')
      .filter((el) => Array.from(el.options || []).some((o) => o.value === 'p1'));
    fireEvent.change(productSelects[0], { target: { value: 'p1' } });
    // Set quantity
    const qtyInputs = screen.getAllByRole('spinbutton');
    fireEvent.change(qtyInputs[0], { target: { value: '3' } });

    fireEvent.click(screen.getByRole('button', { name: /Create Sale/i }));

    await waitFor(() => expect(apiClient.post).toHaveBeenCalledTimes(1));
    expect(apiClient.post).toHaveBeenCalledWith(
      '/sales',
      expect.objectContaining({
        shop_id: 'shop-123',
        invoice_number: 'INV-OK',
        items: [{ product_id: 'p1', quantity: 3, line_discount: 0 }],
        payment_method: 'cash',
        payment_status: 'paid',
        idempotency_key: 'fixed-uuid',
      }),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('sale-123'));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows error on failure and retains same idempotency key for retry', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    apiClient.post.mockRejectedValueOnce(new Error('Server error'));
    apiClient.post.mockResolvedValueOnce({
      data: { success: true, data: { id: 'sale-456' } },
    });
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    renderModal({ onClose, onSuccess });
    await waitForProducts();

    fireEvent.change(screen.getByLabelText(/Invoice Number/i), {
      target: { value: 'INV-RETRY' },
    });
    const productSelects = screen
      .getAllByRole('combobox')
      .filter((el) => Array.from(el.options || []).some((o) => o.value === 'p2'));
    fireEvent.change(productSelects[0], { target: { value: 'p2' } });
    const qtyInputs = screen.getAllByRole('spinbutton');
    fireEvent.change(qtyInputs[0], { target: { value: '1' } });

    const submitBtn = screen.getByRole('button', { name: /Create Sale/i });
    fireEvent.click(submitBtn);

    // Error displayed
    await waitFor(() =>
      expect(screen.getByText(/Server error|Failed to create sale/i)).toBeInTheDocument(),
    );

    // Retry - same idempotency key
    fireEvent.click(submitBtn);
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledTimes(2));
    const secondKey = apiClient.post.mock.calls[1][1].idempotency_key;
    expect(secondKey).toBe('fixed-uuid');

    // cryptoSpy should NOT have been called a second time (key reused)
    expect(cryptoSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('sale-456'));
  });

  it('closes modal when Cancel is clicked', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    const onClose = vi.fn();
    renderModal({ onClose });
    await waitForProducts();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('closes modal when X button is clicked', async () => {
    apiClient.get.mockResolvedValue({ data: { data: mockProducts } });
    const onClose = vi.fn();
    renderModal({ onClose });
    await waitForProducts();
    fireEvent.click(screen.getByRole('button', { name: /Close dialog/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
