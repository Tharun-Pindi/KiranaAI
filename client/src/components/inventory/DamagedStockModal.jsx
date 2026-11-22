import React, { useState, useMemo, useEffect } from 'react';
import { X, AlertCircle, AlertTriangle } from 'lucide-react';
import {
  submitWithIdempotency,
  retryPending,
  readPending,
  payloadsEqual,
} from '../../lib/inventoryIdempotency.js';

export default function DamagedStockModal({
  isOpen,
  onClose,
  shopId,
  userId,
  products = [],
  onSuccess,
}) {
  const [formData, setFormData] = useState({
    product_id: '',
    product_batch_id: '',
    quantity: '',
    reason: '',
  });

  const [formErrors, setFormErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);

  const [pendingOp, setPendingOp] = useState(null);
  const [blockedByPending, setBlockedByPending] = useState(false);

  const operationType = 'damaged';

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

  // Total available stock for this product
  const currentStock = selectedProduct ? (selectedProduct.sellableStock || 0) : 0;

  // Selected batch if chosen
  const selectedBatch = useMemo(() => {
    if (!formData.product_batch_id) return null;
    return availableBatches.find((b) => b.id === formData.product_batch_id) || null;
  }, [availableBatches, formData.product_batch_id]);

  // Calculate resulting stock preview
  const resultingStock = useMemo(() => {
    const qty = Number(formData.quantity) || 0;
    return Math.max(0, currentStock - qty);
  }, [currentStock, formData.quantity]);

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const updated = { ...prev, [name]: value };
      if (name === 'product_id') {
        updated.product_batch_id = '';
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

  const validate = () => {
    const errors = {};

    if (!formData.product_id) {
      errors.product_id = 'Please select a product';
    }

    const qtyNum = Number(formData.quantity);
    if (!formData.quantity || isNaN(qtyNum) || qtyNum <= 0) {
      errors.quantity = 'Damaged quantity must be a positive number';
    } else {
      const parts = formData.quantity.toString().split('.');
      if (parts[1] && parts[1].length > 3) {
        errors.quantity = 'Quantity supports at most 3 decimal places';
      } else if (qtyNum > currentStock) {
        errors.quantity = `Damaged quantity cannot exceed available stock (${currentStock})`;
      } else if (formData.product_batch_id) {
        const b = availableBatches.find((item) => item.id === formData.product_batch_id);
        if (b && qtyNum > (b.current_available_quantity || 0)) {
          errors.quantity = `Batch only has ${b.current_available_quantity} units available`;
        }
      }
    }

    const trimmedReason = formData.reason.trim();
    if (!trimmedReason) {
      errors.reason = 'Reason for damaged stock is required';
    } else if (trimmedReason.length > 2000) {
      errors.reason = 'Reason cannot exceed 2000 characters';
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
    const quantityChange = -Math.abs(qtyNumber);

    const payload = {
      shop_id: shopId,
      product_id: formData.product_id,
      movement_type: 'damaged_stock',
      quantity_change: quantityChange,
      reason: formData.reason.trim(),
    };

    if (formData.product_batch_id) {
      payload.product_batch_id = formData.product_batch_id;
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
    const msg = errorData?.message || err?.message || 'Failed to record damaged stock';

    if (status === 403) {
      setApiError('You do not have permission to record damaged stock (inventory.damage required).');
    } else if (status === 409) {
      setApiError(msg || 'Insufficient inventory for this deduction.');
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
    const msg = errorData?.message || err?.message || 'Failed to record damaged stock';

    if (status === 403) {
      setApiError('You do not have permission to record damaged stock (inventory.damage required).');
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
            <div>
              <p className="font-semibold mb-1">Storage Error / Corrupted Operation</p>
              <p className="text-red-800">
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

    return (
      <div
        className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2"
        role="alert"
        data-testid="pending-op-banner"
      >
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold mb-1">Unresolved operation detected</p>
            <p className="text-amber-800">
              A previous damaged stock record may already have been processed. Retrying with the
              same key is safe — the server will deduplicate it automatically.
            </p>
          </div>
        </div>
        <div className="bg-white rounded-lg border border-amber-200 p-3 space-y-1">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-secondary font-medium">Product:</span>
            <span className="min-w-0 break-words text-right font-semibold">{productName}</span>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-secondary font-medium">Quantity change:</span>
            <span className="font-bold text-red-600">{p?.quantity_change}</span>
          </div>
          {p?.product_batch_id && (
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-secondary font-medium">Batch ID:</span>
              <span className="min-w-0 break-all text-right font-mono text-xs">{p.product_batch_id}</span>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-secondary font-medium">Reason:</span>
            <span className="min-w-0 break-words text-right italic">{p?.reason}</span>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-secondary font-medium">Idempotency key:</span>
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
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="damaged-stock-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-lg overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-6 py-4 border-b border-border">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-danger text-red-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h2 id="damaged-stock-title" className="min-w-0 break-words text-base font-bold text-primary">
              Record Damaged Stock
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1 rounded-lg text-secondary hover:text-primary hover:bg-background transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Confirmation State */}
        {isConfirming ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-6 space-y-4">
            {/* Show pending banner even in confirmation state */}
            {pendingOp && renderPendingBanner()}

            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900">
              <h3 className="font-semibold text-sm mb-1">Confirm Damaged Stock Write-off</h3>
              <p className="text-xs text-red-700">
                This will deduct stock permanently and record an append-only audit entry.
              </p>
            </div>

            <div className="bg-background rounded-xl p-4 border border-border space-y-2.5 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-secondary font-medium">Product:</span>
                <span className="min-w-0 break-words text-right font-semibold text-primary">{selectedProduct?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary font-medium">Current Stock:</span>
                <span className="font-semibold text-primary">{currentStock}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary font-medium">Damaged Deduction:</span>
                <span className="font-bold text-red-600">-{formData.quantity}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-secondary font-medium">Target Batch:</span>
                <span className="min-w-0 break-all text-right font-medium text-primary">
                  {selectedBatch ? selectedBatch.batch_reference : 'Auto FEFO (Oldest active batch)'}
                </span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-sm">
                <span className="font-semibold text-primary">Resulting Stock:</span>
                <span className="font-bold text-primary" data-testid="confirm-damaged-resulting-stock">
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
                data-testid="damaged-stock-error"
              >
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span className="break-words">{apiError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-3 border-t border-border shrink-0">
              <button
                type="button"
                onClick={() => setIsConfirming(false)}
                disabled={isSubmitting}
                className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl border border-border text-primary hover:bg-background transition-colors"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmedSubmit}
                disabled={isSubmitting}
                className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl bg-red-600 text-white hover:bg-red-700 shadow-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                data-testid="confirm-damaged-stock-btn"
              >
                {isSubmitting ? (
                  <>
                    <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent"></span>
                    Recording...
                  </>
                ) : (
                  'Confirm Deduction'
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Main Input Form */
          <form onSubmit={handleInitialSubmit} className="min-h-0 flex-1 overflow-y-auto p-6 space-y-4">
            {/* Pending-op recovery banner */}
            {pendingOp && renderPendingBanner()}

            {apiError && (
              <div
                className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
                role="alert"
                data-testid="damaged-stock-error"
              >
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span className="break-words">{apiError}</span>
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
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.product_id ? 'border-red-400' : 'border-border'
                }`}
                data-testid="damaged-product-select"
              >
                <option value="">Select a product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.sku ? `(${p.sku})` : ''} — Stock: {p.sellableStock || 0}
                  </option>
                ))}
              </select>
              {formErrors.product_id && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-product-id">
                  {formErrors.product_id}
                </p>
              )}
            </div>

            {/* Current Stock Banner */}
            {selectedProduct && (
              <div className="bg-background rounded-xl p-3 border border-border flex items-center justify-between text-xs">
                <span className="text-secondary font-medium">Available Sellable Stock:</span>
                <span className="font-bold text-primary" data-testid="damaged-current-stock-display">
                  {currentStock} {selectedProduct.unit || 'units'}
                </span>
              </div>
            )}

            {/* Damaged Quantity */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Damaged Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="any"
                name="quantity"
                placeholder="e.g. 3"
                value={formData.quantity}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.quantity ? 'border-red-400' : 'border-border'
                }`}
                data-testid="damaged-quantity-input"
              />
              {formErrors.quantity && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-quantity">
                  {formErrors.quantity}
                </p>
              )}
            </div>

            {/* Resulting Stock Preview */}
            {selectedProduct && formData.quantity && !formErrors.quantity && (
              <div className="bg-danger/40 rounded-xl p-3 border border-red-200 flex items-center justify-between text-xs">
                <span className="text-red-900 font-medium">Resulting Stock Preview:</span>
                <span className="font-bold text-red-900" data-testid="damaged-resulting-preview">
                  {resultingStock} {selectedProduct.unit || 'units'}
                </span>
              </div>
            )}

            {/* Target Batch (Optional) */}
            {selectedProduct && (
              <div>
                <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                  Target Batch (Optional)
                </label>
                <select
                  name="product_batch_id"
                  value={formData.product_batch_id}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
                  data-testid="damaged-batch-select"
                >
                  <option value="">Auto FEFO allocation (Oldest active batch)</option>
                  {availableBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_reference} — Available: {b.current_available_quantity}{' '}
                      {b.expires_on ? `(Exp: ${b.expires_on})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Reason (Required) */}
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Reason for Damage / Write-off <span className="text-red-500">*</span>
              </label>
              <textarea
                name="reason"
                rows={2}
                placeholder="e.g. Water damage during rain, torn packaging"
                value={formData.reason}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.reason ? 'border-red-400' : 'border-border'
                }`}
                data-testid="damaged-reason-input"
              />
              {formErrors.reason && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-reason">
                  {formErrors.reason}
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-3 border-t border-border shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl border border-border text-primary hover:bg-background transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl bg-red-600 text-white hover:bg-red-700 shadow-sm transition-colors"
                data-testid="submit-damaged-stock"
              >
                Review Deduction
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
