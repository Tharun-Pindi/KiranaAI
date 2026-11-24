import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Trash2, AlertCircle } from 'lucide-react';
import { apiClient } from '../../lib/api.js';

function createPurchaseItem(isOwner) {
  return {
    product_id: '',
    ordered_quantity: '',
    ...(isOwner ? { unit_cost: '' } : {}),
  };
}

export default function CreatePurchaseModal({
  isOpen,
  onClose,
  shopId,
  onSuccess,
  isOwner = false,
}) {
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [supplierError, setSupplierError] = useState(null);
  const [productError, setProductError] = useState(null);

  const [supplierId, setSupplierId] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState(() => [createPurchaseItem(isOwner)]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  // Request ID guard against stale responses when shop changes or modal re-opens
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!isOpen || !shopId) return;

    const requestIdRefForCleanup = requestIdRef;
    const currentReqId = ++requestIdRef.current;

    setFormError(null);
    setSupplierError(null);
    setProductError(null);
    setSupplierId('');
    setNotes('');

    // Generate default editable PO number: PO-YYYYMMDD-HHMM-XXX
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const rand = Math.floor(100 + Math.random() * 900);
    setPoNumber(`PO-${dateStr}-${timeStr}-${rand}`);
    setItems([createPurchaseItem(isOwner)]);

    const loadOptions = async () => {
      setLoadingInitial(true);

      const [supResult, prodResult] = await Promise.allSettled([
        apiClient.get(`/suppliers?shop_id=${shopId}`),
        apiClient.get(`/products?shop_id=${shopId}`),
      ]);

      // Guard against stale response if modal was closed or shop changed
      if (currentReqId !== requestIdRef.current) return;

      // Handle suppliers independently
      if (supResult.status === 'fulfilled') {
        const sups = supResult.value.data?.data || [];
        setSuppliers(sups.filter((s) => s.is_active));
        setSupplierError(null);
      } else {
        setSuppliers([]);
        const msg =
          supResult.reason?.response?.data?.error?.message ||
          supResult.reason?.message ||
          'Failed to load suppliers';
        setSupplierError(msg);
      }

      // Handle products independently
      if (prodResult.status === 'fulfilled') {
        const prods = prodResult.value.data?.data || [];
        setProducts(prods.filter((p) => !p.is_archived));
        setProductError(null);
      } else {
        setProducts([]);
        const msg =
          prodResult.reason?.response?.data?.error?.message ||
          prodResult.reason?.message ||
          'Failed to load products';
        setProductError(msg);
      }

      setLoadingInitial(false);
    };

    loadOptions();

    return () => {
      // Invalidate on unmount or when dependencies change
      requestIdRefForCleanup.current++;
    };
  }, [isOpen, isOwner, shopId]);

  if (!isOpen) return null;

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      createPurchaseItem(isOwner),
    ]);
  };

  const handleRemoveItem = (index) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) => {
      if (!isOwner && field === 'unit_cost') return prev;

      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };

      // Auto-populate default cost if user selects product and cost is blank
      if (
        isOwner &&
        field === 'product_id' &&
        value &&
        copy[index].unit_cost === ''
      ) {
        const prod = products.find((p) => p.id === value);
        if (prod && prod.purchase_cost != null) {
          copy[index].unit_cost = String(prod.purchase_cost);
        }
      }
      return copy;
    });
  };

  const calculateGrandTotal = () => {
    return items.reduce((sum, item) => {
      const q = parseFloat(item.ordered_quantity);
      const c = parseFloat(item.unit_cost);
      if (!isNaN(q) && q > 0 && !isNaN(c) && c >= 0) {
        return sum + q * c;
      }
      return sum;
    }, 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!supplierId) {
      setFormError('Please select a supplier');
      return;
    }

    const trimmedPo = poNumber.trim();
    if (!trimmedPo) {
      setFormError('Purchase order number is required');
      return;
    }
    if (trimmedPo.length > 60) {
      setFormError('Purchase order number cannot exceed 60 characters');
      return;
    }

    if (items.length === 0) {
      setFormError('At least one item is required');
      return;
    }

    // Validate each item
    const seenProducts = new Set();
    const payloadItems = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.product_id) {
        setFormError(`Please select a product for line item ${i + 1}`);
        return;
      }
      if (seenProducts.has(it.product_id)) {
        setFormError(
          'Duplicate products detected. Please consolidate quantities into a single line item.',
        );
        return;
      }
      seenProducts.add(it.product_id);

      const qty = parseFloat(it.ordered_quantity);
      if (isNaN(qty) || qty <= 0) {
        setFormError(`Line item ${i + 1} ordered quantity must be positive`);
        return;
      }
      if (Number(qty.toFixed(3)) !== qty) {
        setFormError(
          `Line item ${i + 1} ordered quantity can have at most 3 decimal places`,
        );
        return;
      }

      let cost;
      if (isOwner) {
        cost = parseFloat(it.unit_cost);
        if (isNaN(cost) || cost < 0) {
          setFormError(`Line item ${i + 1} unit cost must be nonnegative`);
          return;
        }
        if (Number(cost.toFixed(2)) !== cost) {
          setFormError(
            `Line item ${i + 1} unit cost can have at most 2 decimal places`,
          );
          return;
        }
      }

      const payloadItem = {
        product_id: it.product_id,
        ordered_quantity: qty,
      };
      if (isOwner) payloadItem.unit_cost = cost;
      payloadItems.push(payloadItem);
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const payload = {
        shop_id: shopId,
        supplier_id: supplierId,
        purchase_order_number: trimmedPo,
        items: payloadItems,
        notes: notes.trim() || undefined,
      };

      const res = await apiClient.post('/purchases', payload);
      if (res?.data?.success) {
        onSuccess?.();
        onClose();
      } else {
        throw new Error('Failed to create purchase order');
      }
    } catch (err) {
      setFormError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to create purchase order',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-purchase-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-3xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        <div className="flex shrink-0 items-center justify-between px-6 py-4 border-b border-border">
          <h2
            id="create-purchase-title"
            className="text-lg font-bold text-primary"
          >
            Create Purchase Order
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded-lg text-secondary hover:text-primary hover:bg-background transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 overflow-y-auto min-h-0 flex-1" noValidate>
          {supplierError && (
            <div
              className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-center gap-2 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{supplierError}</span>
            </div>
          )}

          {productError && (
            <div
              className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-center gap-2 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{productError}</span>
            </div>
          )}

          {formError && (
            <div
              className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-start gap-2 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {loadingInitial ? (
            <div className="text-center py-8 text-secondary text-sm">
              Loading suppliers and products...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="po-supplier"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Supplier *
                  </label>
                  <select
                    id="po-supplier"
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="">Select a supplier</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="po-number"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Purchase Order Number *
                  </label>
                  <input
                    id="po-number"
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    maxLength={60}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Order Items *
                  </span>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Product
                  </button>
                </div>

                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {items.map((item, index) => {
                    const q = parseFloat(item.ordered_quantity);
                    const c = parseFloat(item.unit_cost);
                    const lineTotal =
                      !isNaN(q) && q > 0 && !isNaN(c) && c >= 0
                        ? (q * c).toFixed(2)
                        : '0.00';

                    return (
                      <div
                        key={index}
                        className="p-3 rounded-xl border border-border bg-background grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                      >
                        <div
                          className={
                            isOwner ? 'sm:col-span-5' : 'sm:col-span-8'
                          }
                        >
                          <label className="block text-xs text-secondary mb-1">
                            Product
                          </label>
                          <select
                            value={item.product_id}
                            onChange={(e) =>
                              handleItemChange(index, 'product_id', e.target.value)
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                          >
                            <option value="">Select product</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} {p.sku ? `(${p.sku})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div
                          className={
                            isOwner ? 'sm:col-span-2' : 'sm:col-span-3'
                          }
                        >
                          <label className="block text-xs text-secondary mb-1">
                            Quantity
                          </label>
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            placeholder="0"
                            value={item.ordered_quantity}
                            onChange={(e) =>
                              handleItemChange(index, 'ordered_quantity', e.target.value)
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                          />
                        </div>

                        {isOwner && (
                          <>
                            <div className="sm:col-span-2">
                              <label className="block text-xs text-secondary mb-1">
                                Unit Cost (₹)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={item.unit_cost}
                                onChange={(e) =>
                                  handleItemChange(
                                    index,
                                    'unit_cost',
                                    e.target.value,
                                  )
                                }
                                className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                              />
                            </div>

                            <div className="sm:col-span-2 pb-1.5 text-right">
                              <span className="block text-xs text-secondary">
                                Line Total
                              </span>
                              <span className="text-xs font-semibold text-primary">
                                ₹{lineTotal}
                              </span>
                            </div>
                          </>
                        )}

                        <div className="sm:col-span-1 pb-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            disabled={items.length <= 1}
                            className="p-1 rounded text-secondary hover:text-red-600 disabled:opacity-30 transition-colors"
                            aria-label={`Remove item ${index + 1}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Total Calculation */}
              {isOwner && (
                <div className="flex justify-end items-center gap-3 pt-2 border-t border-border">
                  <span className="text-sm font-medium text-secondary">
                    Grand Total:
                  </span>
                  <span className="text-lg font-bold text-accent">
                    ₹{calculateGrandTotal().toFixed(2)}
                  </span>
                </div>
              )}

              {/* Notes */}
              <div>
                <label
                  htmlFor="po-notes"
                  className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                >
                  Notes (optional)
                </label>
                <textarea
                  id="po-notes"
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Additional order terms or delivery instructions"
                  className="w-full p-2.5 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              {/* Modal Actions */}
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-border shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="w-full sm:w-auto px-4 py-2 border border-border rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-background transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto px-5 py-2 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary-dark transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Creating Order...' : 'Create Purchase Order'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
