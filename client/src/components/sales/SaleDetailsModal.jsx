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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-full overflow-auto">
        <div className="flex justify-between items-center border-b p-4">
          <h2 className="text-xl font-semibold">Sale Details</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700" aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className="p-4">
          {loading && <div className="text-center py-2">Loading…</div>}
          {error && (
            <div className="p-2 bg-red-100 text-red-800 rounded mb-2">
              <AlertCircle className="inline-block mr-2" /> {error}
            </div>
          )}
          {sale && (
            <div>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <div>Invoice:</div>
                <div>{sale.invoice_number || '-'}</div>
                <div>Date:</div>
                <div>{new Date(sale.created_at).toLocaleDateString()}</div>
                <div>Total:</div>
                <div>₹{Number(sale.total_amount ?? 0).toFixed(2)}</div>
                <div>Payment Method:</div>
                <div>{sale.payment_method || '-'}</div>
                <div>Status:</div>
                <div>{sale.payment_status || '-'}</div>
              </div>
              <h3 className="text-lg font-medium mb-2">Items</h3>
              <table className="min-w-full table-auto border">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="px-2 py-1">Product</th>
                    <th className="px-2 py-1">Qty</th>
                    <th className="px-2 py-1">Discount</th>
                    <th className="px-2 py-1">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sale.sale_items?.map((item, idx) => (
                    <tr key={idx} className="border-t">
                      <td className="px-2 py-1">
                        {item.product_name || item.product_id}
                      </td>
                      <td className="px-2 py-1 text-right">{item.quantity}</td>
                      <td className="px-2 py-1 text-right">₹{Number(item.line_discount ?? 0).toFixed(2)}</td>
                      <td className="px-2 py-1 text-right">₹{Number(item.line_total ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex justify-end space-x-2 mt-4">
            <button
              onClick={fetchSale}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-border text-xs font-medium rounded-xl text-primary bg-white hover:bg-background disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-border text-xs font-medium rounded-xl text-primary bg-white hover:bg-background"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
