import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { useShop } from '../context/ShopContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiClient } from '../lib/api.js';
import CreateSaleModal from '../components/sales/CreateSaleModal.jsx';
import SaleDetailsModal from '../components/sales/SaleDetailsModal.jsx';

export default function SalesPage() {
  const { currentShop, hasPermission } = useShop();
  const { user } = useAuth();

  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [detailsSaleId, setDetailsSaleId] = useState(null);

  // Stale request guard
  const requestIdRef = useRef(0);

  const canCreate = hasPermission('sales', 'create');
  const canView = hasPermission('sales', 'view');

  const fetchSales = useCallback(async () => {
    if (!currentShop?.id) {
      setSales([]);
      return;
    }
    const currentReqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get(`/sales?shop_id=${currentShop.id}`);
      if (currentReqId === requestIdRef.current) {
        if (res?.data?.success) {
          setSales(res.data.data || []);
        } else {
          throw new Error('Failed to load sales');
        }
      }
    } catch (err) {
      if (currentReqId === requestIdRef.current) {
        setError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Failed to load sales',
        );
      }
    } finally {
      if (currentReqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentShop?.id]);

  useEffect(() => {
    if (canView) fetchSales();
  }, [fetchSales, canView]);

  const filteredSales = sales.filter((s) => {
    const matchesSearch =
      s.invoice_number?.toString().toLowerCase().includes(searchTerm.toLowerCase()) ||
      new Date(s.created_at).toLocaleDateString().includes(searchTerm);
    return matchesSearch;
  });

  const handleCreateSuccess = (newSaleId) => {
    // Refresh list and open details for the new sale
    fetchSales();
    setDetailsSaleId(newSaleId);
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Top Header */}
      <header className="bg-surface border-b border-border sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Link
              to="/"
              className="w-9 h-9 rounded-lg bg-softGreen text-accent flex items-center justify-center font-bold text-lg hover:opacity-90"
            >
              K
            </Link>
            <div>
              <span className="text-lg font-bold text-primary tracking-tight">KiranaAI</span>
              <span className="hidden sm:inline-block ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-softGreen text-accent">
                {currentShop?.name || 'Sales'}
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-3">
            <Link
              to="/inventory"
              className="px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Inventory
            </Link>
            <Link
              to="/products"
              className="px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Products
            </Link>
            <Link
              to="/sales"
              className="px-3 py-1.5 border border-accent text-xs font-medium rounded-lg text-accent bg-softGreen"
            >
              Sales
            </Link>
            <span className="hidden md:inline-block text-xs font-medium text-secondary truncate max-w-xs pl-2">
              {user?.email}
            </span>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Page Title & Actions */}
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold text-primary">Sales</h1>
            <p className="text-xs text-secondary mt-0.5">
              View and create sales for the selected shop.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canCreate && (
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-border text-xs font-medium rounded-xl text-primary bg-white hover:bg-background transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Create Sale
              </button>
            )}
            <button
              type="button"
              onClick={fetchSales}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-border text-xs font-medium rounded-xl text-primary bg-white hover:bg-background transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 max-w-xs">
            <input
              type="text"
              placeholder="Search invoice..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-2 border border-border rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          </div>
        </div>

        {/* Content */}
        {loading && (
          <div className="text-center py-4">Loading sales…</div>
        )}
        {error && (
          <div className="p-4 bg-red-100 text-red-800 rounded mb-4">
            <AlertCircle className="inline-block mr-2" /> {error}
          </div>
        )}
        {!loading && !error && filteredSales.length === 0 && (
          <div className="text-center py-4 text-gray-600">No sales found.</div>
        )}
        {!loading && !error && filteredSales.length > 0 && (
          <table className="min-w-full table-auto border">
            <thead>
              <tr className="bg-gray-100">
                <th className="px-2 py-1">Invoice #</th>
                <th className="px-2 py-1">Date</th>
                <th className="px-2 py-1">Total</th>
                <th className="px-2 py-1">Payment Method</th>
                <th className="px-2 py-1">Status</th>
                <th className="px-2 py-1">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSales.map((sale) => (
                <tr key={sale.id} className="border-t">
                  <td className="px-2 py-1">{sale.invoice_number || '-'}</td>
                  <td className="px-2 py-1">{new Date(sale.created_at).toLocaleDateString()}</td>
                  <td className="px-2 py-1">₹{Number(sale.total_amount ?? 0).toFixed(2)}</td>
                  <td className="px-2 py-1">{sale.payment_method || '-'}</td>
                  <td className="px-2 py-1 capitalize">{sale.payment_status || '-'}</td>
                  <td className="px-2 py-1 text-center">
                    <button
                      onClick={() => setDetailsSaleId(sale.id)}
                      className="text-primary hover:underline"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>

      {/* Modals */}
      {isCreateOpen && (
        <CreateSaleModal
          isOpen={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          shopId={currentShop?.id}
          onSuccess={handleCreateSuccess}
        />
      )}
      {detailsSaleId && (
        <SaleDetailsModal
          saleId={detailsSaleId}
          shopId={currentShop?.id}
          isOpen={Boolean(detailsSaleId)}
          onClose={() => setDetailsSaleId(null)}
        />
      )}
    </div>
  );
}
