
import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Trash2, AlertCircle } from 'lucide-react';
import { apiClient } from '../../lib/api.js';

export default function CreateSaleModal({
  isOpen,
  onClose,
  shopId,
  onSuccess,
}) {
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productLoadError, setProductLoadError] = useState(null);

  const requestIdRef = useRef(0);
  const idempotencyKeyRef = useRef(null);

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentStatus, setPaymentStatus] = useState('paid');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([
    { product_id: '', quantity: '', line_discount: '' },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    if (!isOpen || !shopId) return;

    const requestIdRefForCleanup = requestIdRef;
    const currentReqId = ++requestIdRef.current;

    setLoadingProducts(true);
    setProductLoadError(null);
    setProducts([]);

    apiClient
      .get(`/sales/products?shop_id=${encodeURIComponent(shopId)}`)
      .then((res) => {
        if (requestIdRef.current !== currentReqId) return;

        const data = res?.data?.data;
        setProducts(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (requestIdRef.current !== currentReqId) return;

        setProductLoadError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Failed to load products',
        );
      })
      .finally(() => {
        if (requestIdRef.current === currentReqId) {
          setLoadingProducts(false);
        }
      });

    return () => {
      requestIdRefForCleanup.current++;
    };
  }, [isOpen, shopId]);

  useEffect(() => {
    if (!isOpen) return;

    setInvoiceNumber('');
    setPaymentMethod('cash');
    setPaymentStatus('paid');
    setNotes('');
    setItems([{ product_id: '', quantity: '', line_discount: '' }]);
    setFormError(null);
    idempotencyKeyRef.current = null;
  }, [isOpen]);

  const resetIdempotency = () => {
    idempotencyKeyRef.current = null;
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      { product_id: '', quantity: '', line_discount: '' },
    ]);
    resetIdempotency();
  };

  const handleRemoveItem = (idx) => {
    if (items.length <= 1) return;

    setItems((prev) => prev.filter((_, i) => i !== idx));
    resetIdempotency();
  };

  const handleItemChange = (idx, field, value) => {
    setItems((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: value };
      return copy;
    });

    resetIdempotency();
  };

  const getProductById = (id) =>
    products.find((product) => product.id === id);

  const calculateLineSubtotal = (item) => {
    const product = getProductById(item.product_id);
    const quantity = Number(item.quantity);
    const price = Number(product?.selling_price);

    if (
      !product ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      return 0;
    }

    return Math.round(
      (quantity * price + Number.EPSILON) * 100,
    ) / 100;
  };

  const calculateLineDiscount = (item, subtotal) => {
    const discount = Number(item.line_discount);

    if (!Number.isFinite(discount) || discount < 0) {
      return 0;
    }

    return Math.min(discount, subtotal);
  };

  const calculateGrandTotals = () => {
    let subtotal = 0;
    let totalDiscount = 0;

    items.forEach((item) => {
      const lineSubtotal = calculateLineSubtotal(item);
      const lineDiscount = calculateLineDiscount(item, lineSubtotal);

      subtotal += lineSubtotal;
      totalDiscount += lineDiscount;
    });

    const tax = 0;
    const grandTotal = subtotal - totalDiscount + tax;

    return {
      subtotal: subtotal.toFixed(2),
      totalDiscount: totalDiscount.toFixed(2),
      tax: tax.toFixed(2),
      grandTotal: grandTotal.toFixed(2),
    };
  };

  const validateForm = () => {
    if (!invoiceNumber.trim()) {
      setFormError('Invoice number is required');
      return false;
    }

    if (invoiceNumber.trim().length > 60) {
      setFormError('Invoice number cannot exceed 60 characters');
      return false;
    }

    if (productLoadError || loadingProducts) {
      setFormError('Please wait until products finish loading');
      return false;
    }

    if (products.length === 0) {
      setFormError('No products are available for sale');
      return false;
    }

    const seen = new Set();

    for (let i = 0; i < items.length; i++) {
      const item = items[i];

      if (!item.product_id) {
        setFormError(`Select a product for line ${i + 1}`);
        return false;
      }

      if (seen.has(item.product_id)) {
        setFormError('Duplicate product selections are not allowed');
        return false;
      }

      seen.add(item.product_id);

      const product = getProductById(item.product_id);

      if (!product) {
        setFormError(`Invalid product selected on line ${i + 1}`);
        return false;
      }

      const price = Number(product.selling_price);

      if (!Number.isFinite(price) || price < 0) {
        setFormError(`Invalid selling price on line ${i + 1}`);
        return false;
      }

      const quantity = Number(item.quantity);

      if (
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        quantity >= 1e11
      ) {
        setFormError(`Quantity must be positive for line ${i + 1}`);
        return false;
      }

      if (Number(quantity.toFixed(3)) !== quantity) {
        setFormError(
          `Quantity on line ${i + 1} may have at most 3 decimal places`,
        );
        return false;
      }

      const discount = item.line_discount
        ? Number(item.line_discount)
        : 0;

      if (
        !Number.isFinite(discount) ||
        discount < 0 ||
        discount >= 1e12
      ) {
        setFormError(
          `Line discount must be non-negative on line ${i + 1}`,
        );
        return false;
      }

      if (Number(discount.toFixed(2)) !== discount) {
        setFormError(
          `Line discount on line ${i + 1} may have at most 2 decimal places`,
        );
        return false;
      }

      const lineSubtotal = calculateLineSubtotal(item);

      if (discount > lineSubtotal) {
        setFormError(
          `Discount on line ${i + 1} cannot exceed line subtotal`,
        );
        return false;
      }
    }

    setFormError(null);
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (submitting || !validateForm()) return;

    const payloadItems = items.map((item) => ({
      product_id: item.product_id,
      quantity: Number(item.quantity),
      line_discount: item.line_discount
        ? Number(item.line_discount)
        : 0,
    }));

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    const payload = {
      shop_id: shopId,
      invoice_number: invoiceNumber.trim(),
      items: payloadItems,
      payment_method: paymentMethod,
      payment_status: paymentStatus,
      notes: notes.trim() || undefined,
      idempotency_key: idempotencyKeyRef.current,
    };

    setSubmitting(true);
    setFormError(null);

    try {
      const res = await apiClient.post('/sales', payload);

      if (!res?.data?.success || !res?.data?.data?.id) {
        throw new Error('Sale creation response was invalid');
      }

      const saleId = res.data.data.id;

      idempotencyKeyRef.current = null;
      onSuccess?.(saleId);
      onClose();
    } catch (err) {
      setFormError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to create sale',
      );

      // Keep the same idempotency key for a safe retry.
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const { subtotal, totalDiscount, tax, grandTotal } =
    calculateGrandTotals();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-sale-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-3xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        <div className="flex shrink-0 items-center justify-between px-6 py-4 border-b border-border">
          <h2
            id="create-sale-title"
            className="text-lg font-bold text-primary"
          >
            Create Sale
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
          {productLoadError && (
            <div
              className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-center gap-2 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{productLoadError}</span>
            </div>
          )}

          {loadingProducts ? (
            <div className="text-center py-8 text-secondary text-sm">
              Loading products...
            </div>
          ) : productLoadError ? (
            <div className="text-sm text-secondary">
              Unable to load products. Close and reopen the form to retry.
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-8 text-secondary text-sm">
              No products available. Add products to inventory before creating a sale.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="invoice-number"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Invoice Number *
                  </label>

                  <input
                    id="invoice-number"
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => {
                      setInvoiceNumber(e.target.value);
                      resetIdempotency();
                    }}
                    maxLength={60}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="payment-method"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Payment Method *
                  </label>

                  <select
                    id="payment-method"
                    value={paymentMethod}
                    onChange={(e) => {
                      setPaymentMethod(e.target.value);
                      resetIdempotency();
                    }}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="payment-status"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Payment Status *
                  </label>

                  <select
                    id="payment-status"
                    value={paymentStatus}
                    onChange={(e) => {
                      setPaymentStatus(e.target.value);
                      resetIdempotency();
                    }}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="paid">Paid</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sale-notes"
                    className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                  >
                    Notes
                  </label>

                  <textarea
                    id="sale-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      resetIdempotency();
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-white text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Sale Items *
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
                  {items.map((item, idx) => {
                    const product = getProductById(item.product_id);
                    const lineSubtotal = calculateLineSubtotal(item);
                    const lineDiscount = calculateLineDiscount(
                      item,
                      lineSubtotal,
                    );
                    const lineTotal = (
                      lineSubtotal - lineDiscount
                    ).toFixed(2);

                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border border-border bg-background grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                      >
                        <div className="sm:col-span-5">
                          <label className="block text-xs text-secondary mb-1">
                            Product
                          </label>

                          <select
                            value={item.product_id}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'product_id',
                                e.target.value,
                              )
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                          >
                            <option value="">Select product</option>

                            {products.map((p) => (
                              <option
                                key={p.id}
                                value={p.id}
                                disabled={items.some(
                                  (otherItem, otherIdx) =>
                                    otherIdx !== idx &&
                                    otherItem.product_id === p.id,
                                )}
                              >
                                {p.name} {p.sku ? `(${p.sku})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs text-secondary mb-1">
                            Quantity
                          </label>

                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            value={item.quantity}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'quantity',
                                e.target.value,
                              )
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs text-secondary mb-1">
                            Discount
                          </label>

                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.line_discount}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'line_discount',
                                e.target.value,
                              )
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs text-secondary mb-1">
                            Price
                          </label>

                          <input
                            type="text"
                            readOnly
                            value={
                              product &&
                              Number.isFinite(Number(product.selling_price))
                                ? Number(product.selling_price).toFixed(2)
                                : ''
                            }
                            className="w-full h-9 px-2 rounded-lg border border-border bg-gray-100 text-xs text-secondary"
                          />
                        </div>

                        <div className="sm:col-span-1 flex items-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="p-1 text-danger hover:text-primary"
                            disabled={items.length <= 1}
                            aria-label={`Remove line ${idx + 1}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="sm:col-span-12 text-right text-sm text-primary">
                          Line total: ₹{lineTotal}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>Subtotal:</div>
                <div className="text-right">₹{subtotal}</div>

                <div>Total Discount:</div>
                <div className="text-right">₹{totalDiscount}</div>

                <div>Tax:</div>
                <div className="text-right">₹{tax}</div>

                <div className="font-bold">Grand Total:</div>
                <div className="font-bold text-right">₹{grandTotal}</div>
              </div>
            </>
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

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 shrink-0 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full sm:w-auto px-4 py-2 rounded-xl border border-border text-primary hover:bg-background transition"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                submitting ||
                loadingProducts ||
                !!productLoadError ||
                products.length === 0
              }
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-primary text-white hover:bg-primary-dark transition"
            >
              {submitting ? 'Saving…' : 'Create Sale'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
