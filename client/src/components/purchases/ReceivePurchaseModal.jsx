import React, { useState, useEffect, useRef } from 'react';
import { X, AlertCircle, CheckCircle } from 'lucide-react';
import { apiClient } from '../../lib/api.js';
import ReceiptAttachmentsSection from './ReceiptAttachmentsSection.jsx';

export default function ReceivePurchaseModal({
  isOpen,
  onClose,
  purchase,
  shopId,
  onSuccess,
  canUploadAttachments = true,
  canViewAttachments = true,
}) {
  const [receiveItems, setReceiveItems] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const detailReqIdRef = useRef(0);
  const [notes, setNotes] = useState('');
  const [confirmReceive, setConfirmReceive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [createdReceiptId, setCreatedReceiptId] = useState(null);

  // Stable idempotency key per receipt attempt (preserved on retry)
  const idempotencyKeyRef = useRef('');

  useEffect(() => {
    if (!isOpen || !purchase) return;

    // Reset modal state
    setFormError(null);
    setSuccessMessage(null);
    setConfirmReceive(false);
    setNotes('');
    setReceiveItems([]);
    setDetailError(null);
    setDetailLoading(false);
    setCreatedReceiptId(null);

    // Generate new stable idempotency key when opening the modal
    const randPart = Math.random().toString(36).substring(2, 10);
    idempotencyKeyRef.current = `rcpt-${purchase.id.slice(0, 8)}-${Date.now()}-${randPart}`;

    const initialise = (purch) => {
      const initial = (purch.items || [])
        .map((item) => {
          const remaining = Math.max(
            0,
            Number((item.ordered_quantity - item.received_quantity).toFixed(3)),
          );
          return {
            purchase_item_id: item.id,
            product_name: item.product?.name || 'Product',
            product_unit: item.product?.unit || '',
            ordered_quantity: item.ordered_quantity,
            received_quantity: item.received_quantity,
            remaining_quantity: remaining,
            quantity_to_receive: remaining > 0 ? String(remaining) : '0',
            batch_reference: '',
            manufactured_on: '',
            expires_on: '',
            include: remaining > 0,
          };
        })
        .filter((it) => it.remaining_quantity > 0);
      setReceiveItems(initial);
    };

    // If the purchase already includes items (unlikely when opened from list), use them directly
    if (purchase.items && purchase.items.length) {
      initialise(purchase);
      return;
    }

    // Otherwise fetch full purchase details
    const requestId = ++detailReqIdRef.current;
    setDetailLoading(true);
    (async () => {
      try {
        const res = await apiClient.get(`/purchases/${purchase.id}?shop_id=${shopId}`);
        if (detailReqIdRef.current !== requestId) return; // stale request
        if (res?.data?.success) {
          initialise(res.data.data);
        } else {
          throw new Error('Failed to retrieve purchase details');
        }
      } catch (err) {
        if (detailReqIdRef.current !== requestId) return;
        setDetailError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Failed to load purchase details',
        );
      } finally {
        if (detailReqIdRef.current === requestId) setDetailLoading(false);
      }
    })();
  }, [isOpen, purchase, shopId]);



  if (!isOpen || !purchase) return null;

  const handleFieldChange = (index, field, value) => {
    setReceiveItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const selectedItems = receiveItems.filter((it) => it.include);
    if (selectedItems.length === 0) {
      setFormError('Please select at least one item to receive.');
      return;
    }

    const payloadItems = [];

    for (let i = 0; i < selectedItems.length; i++) {
      const it = selectedItems[i];
      const qty = parseFloat(it.quantity_to_receive);

      if (isNaN(qty) || qty <= 0) {
        setFormError(
          `Please enter a valid positive quantity to receive for "${it.product_name}".`,
        );
        return;
      }

      if (Number(qty.toFixed(3)) !== qty) {
        setFormError(
          `Received quantity for "${it.product_name}" can have at most 3 decimal places.`,
        );
        return;
      }

      if (qty > it.remaining_quantity) {
        setFormError(
          `Cannot receive ${qty} for "${it.product_name}". Remaining quantity is only ${it.remaining_quantity}.`,
        );
        return;
      }

      if (it.manufactured_on && it.expires_on) {
        if (new Date(it.manufactured_on) > new Date(it.expires_on)) {
          setFormError(
            `Manufacturing date cannot be later than expiry date for "${it.product_name}".`,
          );
          return;
        }
      }

      payloadItems.push({
        purchase_item_id: it.purchase_item_id,
        quantity_received: qty,
        batch_reference: it.batch_reference.trim() || undefined,
        manufactured_on: it.manufactured_on || undefined,
        expires_on: it.expires_on || undefined,
      });
    }

    if (!confirmReceive) {
      setFormError('Please confirm the receipt details before submitting.');
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const payload = {
        shop_id: shopId,
        idempotency_key: idempotencyKeyRef.current,
        items: payloadItems,
        notes: notes.trim() || undefined,
      };

      const res = await apiClient.post(
        `/purchases/${purchase.id}/receive?shop_id=${shopId}`,
        payload,
      );

      if (res?.data?.success) {
        const receiptData = res.data.data;
        const receiptId = receiptData?.id;
        if (receiptId) {
          setCreatedReceiptId(receiptId);
        }
        setSuccessMessage('Stock received and inventory updated successfully!');
        onSuccess?.();
      } else {
        throw new Error('Failed to receive stock');
      }
    } catch (err) {
      // NOTE: idempotencyKeyRef is deliberately preserved on retry!
      setFormError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to receive purchase stock. You can retry safely.',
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
      aria-labelledby="receive-purchase-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-3xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-border bg-surface shrink-0">
          <div className="min-w-0 flex-1">
            <h2
              id="receive-purchase-title"
              className="break-all text-base sm:text-lg font-bold text-primary"
            >
              Receive Stock: {purchase.purchase_order_number}
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Record full or partial receipts and update inventory balances.
            </p>
          </div>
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 overflow-y-auto min-h-0 flex-1" noValidate>
          {formError && (
            <div
              className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 flex items-start gap-2 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {successMessage && (
            <div
              className="p-3.5 rounded-xl bg-success border border-green-200 text-green-800 flex items-center gap-2 text-sm"
              role="status"
            >
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {receiveItems.length === 0 ? (
            <div className="text-center py-8 text-secondary text-sm">
              All line items for this purchase order have already been fully received.
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <span className="text-xs font-semibold text-primary uppercase tracking-wider block">
                  Select Items and Quantities to Receive
                </span>

                <div className="space-y-3">
                  {receiveItems.map((item, index) => (
                    <div
                      key={item.purchase_item_id}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        item.include
                          ? 'border-accent/40 bg-softGreen/30'
                          : 'border-border bg-background opacity-60'
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <label className="flex min-w-0 items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.include}
                            onChange={(e) =>
                              handleFieldChange(index, 'include', e.target.checked)
                            }
                            className="w-4 h-4 rounded text-accent focus:ring-accent"
                          />
                          <span className="min-w-0 break-words font-semibold text-sm text-primary">
                            {item.product_name}
                          </span>
                        </label>
                        <span className="min-w-0 break-words text-xs text-secondary">
                          Ordered: {item.ordered_quantity} | Remaining:{' '}
                          <span className="font-semibold text-accent">
                            {item.remaining_quantity}
                          </span>{' '}
                          {item.product_unit}
                        </span>
                      </div>

                      {item.include && (
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-border/60">
                          <div>
                            <label className="block text-xs text-secondary mb-1">
                              Qty to Receive *
                            </label>
                            <input
                              type="number"
                              min="0.001"
                              max={item.remaining_quantity}
                              step="0.001"
                              value={item.quantity_to_receive}
                              onChange={(e) =>
                                handleFieldChange(
                                  index,
                                  'quantity_to_receive',
                                  e.target.value,
                                )
                              }
                              required
                              className="w-full h-8 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                            />
                          </div>

                          <div>
                            <label className="block text-xs text-secondary mb-1">
                              Batch Ref (optional)
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              placeholder="e.g. BATCH-2026-A"
                              value={item.batch_reference}
                              onChange={(e) =>
                                handleFieldChange(
                                  index,
                                  'batch_reference',
                                  e.target.value,
                                )
                              }
                              className="w-full h-8 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                            />
                          </div>

                          <div>
                            <label className="block text-xs text-secondary mb-1">
                              Mfg Date (optional)
                            </label>
                            <input
                              type="date"
                              value={item.manufactured_on}
                              onChange={(e) =>
                                handleFieldChange(
                                  index,
                                  'manufactured_on',
                                  e.target.value,
                                )
                              }
                              className="w-full h-8 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                            />
                          </div>

                          <div>
                            <label className="block text-xs text-secondary mb-1">
                              Expiry Date (optional)
                            </label>
                            <input
                              type="date"
                              value={item.expires_on}
                              onChange={(e) =>
                                handleFieldChange(index, 'expires_on', e.target.value)
                              }
                              className="w-full h-8 px-2 rounded-lg border border-border bg-white text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Receipt Notes */}
              <div>
                <label
                  htmlFor="rcpt-notes"
                  className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1"
                >
                  Receipt Notes (optional)
                </label>
                <input
                  id="rcpt-notes"
                  type="text"
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Package inspected and accepted by warehouse"
                  className="w-full h-9 px-3 rounded-xl border border-border bg-white text-xs text-primary focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              {/* Confirmation check */}
              <div className="pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmReceive}
                    onChange={(e) => setConfirmReceive(e.target.checked)}
                    className="w-4 h-4 rounded text-accent focus:ring-accent"
                  />
                  <span className="text-xs font-medium text-primary">
                    I confirm that the above quantities have been physically inspected and received into inventory.
                  </span>
                </label>
              </div>
            </>
          )}

          {/* Post-receipt Attachments Section */}
          {createdReceiptId && (
            <div className="mt-4 pt-4 border-t border-border">
              <ReceiptAttachmentsSection
                shopId={shopId}
                purchaseId={purchase.id}
                receiptId={createdReceiptId}
                canUpload={canUploadAttachments}
                canView={canViewAttachments}
              />
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-border shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full sm:w-auto px-4 py-2 border border-border rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-background transition-colors disabled:opacity-50"
            >
              {createdReceiptId ? 'Done / Close' : 'Cancel'}
            </button>
            {!createdReceiptId && receiveItems.length > 0 && (
              <button
                type="submit"
                disabled={submitting || !confirmReceive}
                className="w-full sm:w-auto px-5 py-2 bg-accent text-white rounded-xl text-sm font-medium hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                {submitting ? 'Recording Receipt...' : 'Confirm Stock Receipt'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
