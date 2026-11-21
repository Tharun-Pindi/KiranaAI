import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  RefreshCw,
  AlertCircle,
  PackagePlus,
  CheckCircle2,
  SlidersHorizontal,
  AlertTriangle,
} from 'lucide-react';
import apiClient from '../lib/api.js';
import { supabase } from '../lib/supabase.js';
import { useShop } from '../context/ShopContext.jsx';
import InventoryOverview from '../components/inventory/InventoryOverview.jsx';
import StockTable from '../components/inventory/StockTable.jsx';
import ReceiveStockModal from '../components/inventory/ReceiveStockModal.jsx';
import StockAdjustmentModal from '../components/inventory/StockAdjustmentModal.jsx';
import DamagedStockModal from '../components/inventory/DamagedStockModal.jsx';
import StockMovementHistory from '../components/inventory/StockMovementHistory.jsx';

export default function InventoryPage() {
  const { user } = useAuth();
  const { currentShop, hasPermission } = useShop();
  const [products, setProducts] = useState([]);
  const [batches, setBatches] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modal open states
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [isDamagedModalOpen, setIsDamagedModalOpen] = useState(false);

  const [successFeedback, setSuccessFeedback] = useState(null);

  // Permission checks
  const canViewInventory = hasPermission ? hasPermission('inventory', 'view') : false;
  const canReceiveStock = hasPermission ? hasPermission('inventory', 'receive') : false;
  const canAdjustStock = hasPermission ? hasPermission('inventory', 'adjust') : false;
  const canRecordDamage = hasPermission ? hasPermission('inventory', 'damage') : false;

  // Request race condition and unmount tracker
  const requestIdRef = useRef(0);

  const fetchInventoryData = useCallback(
    async (shopId, abortSignal, requestId) => {
      if (!shopId) {
        setProducts([]);
        setBatches([]);
        setMovements([]);
        setLoading(false);
        return;
      }

      if (requestId === requestIdRef.current) {
        setLoading(true);
        setError(null);
      }

      try {
        // 1. Fetch products from the backend REST API
        const productsPromise = apiClient.get(`/products?shop_id=${shopId}`, {
          signal: abortSignal,
        });

        // 2. Fetch product batches directly from Supabase via authenticated RLS client
        const batchesPromise = supabase
          .from('product_batches')
          .select(
            'id, shop_id, product_id, batch_reference, manufactured_on, expires_on, unit_purchase_cost, initial_received_quantity, current_available_quantity, created_at'
          )
          .eq('shop_id', shopId);

        // 3. Fetch stock movements from Supabase via authenticated RLS client with batch relation
        const movementsPromise = supabase
          .from('stock_movements')
          .select(
            'id, shop_id, product_id, product_batch_id, movement_type, quantity_change, previous_quantity, resulting_quantity, unit_cost, reference_type, reference_id, reason, created_by, created_at, batch:product_batches(batch_reference)'
          )
          .eq('shop_id', shopId)
          .order('created_at', { ascending: false });

        const [productsRes, batchesRes, movementsRes] = await Promise.all([
          productsPromise,
          batchesPromise,
          movementsPromise,
        ]);

        if (batchesRes.error) {
          throw new Error(batchesRes.error.message || 'Failed to load batches');
        }

        if (movementsRes.error) {
          throw new Error(movementsRes.error.message || 'Failed to load stock movements');
        }

        // Stale response check: only commit if this is still the active request
        if (requestId === requestIdRef.current) {
          setProducts(productsRes.data?.data || []);
          setBatches(batchesRes.data || []);
          setMovements(movementsRes.data || []);
        }
      } catch (err) {
        // Ignore aborted requests
        if (
          err.name === 'CanceledError' ||
          err.code === 'ERR_CANCELED' ||
          err.name === 'AbortError'
        ) {
          return;
        }

        const msg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load inventory data';

        if (requestId === requestIdRef.current) {
          setError(msg);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    const currentId = ++requestIdRef.current;

    if (currentShop?.id) {
      fetchInventoryData(currentShop.id, controller.signal, currentId);
    } else {
      setProducts([]);
      setBatches([]);
      setMovements([]);
      setLoading(false);
    }

    return () => {
      controller.abort();
    };
  }, [currentShop?.id, fetchInventoryData]);

  const handleRefresh = () => {
    const controller = new AbortController();
    const currentId = ++requestIdRef.current;
    if (currentShop?.id) {
      fetchInventoryData(currentShop.id, controller.signal, currentId);
    }
  };

  // Helper date function
  // Returns 'EXPIRED' if expires_on < today, 'EXPIRING_SOON' if expires_on <= today + 30 days, else 'VALID'
  const getBatchExpiryStatus = (expiresOn) => {
    if (!expiresOn) return 'VALID';

    // Parse date safely at midnight local/UTC
    const expiryDate = new Date(`${expiresOn}T23:59:59.999Z`);
    const now = new Date();

    if (expiryDate.getTime() < now.getTime()) {
      return 'EXPIRED';
    }

    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    if (expiryDate.getTime() <= thirtyDaysFromNow.getTime()) {
      return 'EXPIRING_SOON';
    }

    return 'VALID';
  };

  // Calculate stock stats and aggregate per product
  const { enrichedProducts, metrics } = useMemo(() => {
    // Map batches by product_id
    const batchesByProduct = new Map();
    batches.forEach((b) => {
      const list = batchesByProduct.get(b.product_id) || [];
      const expiryStatus = getBatchExpiryStatus(b.expires_on);
      list.push({
        ...b,
        current_available_quantity: Number(b.current_available_quantity) || 0,
        unit_purchase_cost: Number(b.unit_purchase_cost) || 0,
        expiryStatus,
        isExpired: expiryStatus === 'EXPIRED',
        isExpiringSoon: expiryStatus === 'EXPIRING_SOON',
      });
      batchesByProduct.set(b.product_id, list);
    });

    let totalSellableStock = 0;
    let totalValuation = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let expiredBatchCount = 0;
    let expiringSoonBatchCount = 0;

    // Track batch counts across entire shop
    batches.forEach((b) => {
      const status = getBatchExpiryStatus(b.expires_on);
      if (status === 'EXPIRED') expiredBatchCount++;
      if (status === 'EXPIRING_SOON') expiringSoonBatchCount++;
    });

    const enriched = products.map((product) => {
      const productBatches = batchesByProduct.get(product.id) || [];

      // Sort batches by FEFO: expires_on ASC NULLS LAST
      productBatches.sort((a, b) => {
        if (!a.expires_on && !b.expires_on) return 0;
        if (!a.expires_on) return 1;
        if (!b.expires_on) return -1;
        return a.expires_on.localeCompare(b.expires_on);
      });

      // Sellable stock = sum of batches that are NOT expired
      let sellableStock = 0;
      let expiredStock = 0;
      let productValuation = 0;

      productBatches.forEach((b) => {
        if (b.isExpired) {
          expiredStock += b.current_available_quantity;
        } else {
          sellableStock += b.current_available_quantity;
          productValuation += b.current_available_quantity * b.unit_purchase_cost;
        }
      });

      const minStock = Number(product.min_stock_level) || 0;

      let stockStatus = 'IN_STOCK';
      if (sellableStock === 0) {
        stockStatus = 'OUT_OF_STOCK';
        outOfStockCount++;
      } else if (sellableStock <= minStock) {
        stockStatus = 'LOW_STOCK';
        lowStockCount++;
      }

      totalSellableStock += sellableStock;
      totalValuation += productValuation;

      return {
        ...product,
        batches: productBatches,
        sellableStock,
        expiredStock,
        valuation: productValuation,
        stockStatus,
      };
    });

    return {
      enrichedProducts: enriched,
      metrics: {
        totalSellableStock,
        totalValuation,
        lowStockCount,
        outOfStockCount,
        expiredBatchCount,
        expiringSoonBatchCount,
      },
    };
  }, [products, batches]);

  return (
    <div className="min-h-screen bg-background">
      {/* Top Header */}
      <header className="bg-surface border-b border-border sticky top-0 z-10 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Link
              to="/"
              className="p-1.5 rounded-lg hover:bg-background text-secondary transition-colors"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-primary tracking-tight">
                  Inventory Management
                </h1>
                <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-softGreen text-accent">
                  {currentShop?.name || 'Active Store'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Receive Stock */}
            {canReceiveStock ? (
              <button
                type="button"
                onClick={() => setIsReceiveModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white text-xs font-medium rounded-lg hover:bg-accent/95 shadow-xs transition-colors"
                data-testid="receive-stock-btn"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Receive Stock</span>
              </button>
            ) : (
              <div
                title="Staff permission 'inventory.receive' required"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-400 text-xs font-medium rounded-lg cursor-not-allowed border border-gray-200"
                data-testid="receive-stock-btn-disabled"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Receive Stock</span>
              </div>
            )}

            {/* Adjust Stock */}
            {canAdjustStock ? (
              <button
                type="button"
                onClick={() => setIsAdjustModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-border text-primary text-xs font-medium rounded-lg hover:bg-background shadow-xs transition-colors"
                data-testid="adjust-stock-btn"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
                <span>Adjust Stock</span>
              </button>
            ) : (
              <div
                title="Staff permission 'inventory.adjust' required"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-400 text-xs font-medium rounded-lg cursor-not-allowed border border-gray-200"
                data-testid="adjust-stock-btn-disabled"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Adjust Stock</span>
              </div>
            )}

            {/* Record Damaged Stock */}
            {canRecordDamage ? (
              <button
                type="button"
                onClick={() => setIsDamagedModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-border text-red-700 text-xs font-medium rounded-lg hover:bg-red-50/50 shadow-xs transition-colors"
                data-testid="damaged-stock-btn"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                <span>Record Damage</span>
              </button>
            ) : (
              <div
                title="Staff permission 'inventory.damage' required"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-400 text-xs font-medium rounded-lg cursor-not-allowed border border-gray-200"
                data-testid="damaged-stock-btn-disabled"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Record Damage</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <Link
              to="/products"
              className="inline-flex items-center px-3 py-1.5 border border-border text-xs font-medium rounded-lg text-primary bg-white hover:bg-background transition-colors"
            >
              Manage Catalog
            </Link>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Success Alert */}
        {successFeedback && (
          <div
            className="mb-6 p-4 rounded-xl bg-softGreen border border-accent/20 text-accent text-xs flex items-center justify-between"
            role="alert"
            data-testid="receive-success-alert"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-accent" />
              <span className="font-medium">{successFeedback}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessFeedback(null)}
              className="text-accent hover:text-accent/80 font-bold ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Metric Overview Cards */}
        <InventoryOverview metrics={metrics} loading={loading} />

        {/* Stock List Table */}
        <div className="mb-8">
          <StockTable
            products={enrichedProducts}
            loading={loading}
            error={error}
            onRetry={handleRefresh}
          />
        </div>

        {/* Stock Movement History Section */}
        {canViewInventory ? (
          <StockMovementHistory
            movements={movements}
            products={products}
            loading={loading}
            error={error}
            onRetry={handleRefresh}
          />
        ) : (
          <div
            className="bg-surface rounded-2xl border border-border p-6 shadow-sm text-center"
            data-testid="movements-permission-restricted"
          >
            <AlertCircle className="w-8 h-8 text-secondary/50 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-primary">Access Restricted</h4>
            <p className="text-xs text-secondary mt-1">
              Staff permission 'inventory.view' is required to view stock movement history.
            </p>
          </div>
        )}

        {/* Receive Stock Modal */}
        <ReceiveStockModal
          isOpen={isReceiveModalOpen}
          onClose={() => setIsReceiveModalOpen(false)}
          shopId={currentShop?.id}
          userId={user?.id}
          products={products}
          onSuccess={() => {
            setSuccessFeedback('Stock received successfully. Inventory has been updated.');
            handleRefresh();
          }}
        />

        {/* Stock Adjustment Modal */}
        <StockAdjustmentModal
          isOpen={isAdjustModalOpen}
          onClose={() => setIsAdjustModalOpen(false)}
          shopId={currentShop?.id}
          userId={user?.id}
          products={enrichedProducts}
          onSuccess={() => {
            setSuccessFeedback('Stock adjusted successfully. Inventory has been updated.');
            handleRefresh();
          }}
        />

        {/* Damaged Stock Modal */}
        <DamagedStockModal
          isOpen={isDamagedModalOpen}
          onClose={() => setIsDamagedModalOpen(false)}
          shopId={currentShop?.id}
          userId={user?.id}
          products={enrichedProducts}
          onSuccess={() => {
            setSuccessFeedback('Damaged stock recorded successfully. Inventory has been updated.');
            handleRefresh();
          }}
        />
      </main>
    </div>
  );
}
