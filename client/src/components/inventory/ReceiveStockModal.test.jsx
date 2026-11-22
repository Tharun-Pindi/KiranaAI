import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReceiveStockModal from './ReceiveStockModal.jsx';
import apiClient from '../../lib/api.js';
import {
  readPending,
  writePending,
  storageKey,
  _inFlight,
  UUID_V4_REGEX,
} from '../../lib/inventoryIdempotency.js';

describe('ReceiveStockModal Idempotency and Behavior', () => {
  const shopId = 'shop-111';
  const userId = 'user-222';
  const operationType = 'receive';

  const mockProducts = [
    { id: 'prod-1', name: 'Basmati Rice 5kg', sku: 'RICE-001' },
    { id: 'prod-2', name: 'Toor Dal 1kg', sku: 'DAL-001' },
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
    return render(<ReceiveStockModal {...defaults} {...props} />);
  }

  it('renders null when isOpen is false', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('wraps long pending product, batch, and idempotency values', () => {
    const longProductName = 'UnusuallyLongProductName'.repeat(8);
    const longBatchReference = 'BATCHREFERENCE'.repeat(10);
    const pendingKey = '550e8400-e29b-41d4-a716-446655440000';
    writePending(
      userId,
      shopId,
      operationType,
      pendingKey,
      {
        shop_id: shopId,
        product_id: 'prod-1',
        movement_type: 'stock_received',
        quantity_change: 10,
        batch_reference: longBatchReference,
        reason: 'Long value recovery test',
      },
    );

    renderModal({
      products: [{ ...mockProducts[0], name: longProductName }],
    });

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText(longProductName)).toHaveClass('break-words');
    expect(screen.getByText(longBatchReference)).toHaveClass('break-all');
    expect(screen.getByText(pendingKey)).toHaveClass('break-all');
  });

  it('validates required fields and form input constraints (requirement 13)', async () => {
    renderModal();

    // Submit empty form
    fireEvent.click(screen.getByTestId('submit-receive-stock'));

    expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('Quantity must be a positive number');
    expect(screen.getByTestId('error-batch-reference')).toHaveTextContent('Batch reference is required');

    // Negative quantity
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '-10' } });
    fireEvent.click(screen.getByTestId('submit-receive-stock'));
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('Quantity must be a positive number');

    // More than 3 decimals on quantity
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '10.1234' } });
    fireEvent.click(screen.getByTestId('submit-receive-stock'));
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('at most 3 decimal places');

    // Whitespace in batch reference
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: ' BATCH-1 ' } });
    fireEvent.click(screen.getByTestId('submit-receive-stock'));
    expect(screen.getByTestId('error-batch-reference')).toHaveTextContent('cannot have leading or trailing whitespace');
  });

  it('1, 2, 7: generates UUID v4 before POST, sends Idempotency-Key header, and clears pending on success', async () => {
    let keyInStorageDuringPost = null;
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementationOnce(async (url, payload, config) => {
      keyInStorageDuringPost = config?.headers?.['Idempotency-Key'];
      const stored = readPending(userId, shopId, operationType);
      expect(stored).not.toBeNull();
      expect(stored.key).toBe(keyInStorageDuringPost);
      return { data: { success: true, data: [{ id: 'mov-100' }] } };
    });

    const onSuccess = vi.fn();
    const onClose = vi.fn();
    renderModal({ onSuccess, onClose });

    fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '50' } });
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-2026-01' } });
    fireEvent.change(screen.getByTestId('receive-unit-cost-input'), { target: { value: '120.00' } });
    fireEvent.change(screen.getByTestId('receive-reason-input'), { target: { value: 'Initial restock' } });

    fireEvent.click(screen.getByTestId('submit-receive-stock'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    expect(keyInStorageDuringPost).toMatch(UUID_V4_REGEX);
    expect(onSuccess).toHaveBeenCalledWith([{ id: 'mov-100' }]);
    expect(onClose).toHaveBeenCalled();

    // On confirmed success, pending record was cleared from localStorage
    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('5 & 6: preserves pending operation in storage on network failure or HTTP 500', async () => {
    const error500 = new Error('Internal Server Error');
    error500.response = { status: 500, data: { error: { message: 'DB connection dead' } } };
    const postSpy = vi.spyOn(apiClient, 'post').mockRejectedValueOnce(error500);

    renderModal();

    fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '15' } });
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-RETRY-1' } });
    fireEvent.change(screen.getByTestId('receive-reason-input'), { target: { value: 'Fail test' } });

    fireEvent.click(screen.getByTestId('submit-receive-stock'));

    await waitFor(() => {
      expect(screen.getByTestId('receive-stock-error')).toHaveTextContent('DB connection dead');
    });

    // Pending record is preserved in localStorage
    const saved = readPending(userId, shopId, operationType);
    expect(saved).not.toBeNull();
    expect(saved.key).toMatch(UUID_V4_REGEX);
    expect(saved.payload.quantity_change).toBe(15);
    expect(saved.payload.batch_reference).toBe('BATCH-RETRY-1');
  });

  it('8 & 9: closing and reopening modal retains pending operation and displays recovery UI', async () => {
    // Stage an unresolved pending operation in storage
    const savedKey = '11111111-2222-4333-8444-555555555555';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'stock_received',
      quantity_change: 40,
      batch_reference: 'BATCH-PREV-01',
      unit_cost: 99,
      manufactured_on: null,
      expires_on: null,
      reason: 'Previous attempt reason',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    // Initial render
    const { unmount } = renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('Unresolved operation detected')).toBeInTheDocument();
    expect(screen.getByText('BATCH-PREV-01')).toBeInTheDocument();
    expect(screen.getByText(savedKey)).toBeInTheDocument();

    // Close / unmount modal
    unmount();

    // Reopen modal (simulate modal reopen / page reload)
    renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('BATCH-PREV-01')).toBeInTheDocument();
  });

  it('3: identical retry reuses the original idempotency key and exact payload', async () => {
    const savedKey = '22222222-3333-4444-9555-666666666666';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'stock_received',
      quantity_change: 25,
      batch_reference: 'BATCH-IDENTICAL',
      unit_cost: 100,
      manufactured_on: null,
      expires_on: null,
      reason: 'Exact same reason',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-identical' }] },
    });

    const onSuccess = vi.fn();
    renderModal({ onSuccess });

    // Fill form with IDENTICAL data
    fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '25' } });
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-IDENTICAL' } });
    fireEvent.change(screen.getByTestId('receive-unit-cost-input'), { target: { value: '100' } });
    fireEvent.change(screen.getByTestId('receive-reason-input'), { target: { value: 'Exact same reason' } });

    fireEvent.click(screen.getByTestId('submit-receive-stock'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    // Verified: original key reused, not a newly generated one
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      savedPayload,
      { headers: { 'Idempotency-Key': savedKey } }
    );
    expect(onSuccess).toHaveBeenCalled();
    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('4 & 12: changed payload is blocked while pending operation exists; retry saved operation never submits edited form values', async () => {
    const savedKey = '33333333-4444-4555-8666-777777777777';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'stock_received',
      quantity_change: 10,
      batch_reference: 'BATCH-SAVED-ORIG',
      unit_cost: null,
      manufactured_on: null,
      expires_on: null,
      reason: null,
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post');
    renderModal();

    // User fills out form with DIFFERENT values (e.g. quantity 99 instead of 10)
    fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-2' } });
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '99' } });
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-CHANGED' } });

    // Submit newly edited form
    fireEvent.click(screen.getByTestId('submit-receive-stock'));

    // Blocked: apiClient.post was NOT called
    expect(postSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Your current form differs from the saved operation/)).toBeInTheDocument();

    // Now user clicks "Retry saved operation"
    postSpy.mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-resolved' }] },
    });

    fireEvent.click(screen.getByTestId('retry-pending-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    // Crucial check: POST sent the SAVED payload (prod-1, qty 10, BATCH-SAVED-ORIG),
    // NEVER the edited form values (prod-2, qty 99, BATCH-CHANGED)!
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      savedPayload,
      { headers: { 'Idempotency-Key': savedKey } }
    );

    expect(readPending(userId, shopId, operationType)).toBeNull();
  });

  it('10: different users or shops do not see or share pending operations', () => {
    // Pending record for user-OTHER in shop-111
    writePending('user-OTHER', shopId, operationType, 'other-key', { test: 1 });
    // Pending record for user-222 in shop-OTHER
    writePending(userId, 'shop-OTHER', operationType, 'other-shop-key', { test: 2 });

    // Current user in current shop
    renderModal({ userId, shopId });

    // No pending banner should appear for this user/shop combination
    expect(screen.queryByTestId('pending-op-banner')).not.toBeInTheDocument();
  });

  it('11: rapid repeated clicks do not produce duplicate POST requests', async () => {
    let resolvePost;
    const delayedPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockReturnValueOnce(delayedPromise);

    renderModal();

    fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '30' } });
    fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-RAPID' } });

    const submitBtn = screen.getByTestId('submit-receive-stock');

    // Rapid double click
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(postSpy).toHaveBeenCalledTimes(1);

    // Resolve in-flight request
    resolvePost({ data: { success: true, data: [{ id: 'mov-done' }] } });
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });
  });
});
