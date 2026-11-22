import React, { useEffect, useState, useCallback, useRef } from "react";
import { useShop } from "../context/ShopContext";
import { apiClient } from "../lib/api";
import AddSupplierModal from "../components/suppliers/AddSupplierModal.jsx";
import SupplierProductsModal from "../components/suppliers/SupplierProductsModal.jsx";
import { Pencil, Trash2 } from 'lucide-react';

export default function SuppliersPage() {
  const { currentShop, currentMembership, hasPermission } = useShop();
  const isOwner = currentMembership?.role === 'owner';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [isAssocModalOpen, setIsAssocModalOpen] = useState(false);
  const [assocSupplier, setAssocSupplier] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [createError, setCreateError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [deleteModalSupplier, setDeleteModalSupplier] = useState(null);
  const [deleting, setDeleting] = useState(false);
  // Filter active suppliers for display
  const activeSuppliers = suppliers.filter((s) => s.is_active);

  const abortControllerRef = useRef(null);

  // Handler for creating a new supplier (called by the modal)
  const handleSupplierCreated = async (supplierData) => {
    if (!currentShop?.id) return;
    try {
      setCreateError(null);
      const payload = { shop_id: currentShop.id, ...supplierData };
      const response = await apiClient.post('/suppliers', payload);
      if (response?.data?.success === true) {
        setSuccessMessage('Supplier created successfully');
        await fetchSuppliers();
        setIsModalOpen(false);
      } else {
        throw new Error('Failed to create supplier');
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to create supplier';
      setCreateError(msg);
      throw err;
    }
  };

  // Archive supplier after custom dialog confirmation
  const handleSupplierDelete = async () => {
    if (!currentShop?.id || !deleteModalSupplier?.id || deleting) return;
    try {
      setCreateError(null);
      setDeleting(true);
      const response = await apiClient.delete(`/suppliers/${deleteModalSupplier.id}?shop_id=${currentShop.id}`);
      if (response?.data?.success !== true) throw new Error("Failed to archive supplier");
      setSuccessMessage("Supplier archived successfully");
      setDeleteModalSupplier(null);
      await fetchSuppliers();
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || "Failed to archive supplier";
      setCreateError(msg);
    } finally {
      setDeleting(false);
    }
  };

  const handleSupplierUpdated = async (supplierData) => {
    if (!currentShop?.id || !selectedSupplier?.id) return;
    try {
      setCreateError(null);
      const response = await apiClient.patch(`/suppliers/${selectedSupplier.id}?shop_id=${currentShop.id}`, supplierData);
      if (response?.data?.success === true) {
        setSuccessMessage('Supplier updated successfully');
        await fetchSuppliers();
        setIsModalOpen(false);
        setSelectedSupplier(null);
      } else {
        throw new Error('Failed to update supplier');
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to update supplier';
      setCreateError(msg);
      // Re‑throw so modal can display the error
      throw err;
    }
  };

  // Fetch suppliers for the selected shop with cancellation handling
  const requestIdRef = useRef(0);
  const fetchSuppliers = useCallback(async () => {
    if (!currentShop?.id) {
      setSuppliers([]);
      return;
    }
    // Increment request ID and abort previous request
    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get(`/suppliers?shop_id=${currentShop.id}`, { signal: controller.signal });
      // Only update state if this is the latest request
      if (currentRequestId === requestIdRef.current) {
        setSuppliers(response.data.data);
      }
    } catch (err) {
      // Detect Axios cancellation
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err.name === 'AbortError') {
        // Silently ignore aborted requests
        return;
      }
      console.error(err);
      if (currentRequestId === requestIdRef.current) {
        setError(err?.response?.data?.error?.message || err.message || "Failed to fetch suppliers");
      }
    } finally {
      // Only clear loading if this is the latest request
      if (currentRequestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentShop?.id]);

  // Fetch on mount / when shop changes
  useEffect(() => {
    fetchSuppliers();
    return () => { if (abortControllerRef.current) abortControllerRef.current.abort(); };
  }, [fetchSuppliers]);

  const openEdit = (supplier) => {
    setSelectedSupplier(supplier);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedSupplier(null);
  };

  const openManageProducts = (supplier) => {
    setAssocSupplier(supplier);
    setIsAssocModalOpen(true);
  };

  const closeAssocModal = () => {
    setIsAssocModalOpen(false);
    setAssocSupplier(null);
  };

  return (
    <div className="p-4 bg-background min-h-screen">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Header with Add Supplier (permission gated) and Refresh */}
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="min-w-0 break-words text-2xl font-semibold text-primary">Suppliers</h1>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {hasPermission('suppliers', 'manage') && (
              <button onClick={() => setIsModalOpen(true)} className="min-h-11 whitespace-nowrap rounded bg-primary px-4 py-2 text-white transition hover:bg-primary-dark">
                Add Supplier
              </button>
            )}
            <button onClick={fetchSuppliers} className="min-h-11 whitespace-nowrap rounded bg-primary px-4 py-2 text-white transition hover:bg-primary-dark" disabled={loading}>
              Refresh
            </button>
          </div>
        </div>

      {/* Success / error messages for creation / update */}
      {successMessage && <p className="text-center py-2 text-green-600">{successMessage}</p>}
      {createError && <p className="text-center py-2 text-red-600">{createError}</p>}

      {/* Loading, fetch error, empty state */}
      {loading && <p className="text-center py-4 text-primary">Loading suppliers...</p>}
      {error && <p className="text-center py-4 text-red-600">{error}</p>}
      {!loading && !error && activeSuppliers.length === 0 && (
        <p className="text-center py-4 text-muted">No suppliers found.</p>
      )}

      {/* Supplier table */}
      {!loading && !error && activeSuppliers.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-[56rem] table-auto border border-border">
            <thead className="bg-gray-100">
              <tr>
                <th className="px-4 py-2 text-left">Name</th>
                <th className="px-4 py-2 text-left">Contact Person</th>
                <th className="px-4 py-2 text-left">Email</th>
                <th className="px-4 py-2 text-left">Phone</th>
                <th className="px-4 py-2 text-left">Active</th>
                <th className="px-4 py-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {activeSuppliers.map((s) => (
                <tr key={s.id} className="border-t border-border">
                  <td className="px-4 py-2">
                    <span className="block min-w-0 break-words">{s.name}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="block min-w-0 break-words">{s.contact_person}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="block min-w-0 break-all">{s.email}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="block min-w-0 break-all">{s.phone}</span>
                  </td>
                  <td className="px-4 py-2">
                    {s.is_active ? (
                      <span className="text-green-600">Active</span>
                    ) : (
                      <span className="text-gray-500">Inactive</span>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {hasPermission('suppliers', 'manage') && (
                      <div className="flex space-x-2">
                        <button
                          onClick={() => openEdit(s)}
                          className="p-1 hover:bg-gray-200 rounded"
                          aria-label="Edit supplier"
                          title="Edit supplier"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          onClick={() => { setCreateError(null); setDeleteModalSupplier(s); }}
                          className="p-1 hover:bg-gray-200 rounded"
                          aria-label="Delete supplier"
                          title="Delete supplier"
                        >
                          <Trash2 size={16} />
                        </button>
                        <button
                          onClick={() => openManageProducts(s)}
                          className="p-1 hover:bg-gray-200 rounded"
                          aria-label="Manage products"
                          title="Manage products"
                        >
                          {/* Simple text icon */}
                          <span className="text-sm font-medium">⚙️</span>
                        </button>
                      </div>
                    )}
                    {/* Allow view for non‑manage users */}
                    {!hasPermission('suppliers', 'manage') && (
                      <button
                        onClick={() => openManageProducts(s)}
                        className="p-1 hover:bg-gray-200 rounded"
                        aria-label="View product associations"
                        title="View product associations"
                      >
                        <span className="text-sm font-medium">⚙️</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal rendered at top level */}
      {deleteModalSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteModalSupplier(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-supplier-title" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h2 id="delete-supplier-title" className="text-xl font-semibold text-primary">Delete Supplier?</h2>
            <p className="mt-3 text-gray-700">Are you sure you want to archive <strong>{deleteModalSupplier.name}</strong>?</p>
            <p className="mt-2 text-sm text-gray-500">This supplier will be archived and removed from the active suppliers list. Existing records will be preserved.</p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
              <button type="button" onClick={() => setDeleteModalSupplier(null)} disabled={deleting} className="w-full sm:w-auto rounded-lg border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
              <button type="button" onClick={handleSupplierDelete} disabled={deleting} className="w-full sm:w-auto rounded-lg bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50">{deleting ? "Archiving..." : "Delete Supplier"}</button>
            </div>
          </div>
        </div>
      )}

      <AddSupplierModal
        isOpen={isModalOpen}
        onClose={closeModal}
        onSupplierCreated={handleSupplierCreated}
        supplier={selectedSupplier}
        onSupplierUpdated={handleSupplierUpdated}
      />

      {/* Supplier Products Management Modal */}
      <SupplierProductsModal
        isOpen={isAssocModalOpen}
        onClose={closeAssocModal}
        supplier={assocSupplier}
        shopId={currentShop?.id}
        isOwner={isOwner}
        canManage={hasPermission('suppliers', 'manage')}
      />
      </div>
    </div>
  );
}
