import React, { useState, useMemo } from 'react';
import {
  History,
  Search,
  Filter,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
  AlertCircle,
  PackageCheck,
  ChevronDown,
} from 'lucide-react';

export const MOVEMENT_TYPE_LABELS = Object.freeze({
  stock_received: 'Stock Received',
  sale_deduction: 'Sale Deduction',
  manual_adjustment: 'Manual Adjustment',
  damaged_stock: 'Damaged Stock',
  customer_return: 'Customer Return',
  supplier_return: 'Supplier Return',
  stock_reconciliation: 'Stock Reconciliation',
});

export default function StockMovementHistory({
  movements = [],
  products = [],
  loading = false,
  error = null,
  onRetry,
}) {
  const [selectedProduct, setSelectedProduct] = useState('ALL');
  const [selectedType, setSelectedType] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Map product names by product_id
  const productNameMap = useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      map.set(p.id, p.name);
    });
    return map;
  }, [products]);

  // Filtered movements
  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      // Filter by product
      if (selectedProduct !== 'ALL' && m.product_id !== selectedProduct) {
        return false;
      }

      // Filter by movement type
      if (selectedType !== 'ALL' && m.movement_type !== selectedType) {
        return false;
      }

      // Date range filtering
      if (startDate) {
        const moveDate = new Date(m.created_at).toISOString().slice(0, 10);
        if (moveDate < startDate) return false;
      }
      if (endDate) {
        const moveDate = new Date(m.created_at).toISOString().slice(0, 10);
        if (moveDate > endDate) return false;
      }

      return true;
    });
  }, [movements, selectedProduct, selectedType, startDate, endDate]);

  const hasActiveFilters =
    selectedProduct !== 'ALL' ||
    selectedType !== 'ALL' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const handleClearFilters = () => {
    setSelectedProduct('ALL');
    setSelectedType('ALL');
    setStartDate('');
    setEndDate('');
  };

  const formatDateTime = (timestamp) => {
    if (!timestamp) return '—';
    try {
      const date = new Date(timestamp);
      return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
    } catch {
      return timestamp;
    }
  };

  const getMovementTypeBadge = (type) => {
    const label = MOVEMENT_TYPE_LABELS[type] || type;
    switch (type) {
      case 'stock_received':
      case 'customer_return':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-softGreen text-accent">
            {label}
          </span>
        );
      case 'sale_deduction':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-softBlue text-blue-700">
            {label}
          </span>
        );
      case 'damaged_stock':
      case 'supplier_return':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-danger text-red-700">
            {label}
          </span>
        );
      case 'manual_adjustment':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
            {label}
          </span>
        );
      case 'stock_reconciliation':
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            {label}
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="bg-surface rounded-2xl border border-border p-8 shadow-sm text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-accent border-t-transparent mb-3"></div>
        <p className="text-secondary text-sm">Loading stock movement history...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="bg-danger/60 border border-red-200 text-red-800 rounded-2xl p-6 shadow-sm mb-6 flex flex-col sm:flex-row items-center justify-between gap-4"
        role="alert"
        data-testid="movements-error-banner"
      >
        <div className="flex items-center gap-3">
          <AlertCircle className="w-6 h-6 text-red-600 flex-shrink-0" />
          <div>
            <h4 className="font-semibold text-sm">Failed to load stock movements</h4>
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
    <div
      className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden"
      data-testid="stock-movement-history-section"
    >
      {/* Section Header & Toolbar */}
      <div className="p-4 sm:p-6 border-b border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-softGreen text-accent flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-primary">Stock Movement History</h3>
              <p className="text-xs text-secondary">
                Immutable audit trail of all receipts, allocations, adjustments, and deductions
              </p>
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-secondary hover:text-primary rounded-lg border border-border hover:bg-background transition-colors w-fit"
              data-testid="clear-filters-btn"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Filters
            </button>
          )}
        </div>

        {/* Filter Controls Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Product Filter */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1">
              Product
            </label>
            <select
              value={selectedProduct}
              onChange={(e) => setSelectedProduct(e.target.value)}
              className="w-full text-xs font-medium bg-background border border-border rounded-xl px-3 py-2 text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="movement-product-filter"
            >
              <option value="ALL">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Movement Type Filter */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1">
              Movement Type
            </label>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full text-xs font-medium bg-background border border-border rounded-xl px-3 py-2 text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="movement-type-filter"
            >
              <option value="ALL">All Movement Types</option>
              {Object.entries(MOVEMENT_TYPE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Start Date */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full text-xs bg-background border border-border rounded-xl px-3 py-2 text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="movement-start-date"
            />
          </div>

          {/* End Date */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1">
              To Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full text-xs bg-background border border-border rounded-xl px-3 py-2 text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="movement-end-date"
            />
          </div>
        </div>
      </div>

      {/* Movements Table */}
      {filteredMovements.length === 0 ? (
        <div
          data-testid="empty-movements-state"
          className="p-12 text-center text-secondary"
        >
          <History className="w-10 h-10 mx-auto text-secondary/40 mb-3" />
          <h4 className="text-base font-semibold text-primary">No movement records found</h4>
          <p className="text-sm mt-1 max-w-sm mx-auto">
            {movements.length === 0
              ? 'No stock movements have been recorded for this store yet.'
              : 'No movements match the selected filters.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className="w-full min-w-[72rem] table-auto border-collapse text-left text-sm"
            data-testid="movements-table"
          >
            <thead>
              <tr className="border-b border-border bg-background/50 text-xs font-semibold text-secondary uppercase tracking-wider">
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Movement Type</th>
                <th className="py-3 px-4 text-right">Quantity Change</th>
                <th className="py-3 px-4 text-right">Previous → Resulting</th>
                <th className="py-3 px-4">Batch Reference</th>
                <th className="py-3 px-4">Reason / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredMovements.map((movement) => {
                const isPositive = Number(movement.quantity_change) > 0;
                const productName =
                  movement.product?.name ||
                  productNameMap.get(movement.product_id) ||
                  movement.product_id;

                const batchRef =
                  movement.batch?.batch_reference ||
                  movement.product_batch?.batch_reference ||
                  movement.batch_reference ||
                  (movement.product_batch_id ? 'Targeted batch' : '—');

                return (
                  <tr
                    key={movement.id}
                    data-testid={`movement-row-${movement.id}`}
                    className="hover:bg-background/40 transition-colors"
                  >
                    {/* Timestamp */}
                    <td className="py-3 px-4 text-xs font-medium text-primary whitespace-nowrap">
                      {formatDateTime(movement.created_at)}
                    </td>

                    {/* Product Name */}
                    <td className="py-3 px-4 break-words font-semibold text-primary">
                      {productName}
                    </td>

                    {/* Movement Type */}
                    <td className="py-3 px-4">
                      {getMovementTypeBadge(movement.movement_type)}
                    </td>

                    {/* Quantity Change */}
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-bold text-xs px-2 py-0.5 rounded-md ${
                          isPositive
                            ? 'bg-softGreen text-accent'
                            : 'bg-danger text-red-700'
                        }`}
                        data-testid={`qty-change-${movement.id}`}
                      >
                        {isPositive ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {isPositive ? `+${movement.quantity_change}` : movement.quantity_change}
                      </span>
                    </td>

                    {/* Previous -> Resulting Snapshot */}
                    <td className="py-3 px-4 text-right text-xs text-secondary whitespace-nowrap">
                      <span>{movement.previous_quantity ?? 0}</span>
                      <span className="mx-1 text-gray-400">→</span>
                      <span className="font-semibold text-primary">
                        {movement.resulting_quantity ?? 0}
                      </span>
                    </td>

                    {/* Batch Reference */}
                    <td className="py-3 px-4 break-all font-mono text-xs text-secondary">
                      {batchRef}
                    </td>

                    {/* Reason */}
                    <td className="py-3 px-4 text-xs text-secondary max-w-xs truncate" title={movement.reason || ''}>
                      {movement.reason || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
