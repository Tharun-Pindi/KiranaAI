import React, { useState, useEffect, useCallback } from 'react';
import { X, AlertCircle, RefreshCw, CheckCircle2, Clock } from 'lucide-react';
import { apiClient } from '../../lib/api.js';
import ReceiptAttachmentsSection from './ReceiptAttachmentsSection.jsx';

function formatCost(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }

  const cost = Number(value);
  return Number.isFinite(cost) && cost >= 0 ? `₹${cost.toFixed(2)}` : null;
}

export default function PurchaseDetailsModal({
  isOpen,
  onClose,
  purchaseId,
  shopId,
  onOpenReceive,
  canReceive,
  canUploadAttachments = false,
  canViewAttachments = true,
  isOwner = false,
}) {
  const [purchase, setPurchase] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchDetails = useCallback(async () => {
    if (!isOpen || !purchaseId || !shopId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get(
        `/purchases/${purchaseId}?shop_id=${shopId}`,
      );
      if (res?.data?.success) {
        setPurchase(res.data.data);
      } else {
        throw new Error('Failed to load purchase details');
      }
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load purchase details',
      );
    } finally {
      setLoading(false);
    }
  }, [isOpen, purchaseId, shopId]);

  useEffect(() => {
    fetchDetails();
  }, [fetchDetails]);

  if (!isOpen) return null;

  const getStatusBadge = (status) => {
    switch (status) {
      case 'received':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
            Received
          </span>
        );
      case 'partially_received':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
            Partially Received
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800">
            Cancelled
          </span>
        );
      case 'ordered':
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
            Ordered
          </span>
        );
    }
  };

  const hasRemaining =
    purchase?.items?.some(
      (it) => it.ordered_quantity - it.received_quantity > 0,
    ) && purchase?.status !== 'cancelled';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-details-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-4xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-border bg-surface shrink-0">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <h2
              id="purchase-details-title"
              className="min-w-0 break-all text-base sm:text-lg font-bold text-primary"
            >
              Purchase Order: {purchase?.purchase_order_number || 'Details'}
            </h2>
            {purchase && <span className="shrink-0">{getStatusBadge(purchase.status)}</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-secondary hover:text-primary hover:bg-background transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-6 overflow-y-auto flex-1">
          {error && (
            <div className="p-4 rounded-xl bg-danger border border-red-200 text-red-800 flex items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={fetchDetails}
                className="inline-flex items-center gap-1 text-xs font-semibold underline"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="text-center py-12 text-secondary text-sm">
              Loading purchase order details...
            </div>
          ) : purchase ? (
            <>
              {/* Order Metadata Overview */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-background border border-border">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-secondary uppercase tracking-wider">
                    Supplier
                  </span>
                  <span className="break-words text-sm font-semibold text-primary">
                    {purchase.supplier?.name || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="block text-xs font-medium text-secondary uppercase tracking-wider">
                    Order Date
                  </span>
                  <span className="text-sm font-medium text-primary">
                    {new Date(purchase.ordered_at).toLocaleDateString()}
                  </span>
                </div>
                {isOwner && (
                  <div>
                    <span className="block text-xs font-medium text-secondary uppercase tracking-wider">
                      Total Value
                    </span>
                    <span className="text-sm font-bold text-accent">
                      {formatCost(purchase.total_amount) || '—'}
                    </span>
                  </div>
                )}
                <div>
                  <span className="block text-xs font-medium text-secondary uppercase tracking-wider">
                    Notes
                  </span>
                  <span className="block truncate text-xs text-secondary" title={purchase.notes || 'None'}>
                    {purchase.notes || 'None'}
                  </span>
                </div>
              </div>

              {/* Ordered Products Table */}
              <div>
                <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-primary uppercase tracking-wider">
                    Ordered Line Items
                  </h3>
                  {canReceive && hasRemaining && (
                    <button
                      type="button"
                      onClick={() => onOpenReceive?.(purchase)}
                      className="px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-medium hover:bg-emerald-700 transition-colors"
                    >
                      Receive Stock
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto border border-border rounded-xl">
                  <table className="min-w-[48rem] table-auto divide-y divide-border text-left text-xs">
                    <thead className="bg-background text-secondary uppercase font-semibold">
                      <tr>
                        <th className="px-4 py-2.5">Product</th>
                        <th className="px-4 py-2.5 text-right">Ordered</th>
                        <th className="px-4 py-2.5 text-right">Received</th>
                        <th className="px-4 py-2.5 text-right">Remaining</th>
                        {isOwner && (
                          <>
                            <th className="px-4 py-2.5 text-right">
                              Unit Cost
                            </th>
                            <th className="px-4 py-2.5 text-right">Total</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-white text-primary">
                      {purchase.items?.map((item) => {
                        const rem =
                          item.ordered_quantity - item.received_quantity;
                        return (
                          <tr key={item.id}>
                            <td className="px-4 py-3">
                              <div className="break-words font-medium">
                                {item.product?.name || 'Unknown Product'}
                              </div>
                              {item.product?.sku && (
                                <div className="break-all text-[11px] text-secondary">
                                  SKU: {item.product.sku}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {Number(item.ordered_quantity)}{' '}
                              {item.product?.unit || ''}
                            </td>
                            <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                              {Number(item.received_quantity)}{' '}
                              {item.product?.unit || ''}
                            </td>
                            <td className="px-4 py-3 text-right font-medium">
                              {rem > 0 ? (
                                <span className="text-amber-600">
                                  {Number(rem.toFixed(3))}
                                </span>
                              ) : (
                                <span className="text-secondary">0</span>
                              )}
                            </td>
                            {isOwner && (
                              <>
                                <td className="px-4 py-3 text-right">
                                  {formatCost(item.unit_cost) || '—'}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold">
                                  {formatCost(item.line_total) || '—'}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Receipt Audit History */}
              <div className="pt-2">
                <h3 className="text-sm font-semibold text-primary uppercase tracking-wider mb-3">
                  Receipt History ({purchase.receipts?.length || 0})
                </h3>

                {!purchase.receipts || purchase.receipts.length === 0 ? (
                  <p className="text-xs text-secondary italic">
                    No goods received yet for this purchase order.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {purchase.receipts.map((rcpt) => (
                      <div
                        key={rcpt.id}
                        className="p-3.5 rounded-xl border border-border bg-background space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span className="break-words font-semibold text-primary">
                              Receipt Date:{' '}
                              {new Date(rcpt.received_at).toLocaleString()}
                            </span>
                          </div>
                          {rcpt.idempotency_key && (
                            <span className="min-w-0 break-all text-right font-mono text-[11px] text-secondary">
                              Key: {rcpt.idempotency_key}
                            </span>
                          )}
                        </div>

                        {rcpt.notes && (
                          <div className="break-words text-xs text-secondary pl-6">
                            Notes: {rcpt.notes}
                          </div>
                        )}

                        <div className="pl-6 pt-1">
                          <div className="text-[11px] font-medium text-secondary uppercase mb-1">
                            Received Items:
                          </div>
                          <ul className="text-xs space-y-1 text-primary">
                            {rcpt.receipt_items?.map((ri) => {
                              const matchingItem = purchase.items?.find(
                                (it) => it.id === ri.purchase_item_id,
                              );
                              const receiptCost = isOwner
                                ? formatCost(ri.unit_cost)
                                : null;
                              return (
                                <li
                                  key={ri.id}
                                  className="flex flex-wrap items-center justify-between gap-2"
                                >
                                  <span className="min-w-0 break-words">
                                    {matchingItem?.product?.name || 'Product'}
                                  </span>
                                  <span className="shrink-0 font-medium text-emerald-800">
                                    + {Number(ri.quantity_received)}{' '}
                                    {matchingItem?.product?.unit || ''}
                                    {receiptCost ? ` (${receiptCost})` : ''}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>

                        {/* Attachments for this receipt */}
                        <div className="pl-6 pt-2">
                          <ReceiptAttachmentsSection
                            shopId={shopId}
                            purchaseId={purchase.id}
                            receiptId={rcpt.id}
                            canUpload={canUploadAttachments}
                            canView={canViewAttachments}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-border bg-surface shrink-0 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 border border-border rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
