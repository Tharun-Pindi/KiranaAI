import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import StockAdjustmentModal from './StockAdjustmentModal.jsx';
import apiClient from '../../lib/api.js';
import {
  readPending,
  writePending,
  _inFlight,
  UUID_V4_REGEX,
} from '../../lib/inventoryIdempotency.js';

describe('StockAdjustmentModal Idempotency and Behavior', () => {
  const shopId = 'shop-111';
  const userId = 'user-222';
  const operationType = 'adjustment';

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
      name: 'Toor Dal 1kg',
      sku: 'DAL-001',
      sellableStock: 10,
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
    return render(<StockAdjustmentModal {...defaults} {...props} />);
  }

  it('renders null when isOpen is false', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('uses responsive columns and keeps modal header and footers outside the scroll area', () => {
    const longProductName = 'VeryLongProductNameWithoutSpaces'.repeat(6);
    renderModal({
      products: [
        {
          id: 'prod-long',
          name: longProductName,
          sellableStock: 20,
          batches: [],
        },
      ],
    });

    const dialog = screen.getByRole('dialog');
    const modal = dialog.firstElementChild;
    expect(modal).toHaveClass('max-h-[90vh]', 'flex-col', 'overflow-hidden');
    expect(modal.firstElementChild).toContainElement(
      screen.getByRole('heading', { name: 'Manual Stock Adjustment' })
    );
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveClass('min-h-11', 'min-w-11');

    const form = screen.getByTestId('submit-adjust-stock').closest('form');
    const formContent = screen.getByTestId('adjustment-scroll-content');
    const formFooter = screen.getByTestId('adjustment-sticky-footer');
    expect(form).toHaveClass('min-h-0', 'flex-1', 'flex-col');
    expect(formContent).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto', 'overflow-x-hidden');
    expect(formContent.parentElement).toBe(form);
    expect(formFooter.parentElement).toBe(form);
    expect(formFooter).toHaveClass('shrink-0');

    const directionOptions = screen.getByTestId('adjustment-direction-options');
    expect(directionOptions).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    expect(screen.getByTestId('direction-increase')).toHaveClass('min-h-11');

    fireEvent.change(screen.getByTestId('adjust-product-select'), {
      target: { value: 'prod-long' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'New Batch' }));

    const newBatchFields = screen.getByTestId('new-batch-fields');
    expect(newBatchFields).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    expect(screen.getByRole('button', { name: 'New Batch' })).toHaveClass('min-h-11');

    fireEvent.change(screen.getByTestId('adjust-new-batch-input'), {
      target: { value: 'BATCH-RESPONSIVE' },
    });
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), {
      target: { value: 'Responsive layout test' },
    });
    fireEvent.click(screen.getByTestId('submit-adjust-stock'));

    expect(screen.getByText('Confirm Stock Adjustment')).toBeInTheDocument();
    expect(screen.getByText(longProductName)).toHaveClass('break-words');

    const confirmationContent = screen.getByTestId('adjustment-scroll-content');
    const confirmationFooter = screen.getByTestId('adjustment-sticky-footer');
    expect(confirmationContent.parentElement).toBe(confirmationFooter.parentElement);
    expect(confirmationContent).not.toContainElement(confirmationFooter);
    expect(screen.getByTestId('confirm-adjust-stock-btn')).toHaveClass('min-h-11');
  });

  it('validates required fields, direction rules, and reason (requirement 13)', () => {
    renderModal();

    // Submit empty
    fireEvent.click(screen.getByTestId('submit-adjust-stock'));
    expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('Adjustment quantity must be a positive number');
    expect(screen.getByTestId('error-reason')).toHaveTextContent('Reason for stock adjustment is required');

    // Select product and switch to decrease exceeding available stock (30 > 20)
    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.click(screen.getByTestId('direction-decrease'));
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '30' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Count error' } });

    fireEvent.click(screen.getByTestId('submit-adjust-stock'));
    expect(screen.getByTestId('error-quantity')).toHaveTextContent('Batch only has 12 available units');
  });

  it('1, 2, 7: submits INCREASE with new batch, generates UUID v4, sends header, and clears on success', async () => {
    let keyInStorageDuringPost = null;
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementationOnce(async (url, payload, config) => {
      keyInStorageDuringPost = config?.headers?.['Idempotency-Key'];
      const stored = readPending(userId, shopId, operationType);
      expect(stored).not.toBeNull();
      expect(stored.key).toBe(keyInStorageDuringPost);
      return { data: { success: true, data: [{ id: 'mov-adj-inc' }] } };
    });

    const onSuccess = vi.fn();
    const onClose = vi.fn();
    renderModal({ onSuccess, onClose });

    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '10' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Found surplus batch' } });

    // Choose New Batch
    fireEvent.click(screen.getByRole('button', { name: 'New Batch' }));
    fireEvent.change(screen.getByTestId('adjust-new-batch-input'), { target: { value: 'BATCH-SURPLUS-01' } });

    // Review adjustment
    fireEvent.click(screen.getByTestId('submit-adjust-stock'));

    expect(screen.getByText('Confirm Stock Adjustment')).toBeInTheDocument();
    expect(screen.getByTestId('confirm-resulting-stock')).toHaveTextContent('30');

    // Confirm & Apply
    fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    expect(keyInStorageDuringPost).toMatch(UUID_V4_REGEX);
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      {
        shop_id: shopId,
        product_id: 'prod-1',
        movement_type: 'manual_adjustment',
        quantity_change: 10,
        batch_reference: 'BATCH-SURPLUS-01',
        reason: 'Found surplus batch',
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

  it('submits DECREASE with negative quantity payload and idempotency header', async () => {
    let sentKey = null;
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementationOnce(async (url, payload, config) => {
      sentKey = config?.headers?.['Idempotency-Key'];
      return { data: { success: true, data: [{ id: 'mov-adj-dec' }] } };
    });

    renderModal();

    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.click(screen.getByTestId('direction-decrease'));
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Reconciliation write-off' } });

    fireEvent.click(screen.getByTestId('submit-adjust-stock'));
    expect(screen.getByTestId('confirm-resulting-stock')).toHaveTextContent('15');

    fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    expect(sentKey).toMatch(UUID_V4_REGEX);
    expect(postSpy).toHaveBeenCalledWith(
      '/inventory/movements',
      {
        shop_id: shopId,
        product_id: 'prod-1',
        movement_type: 'manual_adjustment',
        quantity_change: -5,
        product_batch_id: 'b-1',
        reason: 'Reconciliation write-off',
      },
      {
        headers: {
          'Idempotency-Key': sentKey,
        },
      }
    );
  });

  it('5 & 6: preserves pending operation in storage on HTTP 500 or network error', async () => {
    const error500 = new Error('Lock timeout');
    error500.response = { status: 500, data: { error: { message: 'Lock timeout' } } };
    vi.spyOn(apiClient, 'post').mockRejectedValueOnce(error500);

    renderModal();

    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Audit discrepancy' } });

    fireEvent.click(screen.getByTestId('submit-adjust-stock'));
    fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('adjust-stock-error')).toHaveTextContent('Lock timeout');
    });

    const saved = readPending(userId, shopId, operationType);
    expect(saved).not.toBeNull();
    expect(saved.key).toMatch(UUID_V4_REGEX);
    expect(saved.payload.quantity_change).toBe(2);
  });

  it('8 & 9: closing and reopening retains pending operation and shows recovery banner with saved details', () => {
    const savedKey = '77777777-8888-4999-8000-111111111111';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'manual_adjustment',
      quantity_change: 7,
      product_batch_id: 'b-1',
      reason: 'Physical inventory audit',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const { unmount } = renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('Increase')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText(savedKey)).toBeInTheDocument();

    unmount();

    // Reopen modal
    renderModal();

    expect(screen.getByTestId('pending-op-banner')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('3: identical retry reuses original key and exact adjustment payload', async () => {
    const savedKey = '88888888-9999-4000-8111-222222222222';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'manual_adjustment',
      quantity_change: 3,
      product_batch_id: 'b-1',
      reason: 'Audit correction',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-adj-retried' }] },
    });

    renderModal();

    // Fill form with IDENTICAL data
    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Audit correction' } });

    fireEvent.click(screen.getByTestId('submit-adjust-stock'));
    fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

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

  it('4 & 12: changed payload is blocked while pending operation exists; retry saved operation submits exact saved payload', async () => {
    const savedKey = '99999999-0000-4111-8222-333333333333';
    const savedPayload = {
      shop_id: shopId,
      product_id: 'prod-1',
      movement_type: 'manual_adjustment',
      quantity_change: 5,
      product_batch_id: 'b-1',
      reason: 'Original adjustment count',
    };
    writePending(userId, shopId, operationType, savedKey, savedPayload);

    const postSpy = vi.spyOn(apiClient, 'post');
    renderModal();

    // Form edited with different values (decrease instead of increase, qty 4)
    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.click(screen.getByTestId('direction-decrease'));
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '4' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Different reason' } });

    // Review adjustment
    fireEvent.click(screen.getByTestId('submit-adjust-stock'));

    // Blocked from proceeding to confirmation or submission
    expect(postSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Your current form differs from the saved operation/)).toBeInTheDocument();

    // Retry saved operation
    postSpy.mockResolvedValueOnce({
      data: { success: true, data: [{ id: 'mov-adj-retry-success' }] },
    });

    fireEvent.click(screen.getByTestId('retry-pending-btn'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    // Verified: sent SAVED payload (increase 5, prod-1, b-1), NOT edited decrease 4!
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

    fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
    fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Rapid test' } });

    fireEvent.click(screen.getByTestId('submit-adjust-stock'));

    const confirmBtn = screen.getByTestId('confirm-adjust-stock-btn');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(postSpy).toHaveBeenCalledTimes(1);

    resolvePost({ data: { success: true, data: [{ id: 'mov-done' }] } });
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
  });
});
