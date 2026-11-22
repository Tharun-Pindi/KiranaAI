import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Search,
  Filter,
  Eye,
  RefreshCw,
  AlertCircle,
  Package,
} from 'lucide-react';
import { useShop } from '../context/ShopContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiClient } from '../lib/api.js';
import CreatePurchaseModal from '../components/purchases/CreatePurchaseModal.jsx';
import PurchaseDetailsModal from '../components/purchases/PurchaseDetailsModal.jsx';
import ReceivePurchaseModal from '../components/purchases/ReceivePurchaseModal.jsx';

export default function PurchasesPage() {
  const { currentShop, currentMembership, hasPermission } = useShop();
  const isOwner = currentMembership?.role === 'owner';
  const { user } = useAuth();

  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [detailsPurchaseId, setDetailsPurchaseId] = useState(null);
  const [receivePurchase, setReceivePurchase] = useState(null);

  // Stale request guard
  const requestIdRef = useRef(0);

  const canCreate = hasPermission ? hasPermission('purchases', 'create') : false;
  const canReceive = hasPermission ? hasPermission('inventory', 'receive') : false;
  const canViewPurchases = hasPermission ? hasPermission('purchases', 'view') : false;

  const fetchPurchases = useCallback(async () => {
    if (!currentShop?.id) {
      setPurchases([]);
      return;
    }

    const currentReqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const res = await apiClient.get(`/purchases?shop_id=${currentShop.id}`);
      if (currentReqId === requestIdRef.current) {
        if (res?.data?.success) {
          setPurchases(res.data.data || []);
        } else {
          throw new Error('Failed to load purchase orders');
        }
      }
    } catch (err) {
      if (currentReqId === requestIdRef.current) {
        setError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Failed to load purchase orders',
        );
      }
    } finally {
      if (currentReqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentShop?.id]);

  useEffect(() => {
    fetchPurchases();
  }, [fetchPurchases]);

  // Search & Filter
  const filteredPurchases = purchases.filter((po) => {
    const matchesSearch =
      po.purchase_order_number
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      po.supplier?.name?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'ALL' || po.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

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
              <span className="text-lg font-bold text-primary tracking-tight">
                KiranaAI
              </span>
              <span className="hidden sm:inline-block ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-softGreen text-accent">
                {currentShop?.name || 'Purchases'}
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
              to="/suppliers"
              className="px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Suppliers
            </Link>
            <Link
              to="/purchases"
              className="px-3 py-1.5 border border-accent text-xs font-medium rounded-lg text-accent bg-softGreen"
            >
              Purchases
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
            <h1 className="text-2xl font-bold text-primary">Purchases</h1>
            <p className="text-xs text-secondary mt-0.5">
              Manage purchase orders, vendor invoices, and partial or full stock receipts.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchPurchases}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-border text-xs font-medium rounded-xl text-primary bg-white hover:bg-background transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            {canCreate && (
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-white text-xs font-medium rounded-xl hover:bg-primary-dark transition-colors shadow-sm"
                data-testid="create-purchase-btn"
              >
                <Plus className="w-4 h-4" />
                New Purchase Order
              </button>
            )}
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="bg-surface p-4 rounded-2xl border border-border shadow-xs flex items-center justify-between flex-wrap gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by PO number or supplier..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-border bg-background text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-secondary" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-background text-xs text-primary focus:outline-none focus:ring-1 focus:ring-accent"
            >
              <option value="ALL">All Statuses</option>
              <option value="ordered">Ordered</option>
              <option value="partially_received">Partially Received</option>
              <option value="received">Received</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            className="p-4 rounded-xl bg-danger border border-red-200 text-red-800 flex items-center justify-between text-xs"
            role="alert"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchPurchases}
              className="underline font-semibold hover:opacity-80"
            >
              Retry
            </button>
          </div>
        )}

        {/* Purchases Table */}
        <div className="bg-surface rounded-2xl border border-border shadow-xs overflow-hidden">
          {loading && purchases.length === 0 ? (
            <div className="text-center py-16 text-secondary text-xs">
              Loading purchase orders...
            </div>
          ) : filteredPurchases.length === 0 ? (
            <div className="text-center py-16 px-4 space-y-3">
              <Package className="w-10 h-10 text-secondary/40 mx-auto" />
              <h3 className="text-sm font-semibold text-primary">
                No purchase orders found
              </h3>
              <p className="text-xs text-secondary max-w-sm mx-auto">
                {searchTerm || statusFilter !== 'ALL'
                  ? 'No orders match your filter criteria.'
                  : 'Get started by creating your first vendor purchase order.'}
              </p>
              {canCreate && !searchTerm && statusFilter === 'ALL' && (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-white text-xs font-medium rounded-xl hover:bg-primary-dark transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Purchase Order
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-border text-left text-xs">
                <thead className="bg-background text-secondary uppercase font-semibold">
                  <tr>
                    <th className="px-5 py-3">PO Number</th>
                    <th className="px-5 py-3">Supplier</th>
                    <th className="px-5 py-3">Order Date</th>
                    {isOwner && <th className="px-5 py-3 text-right">Total Amount</th>}
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white text-primary">
                  {filteredPurchases.map((po) => (
                    <tr key={po.id} className="hover:bg-background/50 transition-colors">
                      <td className="px-5 py-3.5 font-semibold text-primary">
                        {po.purchase_order_number}
                      </td>
                      <td className="px-5 py-3.5">
                        {po.supplier?.name || 'N/A'}
                      </td>
                      <td className="px-5 py-3.5 text-secondary">
                        {new Date(po.ordered_at).toLocaleDateString()}
                      </td>
                      {isOwner && (
                        <td className="px-5 py-3.5 text-right font-bold text-accent">
                          ₹{Number(po.total_amount).toFixed(2)}
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        {getStatusBadge(po.status)}
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setDetailsPurchaseId(po.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border text-primary hover:bg-background transition-colors text-xs font-medium"
                          aria-label={`View details for ${po.purchase_order_number}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Details
                        </button>
                        {canReceive &&
                          (po.status === 'ordered' ||
                            po.status === 'partially_received') && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailsPurchaseId(null);
                                setReceivePurchase(po);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-softGreen text-accent hover:bg-emerald-200 transition-colors text-xs font-medium"
                            >
                              Receive
                            </button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Modals */}
      <CreatePurchaseModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        shopId={currentShop?.id}
        isOwner={isOwner}
        onSuccess={() => {
          fetchPurchases();
        }}
      />

      <PurchaseDetailsModal
        isOpen={Boolean(detailsPurchaseId)}
        onClose={() => setDetailsPurchaseId(null)}
        purchaseId={detailsPurchaseId}
        shopId={currentShop?.id}
        isOwner={isOwner}
        canReceive={canReceive}
        canUploadAttachments={canReceive}
        canViewAttachments={canViewPurchases}
        onOpenReceive={(po) => {
          setDetailsPurchaseId(null);
          setReceivePurchase(po);
        }}
      />

      <ReceivePurchaseModal
        isOpen={Boolean(receivePurchase)}
        onClose={() => setReceivePurchase(null)}
        purchase={receivePurchase}
        shopId={currentShop?.id}
        canUploadAttachments={canReceive}
        canViewAttachments={canViewPurchases}
        onSuccess={() => {
          fetchPurchases();
        }}
      />
    </div>
  );
}
