import React, { useState, useMemo, useEffect } from 'react';
import { X, AlertCircle, SlidersHorizontal, ArrowUpRight, ArrowDownRight, AlertTriangle } from 'lucide-react';
import {
  submitWithIdempotency,
  retryPending,
  readPending,
  payloadsEqual,
} from '../../lib/inventoryIdempotency.js';

export default function StockAdjustmentModal({
  isOpen,
  onClose,
  shopId,
  userId,
  products = [],
  onSuccess,
}) {
  const [formData, setFormData] = useState({
    product_id: '',
    direction: 'INCREASE', // 'INCREASE' | 'DECREASE'
    target_type: 'EXISTING_BATCH', // 'EXISTING_BATCH' | 'NEW_BATCH' (only for INCREASE)
    product_batch_id: '',
    batch_reference: '',
    unit_cost: '',
    manufactured_on: '',
    expires_on: '',
    quantity: '',
    reason: '',
  });

  const [formErrors, setFormErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);

  const [pendingOp, setPendingOp] = useState(null);
  const [blockedByPending, setBlockedByPending] = useState(false);

  const operationType = 'adjustment';

  // On open, read any saved pending operation
  useEffect(() => {
    if (isOpen && userId && shopId) {
      const saved = readPending(userId, shopId, operationType);
      setPendingOp(saved);
      setBlockedByPending(false);
      setApiError(null);
    }
  }, [isOpen, userId, shopId]);

  // Find currently selected product
  const selectedProduct = useMemo(() => {
    return products.find((p) => p.id === formData.product_id) || null;
  }, [products, formData.product_id]);

  // Product's batches
  const availableBatches = useMemo(() => {
    if (!selectedProduct?.batches) return [];
    return selectedProduct.batches;
  }, [selectedProduct]);

  // Current stock
  const currentStock = selectedProduct ? (selectedProduct.sellableStock || 0) : 0;

  // Selected batch if any
  const selectedBatch = useMemo(() => {
    if (!formData.product_batch_id) return null;
    return availableBatches.find((b) => b.id === formData.product_batch_id) || null;
  }, [availableBatches, formData.product_batch_id]);

  // Calculate resulting stock preview
  const resultingStock = useMemo(() => {
    const qty = Number(formData.quantity) || 0;
    if (formData.direction === 'INCREASE') {
      return currentStock + qty;
    } else {
      return Math.max(0, currentStock - qty);
    }
  }, [currentStock, formData.quantity, formData.direction]);

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const updated = { ...prev, [name]: value };
      // When product changes, reset batch selection
      if (name === 'product_id') {
        const prod = products.find((p) => p.id === value);
        const firstBatch = prod?.batches?.[0]?.id || '';
        updated.product_batch_id = firstBatch;
      }
      return updated;
    });

    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (apiError) setApiError(null);
    setIsConfirming(false);
    setBlockedByPending(false);
  };

  const handleDirectionChange = (dir) => {
    setFormData((prev) => ({
      ...prev,
      direction: dir,
      target_type: 'EXISTING_BATCH',
    }));
    setFormErrors({});
    setApiError(null);
    setIsConfirming(false);
    setBlockedByPending(false);
  };

  const validate = () => {
    const errors = {};

    if (!formData.product_id) {
      errors.product_id = 'Please select a product';
    }

    const qtyNum = Number(formData.quantity);
    if (!formData.quantity || isNaN(qtyNum) || qtyNum <= 0) {
      errors.quantity = 'Adjustment quantity must be a positive number';
    } else {
      const parts = formData.quantity.toString().split('.');
      if (parts[1] && parts[1].length > 3) {
        errors.quantity = 'Quantity supports at most 3 decimal places';
      }
    }

    // Reason is required
    const trimmedReason = formData.reason.trim();
    if (!trimmedReason) {
      errors.reason = 'Reason for stock adjustment is required';
    } else if (trimmedReason.length > 2000) {
      errors.reason = 'Reason cannot exceed 2000 characters';
    }

    // Direction specific validation
    if (formData.direction === 'DECREASE') {
      if (qtyNum > currentStock) {
        errors.quantity = `Cannot decrease by ${qtyNum}; only ${currentStock} units available`;
      }
      if (formData.product_batch_id) {
        const b = availableBatches.find((item) => item.id === formData.product_batch_id);
        if (b && qtyNum > (b.current_available_quantity || 0)) {
          errors.quantity = `Batch only has ${b.current_available_quantity} available units`;
        }
      }
    } else {
      // INCREASE direction
      if (formData.target_type === 'NEW_BATCH') {
        const trimmedBatch = formData.batch_reference.trim();
        if (!trimmedBatch) {
          errors.batch_reference = 'Batch reference is required for a new batch';
        } else if (trimmedBatch.length > 120) {
          errors.batch_reference = 'Batch reference cannot exceed 120 characters';
        } else if (formData.batch_reference !== trimmedBatch) {
          errors.batch_reference = 'Batch reference cannot have leading or trailing whitespace';
        }

        if (formData.unit_cost !== '' && formData.unit_cost !== null) {
          const costNum = Number(formData.unit_cost);
          if (isNaN(costNum) || costNum < 0) {
            errors.unit_cost = 'Unit cost must be non-negative';
          } else {
            const costParts = formData.unit_cost.toString().split('.');
            if (costParts[1] && costParts[1].length > 2) {
              errors.unit_cost = 'Unit cost supports at most 2 decimal places';
            }
          }
        }

        if (
          formData.manufactured_on &&
          formData.expires_on &&
          formData.manufactured_on > formData.expires_on
        ) {
          errors.expires_on = 'Expiry date cannot precede manufacturing date';
        }
      } else {
        // Adding to existing batch
        if (availableBatches.length > 0 && !formData.product_batch_id) {
          errors.product_batch_id = 'Please select an existing batch or choose "New Batch"';
        }
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleInitialSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (pendingOp && !pendingOp.malformed && !payloadsEqual(pendingOp.payload, buildPayload())) {
      setBlockedByPending(true);
      return;
    }
    setIsConfirming(true);
  };

  const buildPayload = () => {
    const qtyNumber = Number(formData.quantity);
    const quantityChange = formData.direction === 'INCREASE' ? qtyNumber : -qtyNumber;

    const payload = {
      shop_id: shopId,
      product_id: formData.product_id,
      movement_type: 'manual_adjustment',
      quantity_change: quantityChange,
      reason: formData.reason.trim(),
    };

    if (formData.direction === 'INCREASE') {
      if (formData.target_type === 'NEW_BATCH') {
        payload.batch_reference = formData.batch_reference.trim();
        if (formData.unit_cost !== '' && formData.unit_cost !== null) {
          payload.unit_cost = Number(formData.unit_cost);
        }
        if (formData.manufactured_on) payload.manufactured_on = formData.manufactured_on;
        if (formData.expires_on) payload.expires_on = formData.expires_on;
      } else if (formData.product_batch_id) {
        payload.product_batch_id = formData.product_batch_id;
      }
    } else {
      // DECREASE: targeted batch optional
      if (formData.product_batch_id) {
        payload.product_batch_id = formData.product_batch_id;
      }
    }

    return payload;
  };

  const handleConfirmedSubmit = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setApiError(null);
    setBlockedByPending(false);

    const payload = buildPayload();

    const result = await submitWithIdempotency({
      userId,
      shopId,
      operationType,
      payload,
    });

    setIsSubmitting(false);

    if (result.status === 'success') {
      setPendingOp(null);
      if (onSuccess) onSuccess(result.data);
      onClose();
      return;
    }

    if (result.status === 'blocked') {
      setPendingOp(result.pending);
      setBlockedByPending(true);
      setIsConfirming(false);
      return;
    }

    // Error
    const err = result.error;
    const status = err?.response?.status;
    const errorData = err?.response?.data?.error;
    const msg = errorData?.message || err?.message || 'Failed to record stock adjustment';

    if (status === 403) {
      setApiError('You do not have permission to adjust stock (inventory.adjust required).');
    } else if (status === 409) {
      setApiError(msg || 'Insufficient inventory for this adjustment.');
    } else if (status === 404) {
      setApiError('Product or batch not found.');
    } else {
      setApiError(msg);
    }
    setIsConfirming(false);

    const saved = readPending(userId, shopId, operationType);
    setPendingOp(saved);
  };

  /** Retry the exact saved pending payload (recovery UI action). */
  const handleRetryPending = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setApiError(null);

    const result = await retryPending({ userId, shopId, operationType });
    setIsSubmitting(false);

    if (result.status === 'success') {
      setPendingOp(null);
      setBlockedByPending(false);
      if (onSuccess) onSuccess(result.data);
      onClose();
      return;
    }

    const err = result.error;
    const status = err?.response?.status;
    const errorData = err?.response?.data?.error;
    const msg = errorData?.message || err?.message || 'Failed to record stock adjustment';

    if (status === 403) {
      setApiError('You do not have permission to adjust stock (inventory.adjust required).');
    } else {
      setApiError(msg);
    }

    const saved = readPending(userId, shopId, operationType);
    setPendingOp(saved);
  };

  const renderPendingBanner = () => {
    if (!pendingOp) return null;

    if (pendingOp.malformed || pendingOp.inaccessible) {
      return (
        <div
          className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs space-y-2"
          role="alert"
          data-testid="pending-op-banner"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold mb-1">Storage Error / Corrupted Operation</p>
              <p className="break-words text-red-800">
                A corrupted or inaccessible pending operation record was detected in browser storage.
                To prevent accidental duplicate stock movements or data loss, new submissions are blocked.
              </p>
            </div>
          </div>
        </div>
      );
    }

    const p = pendingOp.payload;
    const productName = products.find((pr) => pr.id === p?.product_id)?.name || p?.product_id;
    const direction = (p?.quantity_change ?? 0) >= 0 ? 'Increase' : 'Decrease';

    return (
      <div
        className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2"
        role="alert"
        data-testid="pending-op-banner"
      >
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold mb-1">Unresolved operation detected</p>
            <p className="break-words text-amber-800">
              A previous stock adjustment may already have been processed. Retrying with the same
              key is safe — the server will deduplicate it automatically.
            </p>
          </div>
        </div>
        <div className="min-w-0 space-y-1 rounded-lg border border-amber-200 bg-white p-3">
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
            <span className="shrink-0 font-medium text-secondary">Product:</span>
            <span className="min-w-0 break-words text-right font-semibold">{productName}</span>
          </div>
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
            <span className="shrink-0 font-medium text-secondary">Direction:</span>
            <span className={`min-w-0 break-words text-right font-bold ${direction === 'Increase' ? 'text-accent' : 'text-red-600'}`}>
              {direction}
            </span>
          </div>
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
            <span className="shrink-0 font-medium text-secondary">Quantity change:</span>
            <span className="min-w-0 break-words text-right font-semibold">{p?.quantity_change}</span>
          </div>
          {p?.batch_reference && (
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
              <span className="shrink-0 font-medium text-secondary">New Batch:</span>
              <span className="min-w-0 break-words text-right font-semibold">{p.batch_reference}</span>
            </div>
          )}
          {p?.product_batch_id && (
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
              <span className="shrink-0 font-medium text-secondary">Batch ID:</span>
              <span className="min-w-0 break-all text-right font-mono text-xs">{p.product_batch_id}</span>
            </div>
          )}
          {p?.unit_cost !== null && p?.unit_cost !== undefined && (
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
              <span className="shrink-0 font-medium text-secondary">Unit Cost:</span>
              <span className="min-w-0 break-words text-right">₹{p.unit_cost}</span>
            </div>
          )}
          {p?.expires_on && (
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
              <span className="shrink-0 font-medium text-secondary">Expiry:</span>
              <span className="min-w-0 break-words text-right">{p.expires_on}</span>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
            <span className="shrink-0 font-medium text-secondary">Reason:</span>
            <span className="min-w-0 break-words text-right italic">{p?.reason}</span>
          </div>
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
            <span className="shrink-0 font-medium text-secondary">Idempotency key:</span>
            <span className="min-w-0 break-all text-right font-mono text-xs text-secondary">{pendingOp.key}</span>
          </div>
        </div>
        {blockedByPending && (
          <p className="text-amber-800 font-medium">
            Your current form differs from the saved operation. Please retry the saved operation
            first.
          </p>
        )}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={handleRetryPending}
            disabled={isSubmitting}
            className="min-h-11 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            data-testid="retry-pending-btn"
          >
            {isSubmitting ? 'Retrying...' : 'Retry saved operation'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-stock-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-softBlue text-blue-700">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <h2 id="adjust-stock-title" className="min-w-0 break-words text-base font-bold text-primary">
              Manual Stock Adjustment
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-background hover:text-primary"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Confirmation State */}
        {isConfirming ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6"
              data-testid="adjustment-scroll-content"
            >
            {/* Show pending banner even in confirmation state */}
            {pendingOp && renderPendingBanner()}

            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <h3 className="font-semibold text-sm mb-1">Confirm Stock Adjustment</h3>
              <p className="text-xs text-amber-800">
                Please verify the adjustment details. This will record an append-only inventory movement audit entry.
              </p>
            </div>

            <div className="min-w-0 space-y-2.5 rounded-xl border border-border bg-background p-4 text-xs">
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <span className="text-secondary font-medium">Product:</span>
                <span className="min-w-0 break-words text-right font-semibold text-primary">{selectedProduct?.name}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <span className="text-secondary font-medium">Adjustment Type:</span>
                <span
                  className={`min-w-0 break-words text-right font-bold ${
                    formData.direction === 'INCREASE' ? 'text-accent' : 'text-red-600'
                  }`}
                >
                  {formData.direction === 'INCREASE' ? '+ Increase Stock' : '- Decrease Stock'}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <span className="text-secondary font-medium">Current Stock:</span>
                <span className="font-semibold text-primary">{currentStock}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <span className="text-secondary font-medium">Adjustment Quantity:</span>
                <span className="font-bold text-primary">{formData.quantity}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-sm">
                <span className="font-semibold text-primary">Resulting Stock:</span>
                <span
                  className={`font-bold ${
                    resultingStock <= (selectedProduct?.min_stock_level || 0)
                      ? 'text-amber-700'
                      : 'text-accent'
                  }`}
                  data-testid="confirm-resulting-stock"
                >
                  {resultingStock}
                </span>
              </div>
              <div className="border-t border-border pt-2">
                <span className="text-secondary font-medium block mb-1">Reason:</span>
                <span className="break-words text-primary italic">"{formData.reason}"</span>
              </div>
            </div>

            {apiError && (
              <div
                className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
                role="alert"
                data-testid="adjust-stock-error"
              >
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{apiError}</span>
              </div>
            )}
            </div>
            <div
              className="flex shrink-0 flex-col gap-2 border-t border-border p-4 pt-3 sm:flex-row sm:justify-end sm:gap-3 sm:p-6 sm:pt-3"
              data-testid="adjustment-sticky-footer"
            >
              <button
                type="button"
                onClick={() => setIsConfirming(false)}
                disabled={isSubmitting}
                className="min-h-11 w-full rounded-xl border border-border px-4 py-2 text-xs font-medium text-primary transition-colors hover:bg-background sm:w-auto"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmedSubmit}
                disabled={isSubmitting}
                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-accent/95 disabled:opacity-50 sm:w-auto"
                data-testid="confirm-adjust-stock-btn"
              >
                {isSubmitting ? (
                  <>
                    <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent"></span>
                    Adjusting...
                  </>
                ) : (
                  'Confirm & Apply'
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Main Input Form */
          <form onSubmit={handleInitialSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6"
              data-testid="adjustment-scroll-content"
            >
            {/* Pending-op recovery banner */}
            {pendingOp && renderPendingBanner()}

            {apiError && (
              <div
                className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
                role="alert"
                data-testid="adjust-stock-error"
              >
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{apiError}</span>
              </div>
            )}

            {/* Product selection */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Product <span className="text-red-500">*</span>
              </label>
              <select
                name="product_id"
                value={formData.product_id}
                onChange={handleInputChange}
                className={`w-full min-w-0 rounded-xl border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.product_id ? 'border-red-400' : 'border-border'
                }`}
                data-testid="adjust-product-select"
              >
                <option value="">Select a product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.sku ? `(${p.sku})` : ''}
                  </option>
                ))}
              </select>
              {formErrors.product_id && (
                <p className="mt-1 break-words text-xs text-red-600" data-testid="error-product-id">
                  {formErrors.product_id}
                </p>
              )}
            </div>

            {/* Current Stock Banner */}
            {selectedProduct && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border bg-background p-3 text-xs">
                <span className="text-secondary font-medium">Current Available Stock:</span>
                <span className="min-w-0 break-words text-right font-bold text-primary" data-testid="current-stock-display">
                  {currentStock} {selectedProduct.unit || 'units'}
                </span>
              </div>
            )}

            {/* Adjustment Direction */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Adjustment Direction <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="adjustment-direction-options">
                <button
                  type="button"
                  onClick={() => handleDirectionChange('INCREASE')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                    formData.direction === 'INCREASE'
                      ? 'bg-softGreen text-accent border-accent/40 shadow-xs'
                      : 'bg-background text-secondary border-border hover:bg-background/80'
                  }`}
                  data-testid="direction-increase"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  Increase (+)
                </button>
                <button
                  type="button"
                  onClick={() => handleDirectionChange('DECREASE')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                    formData.direction === 'DECREASE'
                      ? 'bg-danger text-red-700 border-red-300 shadow-xs'
                      : 'bg-background text-secondary border-border hover:bg-background/80'
                  }`}
                  data-testid="direction-decrease"
                >
                  <ArrowDownRight className="w-4 h-4" />
                  Decrease (-)
                </button>
              </div>
            </div>

            {/* Quantity */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="any"
                name="quantity"
                placeholder="e.g. 5"
                value={formData.quantity}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.quantity ? 'border-red-400' : 'border-border'
                }`}
                data-testid="adjust-quantity-input"
              />
              {formErrors.quantity && (
                <p className="mt-1 break-words text-xs text-red-600" data-testid="error-quantity">
                  {formErrors.quantity}
                </p>
              )}
            </div>

            {/* Resulting Stock Preview */}
            {selectedProduct && formData.quantity && !formErrors.quantity && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-blue-100 bg-softBlue/40 p-3 text-xs">
                <span className="text-blue-900 font-medium">Resulting Stock Preview:</span>
                <span className="min-w-0 break-words text-right font-bold text-blue-900" data-testid="resulting-stock-preview">
                  {resultingStock} {selectedProduct.unit || 'units'}
                </span>
              </div>
            )}

            {/* Batch Selection / Option */}
            {selectedProduct && (
              <div>
                <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                  Target Batch {formData.direction === 'DECREASE' ? '(Optional - FEFO default)' : ''}
                </label>

                {formData.direction === 'INCREASE' && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, target_type: 'EXISTING_BATCH' }))}
                      disabled={availableBatches.length === 0}
                      className={`min-h-11 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium ${
                        formData.target_type === 'EXISTING_BATCH'
                          ? 'bg-softGreen text-accent border-accent/40'
                          : 'bg-background text-secondary border-border'
                      } ${availableBatches.length === 0 ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      Existing Batch
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, target_type: 'NEW_BATCH' }))}
                      className={`min-h-11 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium ${
                        formData.target_type === 'NEW_BATCH'
                          ? 'bg-softGreen text-accent border-accent/40'
                          : 'bg-background text-secondary border-border'
                      }`}
                    >
                      New Batch
                    </button>
                  </div>
                )}

                {/* Existing Batch Dropdown */}
                {(formData.direction === 'DECREASE' || formData.target_type === 'EXISTING_BATCH') && (
                  <div>
                    <select
                      name="product_batch_id"
                      value={formData.product_batch_id}
                      onChange={handleInputChange}
                      className="w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                      data-testid="adjust-batch-select"
                    >
                      {formData.direction === 'DECREASE' && (
                        <option value="">Auto FEFO allocation (Oldest active batch)</option>
                      )}
                      {availableBatches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.batch_reference} — Available: {b.current_available_quantity}{' '}
                          {b.expires_on ? `(Exp: ${b.expires_on})` : ''}
                        </option>
                      ))}
                    </select>
                    {formErrors.product_batch_id && (
                      <p className="mt-1 break-words text-xs text-red-600" data-testid="error-batch-id">
                        {formErrors.product_batch_id}
                      </p>
                    )}
                  </div>
                )}

                {/* New Batch Fields for INCREASE */}
                {formData.direction === 'INCREASE' && formData.target_type === 'NEW_BATCH' && (
                  <div className="space-y-3 pt-2">
                    <div>
                      <input
                        type="text"
                        name="batch_reference"
                        placeholder="New Batch Reference *"
                        value={formData.batch_reference}
                        onChange={handleInputChange}
                        className={`w-full min-w-0 rounded-xl border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent ${
                          formErrors.batch_reference ? 'border-red-400' : 'border-border'
                        }`}
                        data-testid="adjust-new-batch-input"
                      />
                      {formErrors.batch_reference && (
                        <p className="mt-1 break-words text-xs text-red-600" data-testid="error-batch-reference">
                          {formErrors.batch_reference}
                        </p>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="new-batch-fields">
                      <input
                        type="date"
                        name="expires_on"
                        value={formData.expires_on}
                        onChange={handleInputChange}
                        className="w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                        title="Expiry Date"
                      />
                      <input
                        type="number"
                        step="any"
                        name="unit_cost"
                        placeholder="Unit Cost ₹"
                        value={formData.unit_cost}
                        onChange={handleInputChange}
                        className="w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reason (Required) */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Reason for Adjustment <span className="text-red-500">*</span>
              </label>
              <textarea
                name="reason"
                rows={2}
                placeholder="e.g. Physical inventory count correction"
                value={formData.reason}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.reason ? 'border-red-400' : 'border-border'
                }`}
                data-testid="adjust-reason-input"
              />
              {formErrors.reason && (
                <p className="mt-1 break-words text-xs text-red-600" data-testid="error-reason">
                  {formErrors.reason}
                </p>
              )}
            </div>

            </div>
            {/* Actions */}
            <div
              className="flex shrink-0 flex-col gap-2 border-t border-border p-4 pt-3 sm:flex-row sm:justify-end sm:gap-3 sm:p-6 sm:pt-3"
              data-testid="adjustment-sticky-footer"
            >
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 w-full rounded-xl border border-border px-4 py-2 text-xs font-medium text-primary transition-colors hover:bg-background sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-11 w-full rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-accent/95 sm:w-auto"
                data-testid="submit-adjust-stock"
              >
                Review Adjustment
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
