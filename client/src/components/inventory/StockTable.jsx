import React, { useState } from 'react';
import {
  Search,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Layers,
  Tag,
} from 'lucide-react';

export default function StockTable({
  products = [],
  loading = false,
  error = null,
  onRetry,
  isOwner = true,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [stockFilter, setStockFilter] = useState('ALL'); // 'ALL' | 'LOW' | 'OUT' | 'IN'
  const [expandedProductIds, setExpandedProductIds] = useState(new Set());

  // Derive unique categories from products
  const categories = React.useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      if (p.category) {
        map.set(p.category.id || p.category_id, p.category.name);
      } else if (p.category_name) {
        map.set(p.category_id, p.category_name);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [products]);

  const toggleExpand = (productId) => {
    setExpandedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  };

  // Filter products
  const filteredProducts = React.useMemo(() => {
    return products.filter((product) => {
      // Search
      const search = searchTerm.trim().toLowerCase();
      if (search) {
        const nameMatch = product.name?.toLowerCase().includes(search);
        const skuMatch = product.sku?.toLowerCase().includes(search);
        if (!nameMatch && !skuMatch) return false;
      }

      // Category filter
      if (selectedCategory !== 'ALL') {
        const catId = product.category_id || product.category?.id;
        if (catId !== selectedCategory) return false;
      }

      // Stock filter
      if (stockFilter === 'LOW' && product.stockStatus !== 'LOW_STOCK') {
        return false;
      }
      if (stockFilter === 'OUT' && product.stockStatus !== 'OUT_OF_STOCK') {
        return false;
      }
      if (stockFilter === 'IN' && product.stockStatus !== 'IN_STOCK') {
        return false;
      }

      return true;
    });
  }, [products, searchTerm, selectedCategory, stockFilter]);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'OUT_OF_STOCK':
        return (
          <span
            data-testid="badge-out-of-stock"
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-danger text-red-700"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            Out of Stock
          </span>
        );
      case 'LOW_STOCK':
        return (
          <span
            data-testid="badge-low-stock"
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-warning text-amber-800"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Low Stock
          </span>
        );
      case 'IN_STOCK':
      default:
        return (
          <span
            data-testid="badge-in-stock"
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-softGreen text-accent"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            In Stock
          </span>
        );
    }
  };

  const getBatchExpiryStatusBadge = (batchStatus, expiresOn) => {
    if (!expiresOn) {
      return (
        <span className="text-xs text-secondary italic">No expiry date</span>
      );
    }

    if (batchStatus === 'EXPIRED') {
      return (
        <span
          data-testid="batch-status-expired"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700"
        >
          Expired ({expiresOn})
        </span>
      );
    }
    if (batchStatus === 'EXPIRING_SOON') {
      return (
        <span
          data-testid="batch-status-expiring-soon"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800"
        >
          Expiring Soon ({expiresOn})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs text-secondary">
        <Calendar className="w-3.5 h-3.5 text-secondary" />
        {expiresOn}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="bg-surface rounded-2xl border border-border p-8 shadow-sm text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-accent border-t-transparent mb-3"></div>
        <p className="text-secondary text-sm">Loading inventory data...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="bg-danger/60 border border-red-200 text-red-800 rounded-2xl p-6 shadow-sm mb-6 flex flex-col sm:flex-row items-center justify-between gap-4"
        role="alert"
      >
        <div className="flex items-center gap-3">
          <AlertCircle className="w-6 h-6 text-red-600 flex-shrink-0" />
          <div>
            <h4 className="font-semibold text-sm">Failed to load stock data</h4>
            <p className="text-xs text-red-700 mt-0.5">{error}</p>
          </div>
        </div>
        {onRetry && (
          <button
            onClick={onRetry}
            className="px-4 py-1.5 bg-white text-xs font-medium rounded-lg border border-red-300 text-red-800 hover:bg-red-50 transition-colors shadow-sm"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
      {/* Search and Filters Toolbar */}
      <div className="p-4 sm:p-6 border-b border-border flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" />
          <input
            type="text"
            placeholder="Search by product name or SKU..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
            data-testid="search-input"
          />
        </div>

        {/* Filter controls */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {categories.length > 0 && (
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="text-xs font-medium bg-background border border-border rounded-xl px-3 py-2 text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="category-filter"
            >
              <option value="ALL">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex rounded-xl bg-background p-1 border border-border">
            <button
              type="button"
              onClick={() => setStockFilter('ALL')}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                stockFilter === 'ALL'
                  ? 'bg-surface text-primary shadow-xs font-semibold'
                  : 'text-secondary hover:text-primary'
              }`}
              data-testid="filter-all"
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('LOW')}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                stockFilter === 'LOW'
                  ? 'bg-warning text-amber-800 shadow-xs font-semibold'
                  : 'text-secondary hover:text-primary'
              }`}
              data-testid="filter-low"
            >
              Low Stock
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('OUT')}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                stockFilter === 'OUT'
                  ? 'bg-danger text-red-700 shadow-xs font-semibold'
                  : 'text-secondary hover:text-primary'
              }`}
              data-testid="filter-out"
            >
              Out of Stock
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('IN')}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                stockFilter === 'IN'
                  ? 'bg-softGreen text-accent shadow-xs font-semibold'
                  : 'text-secondary hover:text-primary'
              }`}
              data-testid="filter-in"
            >
              In Stock
            </button>
          </div>
        </div>
      </div>

      {/* Product Stock Table */}
      {filteredProducts.length === 0 ? (
        <div
          data-testid="empty-stock-state"
          className="p-12 text-center text-secondary"
        >
          <Layers className="w-10 h-10 mx-auto text-secondary/50 mb-3" />
          <h4 className="text-base font-semibold text-primary">No products found</h4>
          <p className="text-sm mt-1 max-w-sm mx-auto">
            {products.length === 0
              ? 'No products have been added to this store yet.'
              : 'No products match your search or filter criteria.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[64rem] table-auto border-collapse text-left text-sm" data-testid="stock-table">
            <thead>
              <tr className="border-b border-border bg-background/50 text-xs font-semibold text-secondary uppercase tracking-wider">
                <th className="py-3.5 px-4 w-10"></th>
                <th className="py-3.5 px-4">Product</th>
                <th className="py-3.5 px-4">SKU</th>
                <th className="py-3.5 px-4">Category</th>
                <th className="py-3.5 px-4 text-right">Min Stock</th>
                <th className="py-3.5 px-4 text-right">Available Stock</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-center">Batches</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredProducts.map((product) => {
                const isExpanded = expandedProductIds.has(product.id);
                const hasBatches = product.batches && product.batches.length > 0;

                return (
                  <React.Fragment key={product.id}>
                    <tr
                      data-testid={`product-row-${product.id}`}
                      className="hover:bg-background/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        {hasBatches ? (
                          <button
                            type="button"
                            aria-label={isExpanded ? 'Collapse batches' : 'Expand batches'}
                            onClick={() => toggleExpand(product.id)}
                            className="p-1 hover:bg-background rounded text-secondary"
                            data-testid={`expand-btn-${product.id}`}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        <div className="min-w-0 break-words font-semibold text-primary">{product.name}</div>
                        {product.unit && (
                          <div className="text-xs text-secondary mt-0.5">
                            Unit: {product.unit}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 break-all font-mono text-xs text-secondary">
                        {product.sku || '—'}
                      </td>
                      <td className="py-3 px-4 break-words text-xs text-secondary">
                        {product.category?.name || product.category_name || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-secondary">
                        {product.min_stock_level ?? 0}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`font-bold ${
                            product.stockStatus === 'OUT_OF_STOCK'
                              ? 'text-red-600'
                              : product.stockStatus === 'LOW_STOCK'
                              ? 'text-amber-700'
                              : 'text-accent'
                          }`}
                          data-testid={`stock-qty-${product.id}`}
                        >
                          {(product.sellableStock || 0).toLocaleString('en-IN', {
                            maximumFractionDigits: 3,
                          })}
                        </span>
                        {product.expiredStock > 0 && (
                          <div
                            className="text-xs text-red-500 mt-0.5"
                            data-testid={`expired-stock-qty-${product.id}`}
                          >
                            +{product.expiredStock} expired
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {getStatusBadge(product.stockStatus)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-background border border-border text-secondary">
                          {product.batches?.length || 0}
                        </span>
                      </td>
                    </tr>

                    {/* Expandable Batch Details */}
                    {isExpanded && hasBatches && (
                      <tr className="bg-background/30">
                        <td colSpan={8} className="py-3 px-6 sm:px-10 border-t border-dashed border-border">
                          <div className="bg-surface rounded-xl border border-border p-4 shadow-xs">
                            <div className="text-xs font-semibold text-secondary uppercase tracking-wider mb-2 flex items-center gap-1.5">
                              <Tag className="w-3.5 h-3.5 text-accent" />
                              Active Batches ({product.batches.length})
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[40rem] table-auto text-left text-xs" data-testid={`batch-table-${product.id}`}>
                                <thead>
                                  <tr className="text-secondary border-b border-border/80">
                                    <th className="pb-2 font-medium">Batch Reference</th>
                                    <th className="pb-2 font-medium">Mfg Date</th>
                                    <th className="pb-2 font-medium">Expiry Status</th>
                                    {isOwner && <th className="pb-2 text-right font-medium">Unit Cost</th>}
                                    <th className="pb-2 text-right font-medium">Available Qty</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/40">
                                  {product.batches.map((batch) => (
                                    <tr
                                      key={batch.id}
                                      data-testid={`batch-row-${batch.id}`}
                                      className={batch.isExpired ? 'opacity-70 bg-red-50/30' : ''}
                                    >
                                      <td className="py-2 break-all font-mono font-medium text-primary">
                                        {batch.batch_reference}
                                      </td>
                                      <td className="py-2 text-secondary">
                                        {batch.manufactured_on || '—'}
                                      </td>
                                      <td className="py-2">
                                        {getBatchExpiryStatusBadge(
                                          batch.expiryStatus,
                                          batch.expires_on
                                        )}
                                      </td>
                                      {isOwner && (
                                        <td className="py-2 text-right text-secondary">
                                          ₹{(batch.unit_purchase_cost || 0).toFixed(2)}
                                        </td>
                                      )}
                                      <td className="py-2 text-right font-semibold">
                                        <span
                                          className={
                                            batch.isExpired
                                              ? 'text-red-600 line-through'
                                              : 'text-primary'
                                          }
                                        >
                                          {Number(
                                            batch.current_available_quantity || 0
                                          ).toLocaleString('en-IN', {
                                            maximumFractionDigits: 3,
                                          })}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
