import React, { useEffect, useState, useCallback, useRef } from "react";
import { Pencil, Archive as ArchiveIcon } from "lucide-react";
import apiClient from "../lib/api.js";
import { useShop } from "../context/ShopContext.jsx";

export default function ProductsPage() {
  const requestIdRef = useRef(0);
  const categoryRequestIdRef = useRef(0);
  const { currentShop, currentMembership, hasPermission } = useShop();
  const isOwner = currentMembership?.role === "owner";
  const canManage = isOwner || hasPermission("products", "manage");

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState(null);
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category_id: "",
    sku: "",
    barcode: "",
    unit: "",
    selling_price: "",
    purchase_cost: "",
    min_stock_level: "",
  });
  const [formErrors, setFormErrors] = useState({});
  const [submitLoading, setSubmitLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [archiveModalProduct, setArchiveModalProduct] = useState(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState(null);

  const startEdit = (product) => {
    setEditMode(true);
    setEditingProduct(product);
    setFormData({
      name: product.name || "",
      description: product.description || "",
      category_id: product.category_id || "",
      sku: product.sku || "",
      barcode: product.barcode || "",
      unit: product.unit || "",
      selling_price: product.selling_price?.toString() || "",
      purchase_cost: isOwner ? product.purchase_cost?.toString() || "" : "",
      min_stock_level: product.min_stock_level?.toString() || "",
    });
    setShowAddModal(true);
    setFormErrors({});
    setSuccessMessage("");
  };

  const handleAddClick = () => {
    setEditMode(false);
    setEditingProduct(null);
    if (!currentShop?.id) {
      setError("No active shop selected");
      return;
    }
    setShowAddModal(true);
    setFormErrors({});
    setSuccessMessage("");
    // reset form fields for new product
    setFormData({
      name: "",
      description: "",
      category_id: "",
      sku: "",
      barcode: "",
      unit: "",
      selling_price: "",
      purchase_cost: "",
      min_stock_level: "",
    });
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const fetchProducts = useCallback(async (shopId, abortSignal, requestId) => {
    if (requestId === requestIdRef.current) setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get(`/products?shop_id=${shopId}`, { signal: abortSignal });
      const data = response.data?.data || [];
      if (requestId === requestIdRef.current) setProducts(data);
    } catch (err) {
      if (err.name === "CanceledError" || err.code === "ERR_CANCELED") return;
      const msg = err?.response?.data?.error?.message || err?.message || "Failed to load products";
      if (requestId === requestIdRef.current) setError(msg);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, []);

  const fetchCategories = useCallback(async (shopId, abortSignal, requestId) => {
    if (requestId === categoryRequestIdRef.current) {
      setCategoriesLoading(true);
      setCategoriesError(null);
    }
    try {
      const response = await apiClient.get(`/categories?shop_id=${shopId}`, { signal: abortSignal });
      const data = response.data?.data || [];
      if (requestId === categoryRequestIdRef.current) setCategories(data);
    } catch (err) {
      if (err.name === "CanceledError" || err.code === "ERR_CANCELED") return;
      const msg = err?.response?.data?.error?.message || err?.message || "Failed to load categories";
      if (requestId === categoryRequestIdRef.current) setCategoriesError(msg);
    } finally {
      if (requestId === categoryRequestIdRef.current) setCategoriesLoading(false);
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!currentShop?.id) {
      setError("No active shop selected");
      return;
    }
    const errors = {};
    if (!formData.name.trim()) errors.name = "Name is required";
    if (!formData.unit.trim()) errors.unit = "Unit is required";
    const selling = parseFloat(formData.selling_price);
    if (formData.selling_price && (isNaN(selling) || selling < 0)) errors.selling_price = "Must be a non‑negative number";
    const purchase = parseFloat(formData.purchase_cost);
    if (isOwner && formData.purchase_cost && (isNaN(purchase) || purchase < 0)) errors.purchase_cost = "Must be a non‑negative number";
    const minStock = parseFloat(formData.min_stock_level);
    if (formData.min_stock_level && (isNaN(minStock) || minStock < 0)) errors.min_stock_level = "Must be a non‑negative number";
    if (Object.keys(errors).length) {
      setFormErrors(errors);
      return;
    }
    setFormErrors({});
    setSubmitLoading(true);
    setError(null);
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description || null,
        category_id: formData.category_id || null,
        sku: formData.sku || null,
        barcode: formData.barcode || null,
        unit: formData.unit.trim() || "piece",
        selling_price: formData.selling_price ? parseFloat(formData.selling_price) : undefined,
        // include purchase_cost only for owners
        ...(isOwner && formData.purchase_cost !== "" ? { purchase_cost: parseFloat(formData.purchase_cost) } : {}),
        min_stock_level: formData.min_stock_level ? parseFloat(formData.min_stock_level) : undefined,
      };
      // remove undefined fields
      Object.keys(payload).forEach((k) => payload[k] === undefined && delete payload[k]);
      if (editMode && editingProduct) {
        await apiClient.patch(`/products/${editingProduct.id}?shop_id=${currentShop.id}`, payload);
        setSuccessMessage("Product updated successfully");
      } else {
        await apiClient.post("/products", { ...payload, shop_id: currentShop.id });
        setSuccessMessage("Product added successfully");
      }
      setShowAddModal(false);
      setArchiveModalProduct(null);
      setArchiveError(null);
      // refresh list
      requestIdRef.current += 1;
      const controller = new AbortController();
      fetchProducts(currentShop.id, controller.signal, requestIdRef.current);
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || (editMode ? "Failed to update product" : "Failed to add product");
      setError(msg);
    } finally {
      setSubmitLoading(false);
      if (editMode) {
        setEditMode(false);
        setEditingProduct(null);
      }
    }
  };

  useEffect(() => {
    requestIdRef.current += 1;
    categoryRequestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    const currentCategoryRequestId = categoryRequestIdRef.current;
    if (!currentShop?.id) {
      setProducts([]);
      setCategories([]);
      setCategoriesLoading(false);
      setCategoriesError(null);
      setLoading(false);
      setError(null);
      setShowAddModal(false);
      setArchiveModalProduct(null);
      setArchiveError(null);
      // Reset form state when shop changes or is cleared
      setFormData({
        name: "",
        description: "",
        category_id: "",
        sku: "",
        barcode: "",
        unit: "",
        selling_price: "",
        purchase_cost: "",
        min_stock_level: "",
      });
      setFormErrors({});
      setSuccessMessage("");
      return;
    }
    setProducts([]);
    setCategories([]);
    setCategoriesLoading(false);
    setCategoriesError(null);
    setError(null);
    setShowAddModal(false);
    // Reset form state when switching shops
    setFormData({
      name: "",
      description: "",
      category_id: "",
      sku: "",
      barcode: "",
      unit: "",
      selling_price: "",
      purchase_cost: "",
      min_stock_level: "",
    });
    setFormErrors({});
    setSuccessMessage("");
    const controller = new AbortController();
    fetchProducts(currentShop.id, controller.signal, currentRequestId);
    fetchCategories(currentShop.id, controller.signal, currentCategoryRequestId);
    return () => {
      controller.abort();
    };
  }, [currentShop?.id, fetchProducts, fetchCategories]);

  const handleOpenArchiveModal = (product) => {
    setArchiveError(null);
    setArchiveModalProduct(product);
  };

  const handleCloseArchiveModal = () => {
    if (archiveLoading) return;
    setArchiveModalProduct(null);
    setArchiveError(null);
  };

  const handleConfirmArchive = async () => {
    if (!currentShop?.id) {
      setArchiveError("No active shop selected");
      return;
    }
    if (!archiveModalProduct?.id) {
      setArchiveError("Product ID is required");
      return;
    }
    if (archiveLoading) return;

    setArchiveLoading(true);
    setArchiveError(null);
    try {
      await apiClient.patch(`/products/${archiveModalProduct.id}/archive?shop_id=${currentShop.id}`);
      setError("");
      setSuccessMessage("Product archived successfully");
      setArchiveModalProduct(null);
      requestIdRef.current += 1;
      const controller = new AbortController();
      await fetchProducts(currentShop.id, controller.signal, requestIdRef.current);
    } catch (err) {
      const message = err?.response?.data?.error?.message || err?.message || "Failed to archive product";
      setArchiveError(message);
    } finally {
      setArchiveLoading(false);
    }
  };

  const filtered = products.filter((p) => {
    const term = search.toLowerCase();
    return (
      p.name?.toLowerCase().includes(term) ||
      p.sku?.toLowerCase().includes(term) ||
      p.barcode?.toLowerCase().includes(term)
    );
  });

  return (
    <div className="p-4 bg-background min-h-screen">
      <div className="max-w-7xl mx-auto space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h1 className="text-2xl font-semibold text-primary min-w-0 break-words">Products</h1>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <input
              type="text"
              placeholder="Search by name, SKU or barcode"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-64 md:w-80 rounded border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent min-w-0"
            />
            {canManage && (
              <button
                className="w-full sm:w-auto shrink-0 px-4 py-2 bg-accent text-white rounded hover:bg-accent/90 transition text-sm font-medium whitespace-nowrap"
                onClick={handleAddClick}
              >
                Add Product
              </button>
            )}
          </div>
        </div>

      {loading && <div className="text-center py-4 text-primary">Loading products…</div>}
      {error && <div className="text-center py-4 text-red-600">{error}</div>}
      {successMessage && !showAddModal && (
        <div role="status" className="text-center py-4 text-green-600">
          {successMessage}
        </div>
      )}

      {/* Add Product Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black bg-opacity-50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-lg bg-surface">
            <div className="shrink-0 border-b border-border p-4 sm:p-6">
              <h2 id="product-modal-title" className="break-words text-xl font-semibold">
                {editMode ? "Edit Product" : "Add Product"}
              </h2>
            </div>
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6">
                {successMessage && <div className="mb-2 text-green-600">{successMessage}</div>}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {isOwner && (
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="purchase_cost">Purchase Cost</label>
                    <input
                      id="purchase_cost"
                      name="purchase_cost"
                      type="number"
                      step="0.01"
                      value={formData.purchase_cost}
                      onChange={handleInputChange}
                      className={`w-full border rounded px-2 py-1 ${formErrors.purchase_cost ? 'border-red-500' : 'border-border'}`}
                    />
                    {formErrors.purchase_cost && <p className="text-red-600 text-xs">{formErrors.purchase_cost}</p>}
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium mb-1" htmlFor="product-name">Name *</label>
                  <input
                    id="product-name"
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.name ? 'border-red-500' : 'border-border'}`}
                    required
                  />
                  {formErrors.name && <p className="text-red-600 text-xs">{formErrors.name}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">SKU</label>
                  <input
                    name="sku"
                    value={formData.sku}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.sku ? 'border-red-500' : 'border-border'}`}
                  />
                  {formErrors.sku && <p className="text-red-600 text-xs">{formErrors.sku}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Barcode</label>
                  <input
                    name="barcode"
                    value={formData.barcode}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.barcode ? 'border-red-500' : 'border-border'}`}
                  />
                  {formErrors.barcode && <p className="text-red-600 text-xs">{formErrors.barcode}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1" htmlFor="product-category">Category</label>
                  <select
                    id="product-category"
                    name="category_id"
                    value={formData.category_id || ""}
                    onChange={handleInputChange}
                    className="w-full border rounded px-2 py-1 border-border"
                    disabled={categoriesLoading}
                  >
                    <option value="">
                      {categoriesLoading ? "Loading categories…" : "No category"}
                    </option>
                    {categories
                      .filter((cat) => cat.is_active !== false || cat.id === formData.category_id)
                      .map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                  </select>
                  {categoriesError && (
                    <div className="flex items-center space-x-2 mt-1">
                      <p className="text-red-600 text-xs">{categoriesError}</p>
                      {currentShop?.id && (
                        <button
                          type="button"
                          onClick={() => {
                            categoryRequestIdRef.current += 1;
                            fetchCategories(currentShop.id, undefined, categoryRequestIdRef.current);
                          }}
                          className="text-xs text-accent underline"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium mb-1">Description</label>
                  <textarea
                    name="description"
                    value={formData.description}
                    onChange={handleInputChange}
                    className="w-full border rounded px-2 py-1 border-border"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1" htmlFor="product-unit">Unit *</label>
                  <input
                    id="product-unit"
                    name="unit"
                    value={formData.unit}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.unit ? 'border-red-500' : 'border-border'}`}
                    required
                  />
                  {formErrors.unit && <p className="text-red-600 text-xs">{formErrors.unit}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Selling Price</label>
                  <input
                    name="selling_price"
                    type="number"
                    step="0.01"
                    value={formData.selling_price}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.selling_price ? 'border-red-500' : 'border-border'}`}
                  />
                  {formErrors.selling_price && <p className="text-red-600 text-xs">{formErrors.selling_price}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Min Stock Level</label>
                  <input
                    name="min_stock_level"
                    type="number"
                    step="0.001"
                    value={formData.min_stock_level}
                    onChange={handleInputChange}
                    className={`w-full border rounded px-2 py-1 ${formErrors.min_stock_level ? 'border-red-500' : 'border-border'}`}
                  />
                  {formErrors.min_stock_level && <p className="text-red-600 text-xs">{formErrors.min_stock_level}</p>}
                </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-surface p-4 sm:flex-row sm:justify-end sm:p-6">
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); setFormErrors({}); setSuccessMessage(""); }}
                  className="w-full rounded bg-gray-200 px-3 py-2 sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitLoading}
                  className="w-full rounded bg-accent px-3 py-2 text-white sm:w-auto"
                >
                  {submitLoading ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Product Confirmation Modal */}
      {archiveModalProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !archiveLoading) {
              handleCloseArchiveModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-product-title"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
          >
            <h2 id="archive-product-title" className="text-xl font-semibold text-primary">
              Archive Product?
            </h2>
            <p className="mt-3 text-gray-700">
              Are you sure you want to archive <strong>{archiveModalProduct.name}</strong>?
            </p>
            <p className="mt-2 text-sm text-gray-500">
              Archiving removes it from the active product list. Existing transactions and records will be preserved.
            </p>
            {archiveError && (
              <p className="mt-3 text-sm text-red-600">{archiveError}</p>
            )}
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
              <button
                type="button"
                onClick={handleCloseArchiveModal}
                disabled={archiveLoading}
                className="w-full sm:w-auto rounded-lg border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                disabled={archiveLoading}
                className="w-full sm:w-auto rounded-lg bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {archiveLoading ? "Archiving…" : "Archive Product"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        {!loading && (!error || products.length > 0) && (
          filtered.length > 0 ? (
            <table className="min-w-[64rem] table-auto bg-surface border border-border rounded-lg">
              <thead>
                <tr className="bg-surface">
                  <th className="px-4 py-2 text-left text-secondary font-medium">Name</th>
                  <th className="px-4 py-2 text-left text-secondary font-medium">SKU</th>
                  <th className="px-4 py-2 text-left text-secondary font-medium">Barcode</th>
                  <th className="px-4 py-2 text-left text-secondary font-medium">Category</th>
                  <th className="px-4 py-2 text-left text-secondary font-medium">Unit</th>
                  <th className="px-4 py-2 text-left text-secondary font-medium">Selling Price</th>
                  {isOwner && <th className="px-4 py-2 text-left text-secondary font-medium">Purchase Cost</th>}
                  <th className="px-4 py-2 text-left text-secondary font-medium">Min Stock</th>
                  {canManage && <th className="px-4 py-2 text-left text-secondary font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => (
                  <tr key={product.id} className="border-t border-border">
                    <td className="px-4 py-2 break-words">{product.name}</td>
                    <td className="px-4 py-2 break-all">{product.sku}</td>
                    <td className="px-4 py-2 break-all">{product.barcode}</td>
                    <td className="px-4 py-2 break-words">
                      {categories.find((c) => c.id === product.category_id)?.name || product.category_id || "—"}
                    </td>
                    <td className="px-4 py-2">{product.unit}</td>
                    <td className="px-4 py-2">{product.selling_price}</td>
                    {isOwner && <td className="px-4 py-2">{product.purchase_cost}</td>}
                    <td className="px-4 py-2">{product.min_stock_level}</td>
                    {canManage && (
                      <td className="px-4 py-2 space-x-2">
                        <button type="button" onClick={() => startEdit(product)} className="text-sm text-accent hover:underline" title="Edit product" aria-label="Edit product">
                          <Pencil className="w-4 h-4 inline" />
                        </button>
                        <button type="button" onClick={() => handleOpenArchiveModal(product)} className="text-sm text-red-600 hover:underline" title="Archive product" aria-label="Archive product">
                          <ArchiveIcon className="w-4 h-4 inline" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-center py-8 text-secondary">No products found</div>
          )
        )}
      </div>
      </div>
    </div>
  );
}
