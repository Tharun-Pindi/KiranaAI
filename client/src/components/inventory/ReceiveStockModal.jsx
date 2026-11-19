import React, { useState } from 'react';
import { X, AlertCircle, PackagePlus } from 'lucide-react';
import apiClient from '../../lib/api.js';

export default function ReceiveStockModal({
  isOpen,
  onClose,
  shopId,
  products = [],
  onSuccess,
}) {
  const [formData, setFormData] = useState({
    product_id: '',
    quantity: '',
    batch_reference: '',
    unit_cost: '',
    manufactured_on: '',
    expires_on: '',
    reason: '',
  });

  const [formErrors, setFormErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    // Clear specific error on change
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (apiError) {
      setApiError(null);
    }
  };

  const validate = () => {
    const errors = {};

    // Product
    if (!formData.product_id) {
      errors.product_id = 'Please select a product';
    }

    // Quantity: positive number, max 3 decimals
    const qtyNum = Number(formData.quantity);
    if (!formData.quantity || isNaN(qtyNum) || qtyNum <= 0) {
      errors.quantity = 'Quantity must be a positive number';
    } else {
      const parts = formData.quantity.toString().split('.');
      if (parts[1] && parts[1].length > 3) {
        errors.quantity = 'Quantity supports at most 3 decimal places';
      }
    }

    // Batch Reference: trimmed, 1-120 chars
    const trimmedBatch = formData.batch_reference.trim();
    if (!trimmedBatch) {
      errors.batch_reference = 'Batch reference is required';
    } else if (trimmedBatch.length > 120) {
      errors.batch_reference = 'Batch reference cannot exceed 120 characters';
    } else if (formData.batch_reference !== trimmedBatch) {
      errors.batch_reference = 'Batch reference cannot have leading or trailing whitespace';
    }

    // Unit purchase cost (optional, but if provided must be non-negative, max 2 decimals)
    if (formData.unit_cost !== '' && formData.unit_cost !== null) {
      const costNum = Number(formData.unit_cost);
      if (isNaN(costNum) || costNum < 0) {
        errors.unit_cost = 'Unit cost must be a non-negative number';
      } else {
        const costParts = formData.unit_cost.toString().split('.');
        if (costParts[1] && costParts[1].length > 2) {
          errors.unit_cost = 'Unit cost supports at most 2 decimal places';
        }
      }
    }

    // Dates validation
    if (formData.manufactured_on && !/^\d{4}-\d{2}-\d{2}$/.test(formData.manufactured_on)) {
      errors.manufactured_on = 'Manufacturing date must be YYYY-MM-DD';
    }
    if (formData.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(formData.expires_on)) {
      errors.expires_on = 'Expiry date must be YYYY-MM-DD';
    }
    if (
      formData.manufactured_on &&
      formData.expires_on &&
      formData.manufactured_on > formData.expires_on
    ) {
      errors.expires_on = 'Expiry date cannot precede manufacturing date';
    }

    // Reason validation
    if (formData.reason && formData.reason.length > 2000) {
      errors.reason = 'Reason cannot exceed 2000 characters';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    setApiError(null);

    const payload = {
      shop_id: shopId,
      product_id: formData.product_id,
      movement_type: 'stock_received',
      quantity_change: Number(formData.quantity),
      batch_reference: formData.batch_reference.trim(),
      unit_cost:
        formData.unit_cost !== '' && formData.unit_cost !== null
          ? Number(formData.unit_cost)
          : null,
      manufactured_on: formData.manufactured_on || null,
      expires_on: formData.expires_on || null,
      reason: formData.reason.trim() || null,
    };

    try {
      const response = await apiClient.post('/inventory/movements', payload);
      if (response.data?.success) {
        if (onSuccess) {
          onSuccess(response.data.data);
        }
        onClose();
      } else {
        setApiError('Failed to record stock receipt');
      }
    } catch (err) {
      const status = err?.response?.status;
      const errorData = err?.response?.data?.error;
      const msg = errorData?.message || err?.message || 'Failed to record stock receipt';

      if (status === 403) {
        setApiError('You are not authorized to receive stock for this shop.');
      } else if (status === 400) {
        setApiError(msg || 'Invalid stock movement details.');
      } else if (status === 409) {
        setApiError(msg || 'A conflict occurred while recording this batch.');
      } else {
        setApiError(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receive-stock-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-lg overflow-hidden my-8">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-softGreen text-accent flex items-center justify-center">
              <PackagePlus className="w-4 h-4" />
            </div>
            <h2 id="receive-stock-title" className="text-base font-bold text-primary">
              Receive Stock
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {apiError && (
            <div
              className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
              role="alert"
              data-testid="receive-stock-error"
            >
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
              <span>{apiError}</span>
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
              data-testid="receive-product-select"
            >
              <option value="">Select a product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.sku ? `(${p.sku})` : ''}
                </option>
              ))}
            </select>
            {formErrors.product_id && (
              <p className="text-xs text-red-600 mt-1" data-testid="error-product-id">
                {formErrors.product_id}
              </p>
            )}
          </div>

          {/* Quantity & Unit Cost */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="any"
                name="quantity"
                placeholder="e.g. 50"
                value={formData.quantity}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.quantity ? 'border-red-400' : 'border-border'
                }`}
                data-testid="receive-quantity-input"
              />
              {formErrors.quantity && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-quantity">
                  {formErrors.quantity}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Unit Purchase Cost (₹)
              </label>
              <input
                type="number"
                step="any"
                name="unit_cost"
                placeholder="e.g. 45.00"
                value={formData.unit_cost}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.unit_cost ? 'border-red-400' : 'border-border'
                }`}
                data-testid="receive-unit-cost-input"
              />
              {formErrors.unit_cost && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-unit-cost">
                  {formErrors.unit_cost}
                </p>
              )}
            </div>
          </div>

          {/* Batch Reference */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
              Batch Reference <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              name="batch_reference"
              placeholder="e.g. BATCH-2026-001"
              value={formData.batch_reference}
              onChange={handleInputChange}
              className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                formErrors.batch_reference ? 'border-red-400' : 'border-border'
              }`}
              data-testid="receive-batch-input"
            />
            {formErrors.batch_reference && (
              <p className="text-xs text-red-600 mt-1" data-testid="error-batch-reference">
                {formErrors.batch_reference}
              </p>
            )}
          </div>

          {/* Manufacturing & Expiry Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Mfg Date (Optional)
              </label>
              <input
                type="date"
                name="manufactured_on"
                value={formData.manufactured_on}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.manufactured_on ? 'border-red-400' : 'border-border'
                }`}
                data-testid="receive-mfg-date-input"
              />
              {formErrors.manufactured_on && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-mfg-date">
                  {formErrors.manufactured_on}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
                Expiry Date (Optional)
              </label>
              <input
                type="date"
                name="expires_on"
                value={formData.expires_on}
                onChange={handleInputChange}
                className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                  formErrors.expires_on ? 'border-red-400' : 'border-border'
                }`}
                data-testid="receive-expiry-date-input"
              />
              {formErrors.expires_on && (
                <p className="text-xs text-red-600 mt-1" data-testid="error-expiry-date">
                  {formErrors.expires_on}
                </p>
              )}
            </div>
          </div>

          {/* Reason / Notes */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
              Reason / Notes (Optional)
            </label>
            <textarea
              name="reason"
              rows={2}
              placeholder="e.g. Regular vendor restock"
              value={formData.reason}
              onChange={handleInputChange}
              className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${
                formErrors.reason ? 'border-red-400' : 'border-border'
              }`}
              data-testid="receive-reason-input"
            />
            {formErrors.reason && (
              <p className="text-xs text-red-600 mt-1" data-testid="error-reason">
                {formErrors.reason}
              </p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium rounded-xl border border-border text-primary hover:bg-background transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium rounded-xl bg-accent text-white hover:bg-accent/95 shadow-sm transition-colors disabled:opacity-50 flex items-center gap-1.5"
              data-testid="submit-receive-stock"
            >
              {isSubmitting ? (
                <>
                  <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent"></span>
                  Receiving...
                </>
              ) : (
                'Receive Stock'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
