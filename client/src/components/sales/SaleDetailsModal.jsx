import React, { useState, useEffect, useRef } from 'react';
import { X, AlertCircle, RefreshCw } from 'lucide-react';
import { apiClient } from '../../lib/api.js';

export default function SaleDetailsModal({ saleId, shopId, isOpen, onClose }) {
  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Stale request guard
  const requestIdRef = useRef(0);

  const fetchSale = async () => {
    if (!saleId || !shopId) {
      setSale(null);
      return;
    }
    const currentReqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get(`/sales/${saleId}?shop_id=${shopId}`);
      if (currentReqId === requestIdRef.current) {
        if (res?.data?.success) {
          setSale(res.data.data || null);
        } else {
          throw new Error('Failed to load sale details');
        }
      }
    } catch (err) {
      if (currentReqId === requestIdRef.current) {
        setError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Failed to load sale details',
        );
      }
    } finally {
      if (currentReqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSale();
    } else {
      // reset state when closed
      setSale(null);
      setError(null);
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, saleId, shopId]);

  if (!isOpen) return null;

  return (
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black bg-opacity-50 p-4">
        <div
          className="flex max-h-[90vh] w-full max-w-2xl min-w-0 flex-col overflow-hidden rounded-lg bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-details-title"
        >
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b p-4"
            data-testid="sale-details-header"
          >
            <h2 id="sale-details-title" className="min-w-0 break-words text-xl font-semibold">
              Sale Details
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700"
              aria-label="Close"
            >
            <X size={20} />
          </button>
        </div>

          <div
            className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-4"
            data-testid="sale-details-scroll-content"
          >
          {loading && <div className="text-center py-2">Loading…</div>}
          {error && (
              <div className="flex min-w-0 items-start gap-2 rounded bg-red-100 p-2 text-red-800">
            <AlertCircle className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
            </div>
          )}
          {sale && (
              <div className="min-w-0">
            <div className="mb-4 grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                <div>Invoice:</div>
              <div className="min-w-0 break-words">{sale.invoice_number || '-'}</div>
                <div>Date:</div>
              <div className="min-w-0 break-words">{new Date(sale.created_at).toLocaleDateString()}</div>
                <div>Total:</div>
              <div className="min-w-0 break-words">₹{Number(sale.total_amount ?? 0).toFixed(2)}</div>
                <div>Payment Method:</div>
              <div className="min-w-0 break-words">{sale.payment_method || '-'}</div>
                <div>Status:</div>
              <div className="min-w-0 break-words">{sale.payment_status || '-'}</div>
              </div>
              <h3 className="text-lg font-medium mb-2">Items</h3>
            <div
              className="w-full max-w-full overflow-x-auto overscroll-x-contain"
              data-testid="sale-items-scroll"
            >
              <table className="w-full min-w-[36rem] table-fixed border">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="w-[45%] px-3 py-2 text-left">Product</th>
                    <th className="w-[15%] px-3 py-2 text-right">Qty</th>
                    <th className="w-[20%] px-3 py-2 text-right">Discount</th>
                    <th className="w-[20%] px-3 py-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sale.sale_items?.map((item, idx) => (
                    <tr key={idx} className="border-t">
                      <td className="px-3 py-2 align-top">
                        <span className="block min-w-0 break-words">
                          {item.product_name || item.product_id}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">{item.quantity}</td>
                      <td className="px-3 py-2 text-right">₹{Number(item.line_discount ?? 0).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">₹{Number(item.line_total ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              </div>
            )}
          </div>

          <div
            className="flex shrink-0 flex-col gap-2 border-t p-4 sm:flex-row sm:justify-end sm:gap-2"
            data-testid="sale-details-footer"
          >
            <button
              type="button"
              onClick={fetchSale}
              disabled={loading}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-primary hover:bg-background disabled:opacity-50 sm:w-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-primary hover:bg-background sm:w-auto"
            >
              Close
            </button>
          </div>
        </div>
      </div>
  );
}
