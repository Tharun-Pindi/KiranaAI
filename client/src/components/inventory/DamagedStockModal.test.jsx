import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import DamagedStockModal from './DamagedStockModal.jsx';
import apiClient from '../../lib/api.js';
import {
  readPending,
  writePending,
  _inFlight,
  UUID_V4_REGEX,
} from '../../lib/inventoryIdempotency.js';

describe('DamagedStockModal Idempotency and Behavior', () => {
  const shopId = 'shop-111';
  const userId = 'user-222';
  const operationType = 'damaged';

  const mockProducts = [
    {
      id: 'prod-1',
      name: 'Basmati Rice 5kg',
      sku: 'RICE-001',
      sellableStock: 20,
      batches: [
        { id: 'b-1', batch_reference: 'BATCH-RICE-1', current_available_quantity: 12 },
        { id: 'b-2', batch_reference: 'BATCH-RICE-2', current_available_quantity: 8 },
      ],
    },
    {
      id: 'prod-2',
      name: 'Milk Packet 500ml',
      sku: 'MILK-001',
      sellableStock: 5,
      batches: [],
    },
  ];

  beforeEach(() => {
    localStorage.clear();
    _inFlight.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    _inFlight.clear();
    vi.restoreAllMocks();
  });

  function renderModal(props = {}) {
    const defaults = {
      isOpen: true,
      onClose: vi.fn(),
      shopId,
      userId,
      products: mockProducts,
      onSuccess: vi.fn(),
    };
    return render(<DamagedStockModal {...defaults} {...props} />);
  }

  it('renders null when isOpen is false', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('wraps long product and batch values in the damaged-stock confirmation', () => {
    const longProductName = 'UnusuallyLongProductName'.repeat(8);
    const longBatchReference = 'BATCHREFERENCE'.repeat(10);
    renderModal({
      products: [{
        ...mockProducts[0],
        name: longProductName,
        batches: [{
          id: 'batch-long',
          batch_reference: longBatchReference,
          current_available_quantity: 20,
        }],
      }],
    });

    fireEvent.change(screen.getByTestId('damaged-product-select'), {
      target: { value: 'prod-1' },
    });
    fireEvent.change(screen.getByTestId('damaged-batch-select'), {
      target: { value: 'batch-long' },
    });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), {
      target: { value: 'Damaged in transit' },
    });
    fireEvent.click(screen.getByTestId('submit-damaged-stock'));

    const productValues = screen.getAllByText(longProductName);
    expect(productValues.some((node) => node.classList.contains('break-words'))).toBe(true);
    expect(screen.getByText(longBatchReference)).toHaveClass('break-all');
    expect(screen.getByRole('dialog').firstElementChild).toHaveClass('max-h-[90vh]');
  });

  it('validates product, positive quantity, available stock limits, and reason (requirement 13)', () => {
    renderModal();

    // Submit empty
    fireEvent.click(screen.getByTestId('submit-damaged-stock'));
    expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('Damaged quantity must be a positive number');
    expect(screen.getByTestId('error-reason')).toHaveTextContent('Reason for damaged stock is required');

    // Select product and enter quantity exceeding available stock (25 > 20)
    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '25' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Torn packaging' } });

    fireEvent.click(screen.getByTestId('submit-damaged-stock'));
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('cannot exceed available stock (20)');
  });

  it('1, 2, 7: generates UUID v4 before POST, sends negative quantity, Idempotency-Key header, and clears on success', async () => {
    let keyInStorageDuringPost = null;
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementationOnce(async (url, payload, config) => {
      keyInStorageDuringPost = config?.headers?.['Idempotency-Key'];
      const stored = readPending(userId, shopId, operationType);
      expect(stored).not.toBeNull();
      expect(stored.key).toBe(keyInStorageDuringPost);
      return { data: { success: true, data: [{ id: 'mov-dmg-1' }] } };
    });

    const onSuccess = vi.fn();
    const onClose = vi.fn();
    renderModal({ onSuccess, onClose });

    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '4' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Water leak during transit' } });

    // Review deduction
    fireEvent.click(screen.getByTestId('submit-damaged-stock'));

    expect(screen.getByText('Confirm Damaged Stock Write-off')).toBeInTheDocument();
    expect(screen.getByTestId('confirm-damaged-resulting-stock')).toHaveTextContent('16');

    // Confirm deduction
    fireEvent.click(screen.getByTestId('confirm-damaged-stock-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    expect(keyInStorageDuringPost).toMatch(UUID_V4_REGEX);
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      {
        shop_id: shopId,
        product_id: 'prod-1',
        movement_type: 'damaged_stock',
        quantity_change: -4, // strictly negative
        reason: 'Water leak during transit',
      },
      {
        headers: {
          'Idempotency-Key': keyInStorageDuringPost,
        },
      }
    );

    expect(onSuccess).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('5 & 6: preserves pending operation in storage on HTTP 500 or network error', async () => {
    const error500 = new Error('Database deadlock');
    error500.response = { status: 500, data: { error: { message: 'Database deadlock' } } };
    vi.spyOn(apiClient, 'post').mockRejectedValueOnce(error500);

    renderModal();

    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Broken bags' } });

    fireEvent.click(screen.getByTestId('submit-damaged-stock'));
    fireEvent.click(screen.getByTestId('confirm-damaged-stock-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('damaged-stock-error')).toHaveTextContent('Database deadlock');
    });

    const saved = readPending(userId, shopId, operationType);
    expect(saved).not.toBeNull();
    expect(saved.key).toMatch(UUID_V4_REGEX);
    expect(saved.payload.quantity_change).toBe(-3);
  });

  it('8 & 9: closing and reopening retains pending operation and shows recovery banner', () => {
    const savedKey = '44444444-5555-4666-8777-888888888888';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'damaged_stock',
      quantity_change: -2,
      reason: 'Previously damaged bag',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const { unmount } = renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('-2')).toBeInTheDocument();
    expect(screen.getByText(savedKey)).toBeInTheDocument();

    unmount();

    // Reopen modal
    renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('-2')).toBeInTheDocument();
  });

  it('3: identical retry reuses original key and negative quantity change payload', async () => {
    const savedKey = '55555555-6666-4777-9888-999999999999';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'damaged_stock',
      quantity_change: -5,
      reason: 'Rodent damage',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-dmg-retried' }] },
    });

    renderModal();

    // Fill form with IDENTICAL data
    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Rodent damage' } });

    fireEvent.click(screen.getByTestId('submit-damaged-stock'));
    fireEvent.click(screen.getByTestId('confirm-damaged-stock-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      savedPayload,
      { headers: { 'Idempotency-Key': savedKey } }
    );
    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('4 & 12: changed payload is blocked while pending operation exists; retry saved operation uses exact saved payload', async () => {
    const savedKey = '66666666-7777-4888-8999-000000000000';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'damaged_stock',
      quantity_change: -2,
      reason: 'Original water damage',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post');
    renderModal();

    // Form edited with different values (product 2, qty 1)
    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-2' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Expired milk pouch' } });

    // Try to review deduction for the new values
    fireEvent.click(screen.getByTestId('submit-damaged-stock'));

    // Blocked before confirmation
    expect(postSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Your current form differs from the saved operation/)).toBeInTheDocument();

    // Retry saved operation
    postSpy.mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-dmg-success' }] },
    });

    fireEvent.click(screen.getByTestId('retry-pending-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    // Verified: sent SAVED payload (prod-1, qty -2, Original water damage), NOT newly edited (prod-2, qty -1)
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      savedPayload,
      { headers: { 'Idempotency-Key': savedKey } }
    );
    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('11: rapid double clicks on confirm do not produce duplicate POST calls', async () => {
    let resolvePost;
    const delayedPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockReturnValueOnce(delayedPromise);

    renderModal();

    fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Broken bags' } });

    fireEvent.click(screen.getByTestId('submit-damaged-stock'));

    const confirmBtn = screen.getByTestId('confirm-damaged-stock-btn');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(postSpy).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true, data: [{ id: 'mov-done' }] } });
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
  });
});
