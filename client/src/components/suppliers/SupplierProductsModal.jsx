import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, AlertCircle, CheckCircle } from "lucide-react";
import { apiClient } from "../../lib/api";

/**
 * Modal for viewing and adding product‑supplier associations.
 * Props:
 *   - isOpen: boolean – controls visibility
 *   - onClose: () => void – called to dismiss the modal
 *   - supplier: object – the supplier record (must contain `id` and `name`)
 *   - shopId: string – UUID of the current shop
 *   - canManage: boolean – if true, allow adding new associations
 */
export default function SupplierProductsModal({
  isOpen,
  onClose,
  supplier,
  shopId,
  canManage,
  isOwner = false,
}) {
  // ----- state for data fetching -----
  const [associations, setAssociations] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadingAssoc, setLoadingAssoc] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  // ----- state for the add‑association form -----
  const [selectedProductId, setSelectedProductId] = useState("");
  const [supplierSku, setSupplierSku] = useState("");
  const [lastPurchaseCost, setLastPurchaseCost] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("");
  const [isPreferred, setIsPreferred] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  // request guards to avoid stale updates
  const assocRequestIdRef = useRef(0);
  const prodRequestIdRef = useRef(0);

  // ----- helpers -----
  const resetForm = () => {
    setSelectedProductId("");
    setSupplierSku("");
    setLastPurchaseCost("");
    setLeadTimeDays("");
    setIsPreferred(false);
    setFormError(null);
  };

  const fetchAssociations = useCallback(async () => {
    if (!shopId || !supplier?.id) return;
    const requestId = ++assocRequestIdRef.current;
    setLoadingAssoc(true);
    setFetchError(null);
    try {
      const response = await apiClient.get(
        `/suppliers/${supplier.id}/products?shop_id=${shopId}`
      );
      const data = response?.data?.data || [];
      // guard against stale response
      if (isOpen && requestId === assocRequestIdRef.current) {
        setAssociations(data);
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || "Failed to load associations";
      if (isOpen && requestId === assocRequestIdRef.current) {
        setFetchError(msg);
      }
      // rethrow so caller can handle refresh error separately
      throw err;
    } finally {
      if (isOpen && requestId === assocRequestIdRef.current) {
        setLoadingAssoc(false);
      }
    }
  }, [isOpen, shopId, supplier?.id]);

  const fetchProducts = useCallback(async () => {
    if (!shopId) return;
    const requestId = ++prodRequestIdRef.current;
    setLoadingProducts(true);
    setFetchError(null);
    try {
      const response = await apiClient.get(`/products?shop_id=${shopId}`);
      const data = response?.data?.data || [];
      if (isOpen && requestId === prodRequestIdRef.current) {
        setProducts(data);
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || "Failed to load products";
      if (isOpen && requestId === prodRequestIdRef.current) {
        setFetchError(msg);
      }
    } finally {
      if (isOpen && requestId === prodRequestIdRef.current) {
        setLoadingProducts(false);
      }
    }
  }, [isOpen, shopId]);

  // ----- effect: load data when modal opens or when shop/supplier changes -----
  useEffect(() => {
    const assocRequestIdRefForCleanup = assocRequestIdRef;
    const prodRequestIdRefForCleanup = prodRequestIdRef;

    // Invalidate any prior requests when dependencies change or modal closes
    assocRequestIdRef.current++;
    prodRequestIdRef.current++;

    if (isOpen) {
      setSuccessMessage(null);
      fetchAssociations().catch(() => {});
      fetchProducts();
    }
    // Cleanup on unmount or when deps change
    return () => {
      assocRequestIdRefForCleanup.current++;
      prodRequestIdRefForCleanup.current++;
    };
  }, [isOpen, supplier?.id, shopId, fetchAssociations, fetchProducts]);

  // ----- submission handler -----
  const handleAddAssociation = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!selectedProductId) {
      setFormError("Please select a product");
      return;
    }
    // Validate numeric fields explicitly
    if (isOwner && lastPurchaseCost !== "") {
      const num = Number(lastPurchaseCost);
      if (!Number.isFinite(num) || num < 0) {
        setFormError("Last purchase cost must be a non‑negative number");
        return;
      }
    }
    if (leadTimeDays !== "") {
      const num = Number(leadTimeDays);
      if (!Number.isInteger(num) || num < 0) {
        setFormError("Lead time days must be a non‑negative integer");
        return;
      }
    }

    setSubmitting(true);
    setFormError(null);
    setSuccessMessage(null);
    try {
      const payload = {
        shop_id: shopId,
        product_id: selectedProductId,
      };
      if (supplierSku.trim()) payload.supplier_sku = supplierSku.trim();
      if (isOwner && lastPurchaseCost !== "") {
        payload.last_purchase_cost = Number(lastPurchaseCost);
      }
      if (leadTimeDays !== "") payload.lead_time_days = Number(leadTimeDays);
      if (isPreferred) payload.is_preferred = true;

      await apiClient.post(
        `/suppliers/${supplier.id}/products?shop_id=${shopId}`,
        payload
      );

      setSuccessMessage("Association added successfully");
      resetForm();
      // Refresh list – keep success message even if refresh fails
      try {
        await fetchAssociations();
      } catch (refreshErr) {
        const msg =
          refreshErr?.response?.data?.error?.message || refreshErr?.message || "Failed to refresh associations";
        setFormError(msg);
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || "Failed to add association";
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // ----- derived lists -----
  const associatedProductIds = new Set(
    associations.map((a) => a.product_id)
  );
  const availableProducts = products.filter(
    (p) => !associatedProductIds.has(p.id)
  );

  // helper to resolve product for an association
  const resolveProduct = (assoc) =>
    products.find((p) => p.id === assoc.product_id) || {};

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supplier-products-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-3xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-border">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center shrink-0">
              <span className="text-sm font-medium">{supplier?.name?.[0] ?? "S"}</span>
            </div>
            <h2 id="supplier-products-title" className="min-w-0 break-words text-base font-bold text-primary">
              {supplier?.name ?? "Supplier"} – Product Associations
            </h2>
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
        {/* Body */}
        <div className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 flex-1">
          {/* Success / error messages */}
          {successMessage && (
            <div className="p-3 rounded-xl bg-success border border-green-200 text-green-800 flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              <span>{successMessage}</span>
            </div>
          )}
          {fetchError && (
            <div className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5" />
              <span>{fetchError}</span>
            </div>
          )}

          {/* Association list */}
          <section>
            <h3 className="text-lg font-semibold mb-2">Associated Products</h3>
            {loadingAssoc ? (
              <p className="text-center text-primary">Loading associations…</p>
            ) : associations.length === 0 ? (
              <p className="text-center text-muted">No products associated.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[48rem] table-auto border border-border">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="px-4 py-2 text-left">Product</th>
                      <th className="px-4 py-2 text-left">Supplier SKU</th>
                      {isOwner && (
                        <th className="px-4 py-2 text-left">
                          Last Purchase Cost
                        </th>
                      )}
                      <th className="px-4 py-2 text-left">Lead Time (days)</th>
                      <th className="px-4 py-2 text-left">Preferred</th>
                    </tr>
                  </thead>
                  <tbody>
                    {associations.map((assoc) => {
                      const prod = resolveProduct(assoc);
                      return (
                        <tr key={assoc.id || `${assoc.supplier_id}-${assoc.product_id}`} className="border-t border-border">
                          <td className="px-4 py-2">
                            <div className="break-words">{prod.name ?? "-"}</div>
                            {prod.sku && (
                              <div className="break-all text-xs text-secondary">
                                SKU: {prod.sku}
                              </div>
                            )}
                          </td>
                          <td className="break-all px-4 py-2">{assoc.supplier_sku ?? "-"}</td>
                          {isOwner && (
                            <td className="px-4 py-2">
                              {assoc.last_purchase_cost ?? "-"}
                            </td>
                          )}
                          <td className="px-4 py-2">{assoc.lead_time_days ?? "-"}</td>
                          <td className="px-4 py-2">{assoc.is_preferred ? "Yes" : "No"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Add association form – only when allowed */}
          {canManage && (
            <section className="mt-6 border-t border-border pt-4">
              <h3 className="text-lg font-semibold mb-2">Add Product Association</h3>
              <form onSubmit={handleAddAssociation} className="space-y-4" noValidate>
                {formError && (
                  <div className="p-3 rounded-xl bg-danger border border-red-200 text-red-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}
                <div>
                  <label htmlFor="product-select" className="block text-sm font-medium mb-1">Product *</label>
                  <select
                    id="product-select"
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="w-full border border-border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-accent"
                    required
                  >
                    <option value="">Select a product</option>
                    {availableProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}{p.sku ? ` (SKU ${p.sku})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Supplier SKU (optional)</label>
                  <input
                    type="text"
                    value={supplierSku}
                    onChange={(e) => setSupplierSku(e.target.value)}
                    className="w-full border border-border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
                {isOwner && (
                  <div>
                    <label className="block text-sm font-medium mb-1">
                      Last Purchase Cost (optional)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={lastPurchaseCost}
                      onChange={(e) => setLastPurchaseCost(e.target.value)}
                      className="w-full border border-border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium mb-1">Lead Time Days (optional)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={leadTimeDays}
                    onChange={(e) => setLeadTimeDays(e.target.value)}
                    className="w-full border border-border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="preferred"
                    checked={isPreferred}
                    onChange={(e) => setIsPreferred(e.target.checked)}
                    className="mr-2"
                  />
                  <label htmlFor="preferred" className="text-sm font-medium">
                    Mark as preferred supplier
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 mt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-4 py-2 bg-primary text-white rounded hover:bg-primary-dark disabled:opacity-50"
                  >
                    {submitting ? "Adding…" : "Add Association"}
                  </button>
                  <button
                    type="button"
                    onClick={resetForm}
                    disabled={submitting}
                    className="w-full sm:w-auto px-4 py-2 bg-gray-200 text-gray-800 rounded hover:bg-gray-300 disabled:opacity-50"
                  >
                    Reset
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
