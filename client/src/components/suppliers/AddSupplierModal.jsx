import React, { useState, useEffect } from "react";
import { X, AlertCircle } from "lucide-react";

/**
 * Reusable modal for adding or editing a supplier.
 * Props:
 *   - isOpen: boolean – whether the modal is visible
 *   - onClose: () => void – called when modal should be dismissed
 *   - onSupplierCreated: (supplierData) => Promise<void> – called after creating
 *   - supplier?: object – existing supplier data for edit mode (optional)
 *   - onSupplierUpdated?: (supplierData) => Promise<void> – called after updating (optional)
 */
export default function AddSupplierModal({ isOpen, onClose, onSupplierCreated, supplier, onSupplierUpdated }) {
  const emptyForm = {
    name: "",
    contact_person: "",
    email: "",
    phone: "",
    address: "",
    tax_identifier: "",
    notes: "",
  };

  // Get initial form values based on mode
  const getInitialForm = () =>
    supplier
      ? {
          name: supplier.name || "",
          contact_person: supplier.contact_person || "",
          email: supplier.email || "",
          phone: supplier.phone || "",
          address: supplier.address || "",
          tax_identifier: supplier.tax_identifier || "",
          notes: supplier.notes || "",
        }
      : emptyForm;

  const [formData, setFormData] = useState(getInitialForm());
  const [formErrors, setFormErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form when modal opens or supplier changes
  useEffect(() => {
    if (isOpen) {
      setFormData(getInitialForm());
      setFormErrors({});
      setApiError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, supplier]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (apiError) setApiError(null);
  };

  const validate = () => {
    const errors = {};
    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      errors.name = "Name is required";
    }
    if (formData.email) {
      const trimmedEmail = formData.email.trim();
      const emailRegex = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        errors.email = "Invalid email format";
      }
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!validate()) return;
    setIsSubmitting(true);
    setApiError(null);
    try {
      const payload = {
        name: formData.name.trim(),
        contact_person: formData.contact_person.trim() || null,
        email: formData.email.trim() || null,
        phone: formData.phone.trim() || null,
        address: formData.address.trim() || null,
        tax_identifier: formData.tax_identifier.trim() || null,
        notes: formData.notes.trim() || null,
      };
      if (supplier && onSupplierUpdated) {
        await onSupplierUpdated(payload);
      } else if (onSupplierCreated) {
        await onSupplierCreated(payload);
      }
      // Reset form and close modal on success
      setFormData(emptyForm);
      onClose();
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || (supplier ? "Failed to update supplier" : "Failed to create supplier");
      setApiError(msg);
      // Do not rethrow – keep modal open
    } finally {
      setIsSubmitting(false);
    }
  };

  const isEditMode = Boolean(supplier);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-supplier-title"
    >
      <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-lg overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M12 4v16m8-8H4"/></svg>
            </div>
            <h2 id="add-supplier-title" className="text-base font-bold text-primary">
              {isEditMode ? "Edit Supplier" : "Add Supplier"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1 rounded-lg text-secondary hover:text-primary hover:bg-background transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto min-h-0 flex-1" noValidate>
          {apiError && (
            <div className="p-3.5 rounded-xl bg-danger border border-red-200 text-red-800 text-xs flex items-start gap-2.5" role="alert">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
              <span>{apiError}</span>
            </div>
          )}
          {/* Name */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">
              Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${formErrors.name ? "border-red-400" : "border-border"}`}
              data-testid="supplier-name-input"
            />
            {formErrors.name && (
              <p className="text-xs text-red-600 mt-1" data-testid="error-name">
                {formErrors.name}
              </p>
            )}
          </div>
          {/* Contact Person */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Contact Person</label>
            <input
              type="text"
              name="contact_person"
              value={formData.contact_person}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="supplier-contact-input"
            />
          </div>
          {/* Email */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Email</label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              className={`w-full px-3 py-2 text-sm bg-background border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent ${formErrors.email ? "border-red-400" : "border-border"}`}
              data-testid="supplier-email-input"
            />
            {formErrors.email && (
              <p className="text-xs text-red-600 mt-1" data-testid="error-email">
                {formErrors.email}
              </p>
            )}
          </div>
          {/* Phone */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Phone</label>
            <input
              type="text"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="supplier-phone-input"
            />
          </div>
          {/* Address */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Address</label>
            <textarea
              name="address"
              rows={2}
              value={formData.address}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="supplier-address-input"
            />
          </div>
          {/* Tax Identifier */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Tax Identifier</label>
            <input
              type="text"
              name="tax_identifier"
              value={formData.tax_identifier}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="supplier-tax-input"
            />
          </div>
          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-1.5">Notes</label>
            <textarea
              name="notes"
              rows={3}
              value={formData.notes}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
              data-testid="supplier-notes-input"
            />
          </div>
          {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-3 border-t border-border mt-4 shrink-0">
            <button type="button" onClick={onClose} disabled={isSubmitting} className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl border border-border text-primary hover:bg-background transition-colors">Cancel</button>
            <button type="submit" disabled={isSubmitting} className="w-full sm:w-auto px-4 py-2 text-xs font-medium rounded-xl bg-primary text-white hover:bg-primary-dark shadow-sm transition-colors flex items-center justify-center gap-1.5" data-testid="submit-supplier">
              {isSubmitting ? (
                <>
                  <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent" />
                  Saving...
                </>
              ) : (
                isEditMode ? "Save Changes" : "Create Supplier"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
