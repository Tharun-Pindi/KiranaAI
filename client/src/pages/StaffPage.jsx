import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  UserPlus,
  Pencil,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  ArrowLeft,
  X,
  Check,
  AlertTriangle,
  Users,
  Mail,
  RefreshCw,
  Ban,
  Clock,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useShop } from '../context/ShopContext.jsx';
import { apiClient } from '../lib/api.js';

export const PERMISSION_MODULES = [
  {
    id: 'products',
    name: 'Products & Catalog',
    description: 'Manage items, pricing, barcodes, and inventory categories',
    permissions: [
      { key: 'manage', label: 'Manage Products', desc: 'Create, update, and archive store products' },
    ],
  },
  {
    id: 'inventory',
    name: 'Inventory Operations',
    description: 'Track stock counts, batches, intake, write-offs, and adjustments',
    permissions: [
      { key: 'view', label: 'View Inventory', desc: 'Browse inventory levels, batches, and movements' },
      { key: 'receive', label: 'Receive Stock', desc: 'Record incoming supplier shipments' },
      { key: 'adjust', label: 'Manual Adjustment', desc: 'Adjust quantities for audits or corrections' },
      { key: 'damage', label: 'Record Damage', desc: 'Write off expired, damaged, or spoiled stock' },
      { key: 'reconcile', label: 'Stock Reconciliation', desc: 'Reconcile counted stock against system totals' },
    ],
  },
  {
    id: 'sales',
    name: 'Sales & Billing',
    description: 'Checkout point of sale, receipts, and customer returns',
    permissions: [
      { key: 'view', label: 'View Sales', desc: 'Review sales orders, order history, and receipts' },
      { key: 'create', label: 'Create Sales', desc: 'Process customer transactions and billing checkout' },
      { key: 'return', label: 'Process Returns', desc: 'Accept customer product returns and refund items' },
    ],
  },
  {
    id: 'purchases',
    name: 'Purchasing & POs',
    description: 'Purchase orders, delivery receiving, and vendor returns',
    permissions: [
      { key: 'view', label: 'View Purchases', desc: 'View purchase orders, invoices, and delivery receipts' },
      { key: 'create', label: 'Create Purchases', desc: 'Draft and submit new purchase orders' },
      { key: 'return', label: 'Supplier Returns', desc: 'Record stock returns to suppliers for credit' },
    ],
  },
  {
    id: 'suppliers',
    name: 'Supplier Management',
    description: 'Manage vendor contacts and supplier-product associations',
    permissions: [
      { key: 'manage', label: 'Manage Suppliers', desc: 'Create, edit, and link suppliers with products' },
    ],
  },
];

export default function StaffPage() {
  const { user } = useAuth();
  const { currentShop, currentMembership, memberships, loadingShops } = useShop();

  const isOwner =
    (user?.id && currentShop?.owner_id === user.id) ||
    currentMembership?.role === 'owner' ||
    memberships?.some((m) => m.shop_id === currentShop?.id && m.role === 'owner');

  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  // Invitation States
  const [invitationsList, setInvitationsList] = useState([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [invitationsError, setInvitationsError] = useState(null);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteSelectedPermissions, setInviteSelectedPermissions] = useState({});
  const [inviteFormError, setInviteFormError] = useState(null);
  const [isInviteSubmitting, setIsInviteSubmitting] = useState(false);
  const [resendingId, setResendingId] = useState(null);
  const [revokingId, setRevokingId] = useState(null);

  // Modal States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [deletingStaff, setDeletingStaff] = useState(null);

  // Form States
  const [addEmail, setAddEmail] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState({});
  const [formError, setFormError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchStaff = useCallback(async () => {
    if (!currentShop?.id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get(`/shops/${currentShop.id}/staff`);
      setStaffList(response.data?.data || []);
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to load staff members';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [currentShop?.id]);

  const fetchInvitations = useCallback(async () => {
    if (!currentShop?.id) return;
    setInvitationsLoading(true);
    setInvitationsError(null);
    try {
      const response = await apiClient.get(`/shops/${currentShop.id}/invitations`);
      if (response?.data) {
        setInvitationsList(Array.isArray(response.data.data) ? response.data.data : []);
      }
    } catch (err) {
      if (err?.response) {
        const msg = err.response.data?.error?.message || err.message || 'Failed to load invitations';
        setInvitationsError(msg);
      }
    } finally {
      setInvitationsLoading(false);
    }
  }, [currentShop?.id]);

  useEffect(() => {
    if (isOwner && currentShop?.id) {
      fetchStaff();
      fetchInvitations();
    } else if (!loadingShops && !isOwner) {
      setLoading(false);
      setInvitationsLoading(false);
    }
  }, [isOwner, currentShop?.id, loadingShops, fetchStaff, fetchInvitations]);

  // Permission helpers
  const handleTogglePermission = (moduleKey, permKey) => {
    setSelectedPermissions((prev) => {
      const mod = prev[moduleKey] ? { ...prev[moduleKey] } : {};
      if (mod[permKey]) {
        delete mod[permKey];
      } else {
        mod[permKey] = true;
      }

      const next = { ...prev };
      if (Object.keys(mod).length > 0) {
        next[moduleKey] = mod;
      } else {
        delete next[moduleKey];
      }
      return next;
    });
  };

  const handleToggleModuleAll = (mod) => {
    const allChecked = mod.permissions.every(
      (p) => selectedPermissions[mod.id]?.[p.key] === true
    );

    setSelectedPermissions((prev) => {
      const next = { ...prev };
      if (allChecked) {
        delete next[mod.id];
      } else {
        const modObj = {};
        for (const p of mod.permissions) {
          modObj[p.key] = true;
        }
        next[mod.id] = modObj;
      }
      return next;
    });
  };

  // Invitation Permission Helpers
  const handleToggleInvitePermission = (moduleKey, permKey) => {
    setInviteSelectedPermissions((prev) => {
      const mod = prev[moduleKey] ? { ...prev[moduleKey] } : {};
      if (mod[permKey]) {
        delete mod[permKey];
      } else {
        mod[permKey] = true;
      }

      const next = { ...prev };
      if (Object.keys(mod).length > 0) {
        next[moduleKey] = mod;
      } else {
        delete next[moduleKey];
      }
      return next;
    });
  };

  const handleToggleInviteModuleAll = (mod) => {
    const allChecked = mod.permissions.every(
      (p) => inviteSelectedPermissions[mod.id]?.[p.key] === true
    );

    setInviteSelectedPermissions((prev) => {
      const next = { ...prev };
      if (allChecked) {
        delete next[mod.id];
      } else {
        const modObj = {};
        for (const p of mod.permissions) {
          modObj[p.key] = true;
        }
        next[mod.id] = modObj;
      }
      return next;
    });
  };

  // Open Add Staff Modal
  const openAddModal = () => {
    setAddEmail('');
    setSelectedPermissions({});
    setFormError(null);
    setIsAddModalOpen(true);
  };

  // Open Edit Modal
  const openEditModal = (staffMember) => {
    setEditingStaff(staffMember);
    setSelectedPermissions(staffMember.permissions || {});
    setFormError(null);
  };

  // Handle Add Staff
  const handleAddStaffSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    const emailTrimmed = addEmail.trim().toLowerCase();
    if (!emailTrimmed) {
      setFormError('Staff email address is required.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setFormError('Please enter a valid email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        email: emailTrimmed,
        permissions: selectedPermissions,
      };

      const res = await apiClient.post(`/shops/${currentShop.id}/staff`, payload);
      if (res.data?.success) {
        setSuccessMessage(`Staff member (${emailTrimmed}) added successfully.`);
        setIsAddModalOpen(false);
        await fetchStaff();
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to add staff member';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Send Invitation
  const handleSendInviteSubmit = async (e) => {
    e.preventDefault();
    setInviteFormError(null);

    const emailTrimmed = inviteEmail.trim().toLowerCase();
    if (!emailTrimmed) {
      setInviteFormError('Staff email address is required.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setInviteFormError('Please enter a valid email address.');
      return;
    }

    setIsInviteSubmitting(true);
    try {
      const payload = {
        email: emailTrimmed,
        permissions: inviteSelectedPermissions,
      };

      const res = await apiClient.post(`/shops/${currentShop.id}/invitations`, payload);
      if (res.data?.success) {
        setSuccessMessage(`Invitation sent to ${emailTrimmed} successfully.`);
        setIsInviteModalOpen(false);
        setInviteEmail('');
        setInviteSelectedPermissions({});
        await fetchInvitations();
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to send invitation';
      setInviteFormError(msg);
    } finally {
      setIsInviteSubmitting(false);
    }
  };

  // Handle Resend Invitation
  const handleResendInvitation = async (invitationId, email) => {
    setResendingId(invitationId);
    setInvitationsError(null);
    try {
      const res = await apiClient.post(`/shops/${currentShop.id}/invitations/${invitationId}/resend`);
      if (res.data?.success) {
        setSuccessMessage(`Invitation resent to ${email || 'invitee'} successfully.`);
        await fetchInvitations();
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to resend invitation';
      setInvitationsError(msg);
    } finally {
      setResendingId(null);
    }
  };

  // Handle Revoke Invitation
  const handleRevokeInvitation = async (invitationId, email) => {
    setRevokingId(invitationId);
    setInvitationsError(null);
    try {
      const res = await apiClient.post(`/shops/${currentShop.id}/invitations/${invitationId}/revoke`);
      if (res.data?.success) {
        setSuccessMessage(`Invitation for ${email || 'invitee'} revoked.`);
        await fetchInvitations();
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to revoke invitation';
      setInvitationsError(msg);
    } finally {
      setRevokingId(null);
    }
  };

  // Handle Update Staff Permissions
  const handleUpdatePermissionsSubmit = async (e) => {
    e.preventDefault();
    if (!editingStaff) return;
    setFormError(null);
    setIsSubmitting(true);

    try {
      const payload = {
        permissions: selectedPermissions,
      };

      const res = await apiClient.patch(
        `/shops/${currentShop.id}/staff/${editingStaff.user_id}`,
        payload
      );

      if (res.data?.success) {
        setSuccessMessage(
          `Permissions updated successfully for ${editingStaff.email || 'staff member'}.`
        );
        setEditingStaff(null);
        await fetchStaff();
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || 'Failed to update permissions';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Remove Staff
  const handleRemoveStaffConfirm = async () => {
    if (!deletingStaff) return;
    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await apiClient.delete(
        `/shops/${currentShop.id}/staff/${deletingStaff.user_id}`
      );

      if (res.data?.success) {
        setSuccessMessage(
          `Staff member (${deletingStaff.email || 'staff member'}) removed successfully.`
        );
        setDeletingStaff(null);
        await fetchStaff();
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || 'Failed to remove staff member';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Format count of permissions
  const getPermissionSummary = (permissions = {}) => {
    const badges = [];
    for (const mod of PERMISSION_MODULES) {
      const count = mod.permissions.filter((p) => permissions[mod.id]?.[p.key] === true).length;
      if (count > 0) {
        badges.push({
          moduleName: mod.name.split(' ')[0],
          count,
          total: mod.permissions.length,
        });
      }
    }
    return badges;
  };

  // 1. Guard check: Non-owners cannot access
  if (!loadingShops && !isOwner) {
    return (
      <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
        <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-primary mb-2">Access Denied</h1>
          <p className="text-sm text-secondary mb-6 leading-relaxed">
            Only the store owner has permission to manage staff members and access delegation controls for this shop.
          </p>
          <Link
            to="/"
            className="inline-flex items-center justify-center px-4 py-2 border border-border rounded-lg text-sm font-medium text-primary bg-white hover:bg-background transition-colors"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-surface border-b border-border sticky top-0 z-10">
        <div className="max-w-7xl mx-auto flex min-h-16 flex-col gap-3 px-4 py-3 sm:px-6 lg:h-16 lg:flex-row lg:items-center lg:justify-between lg:px-8 lg:py-0">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              to="/"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border p-1.5 text-secondary transition-colors hover:bg-background hover:text-primary lg:min-h-0 lg:min-w-0"
              title="Back to Dashboard"
              aria-label="Back to dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-softGreen text-lg font-bold text-accent">
              K
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-lg font-bold text-primary tracking-tight">Staff Management</span>
                <span className="min-w-0 max-w-full break-words rounded-full bg-softGreen px-2 py-0.5 text-xs font-medium text-accent">
                  {currentShop?.name || 'Store'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto">
            <button
              type="button"
              data-testid="invite-staff-button"
              onClick={() => {
                setInviteEmail('');
                setInviteSelectedPermissions({});
                setInviteFormError(null);
                setIsInviteModalOpen(true);
              }}
              className="inline-flex min-h-11 shrink-0 items-center justify-center w-full sm:w-auto whitespace-nowrap rounded-lg bg-accent px-3.5 py-2.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[#126b4a] focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 lg:min-h-0 lg:py-1.5"
            >
              <Mail className="w-4 h-4 mr-1.5" />
              Invite Staff
            </button>
            <button
              type="button"
              data-testid="add-staff-button"
              onClick={openAddModal}
              className="inline-flex min-h-11 shrink-0 items-center justify-center w-full sm:w-auto whitespace-nowrap rounded-lg border border-border bg-white px-3.5 py-2.5 text-xs font-medium text-primary shadow-sm transition-colors hover:bg-background focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 lg:min-h-0 lg:py-1.5"
            >
              <UserPlus className="w-4 h-4 mr-1.5" />
              Add Staff Member
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Success Alert */}
        {successMessage && (
          <div
            className="mb-6 p-4 rounded-xl bg-softGreen border border-[#C5E8D6] text-accent text-sm flex items-center justify-between"
            role="status"
          >
            <div className="flex items-center space-x-2">
              <Check className="w-5 h-5 flex-shrink-0 text-accent" />
              <span className="font-medium">{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-accent hover:opacity-75 focus:outline-none"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Global Error Alert */}
        {error && (
          <div
            className="mb-6 p-4 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-sm flex items-center justify-between"
            role="alert"
          >
            <div className="flex items-center space-x-2">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 text-[#B91C1C]" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchStaff}
              className="text-xs font-semibold text-[#B91C1C] underline hover:no-underline ml-4"
            >
              Retry
            </button>
          </div>
        )}

        {/* Overview Banner */}
        <div className="bg-surface rounded-2xl border border-border p-6 shadow-sm mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-primary">Team Access & Permission Delegation</h2>
            <p className="text-sm text-secondary mt-1">
              Grant staff members granular access to inventory intake, sales billing, supplier catalogs, and purchase orders.
            </p>
          </div>
          <div className="flex items-center space-x-2 bg-background px-3 py-1.5 rounded-xl border border-border self-start sm:self-auto">
            <Users className="w-4 h-4 text-accent" />
            <span className="text-xs font-medium text-secondary">
              Active Staff: <strong className="text-primary">{staffList.length}</strong>
            </span>
          </div>
        </div>

        {/* Content State: Loading, Empty, or Table */}
        {loading ? (
          <div
            data-testid="staff-loading"
            className="bg-surface rounded-2xl border border-border p-12 text-center shadow-sm"
          >
            <div className="w-8 h-8 border-4 border-border border-t-accent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm text-secondary font-medium">Loading store staff members...</p>
          </div>
        ) : staffList.length === 0 ? (
          <div
            data-testid="staff-empty-state"
            className="bg-surface rounded-2xl border border-border p-12 text-center shadow-sm"
          >
            <div className="w-14 h-14 rounded-full bg-softGreen text-accent flex items-center justify-center mx-auto mb-4">
              <Users className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-primary mb-1">No Staff Members Added Yet</h3>
            <p className="text-sm text-secondary max-w-md mx-auto mb-6">
              Delegate day-to-day operations by adding employees or cashiers with custom permissions.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center px-4 py-2 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-sm font-medium shadow-sm transition-colors"
            >
              <UserPlus className="w-4 h-4 mr-2" />
              Add Your First Staff Member
            </button>
          </div>
        ) : (
          <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] table-auto text-left text-sm" data-testid="staff-table">
                <thead className="bg-background border-b border-border text-xs text-secondary uppercase font-semibold">
                  <tr>
                    <th className="px-6 py-3.5">Staff Member</th>
                    <th className="px-6 py-3.5">Role</th>
                    <th className="px-6 py-3.5">Assigned Permissions</th>
                    <th className="px-6 py-3.5">Date Added</th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {staffList.map((staff) => {
                    const badges = getPermissionSummary(staff.permissions);
                    return (
                      <tr key={staff.id || staff.user_id} className="hover:bg-background/40 transition-colors">
                        <td className="min-w-0 px-6 py-4">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-softGreen text-accent font-bold text-xs flex items-center justify-center flex-shrink-0 uppercase">
                              {(staff.email || 'S')[0]}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="break-all font-semibold text-primary" data-testid="staff-email-cell">
                                {staff.email || 'Invited User'}
                              </div>
                              <div className="max-w-xs break-all font-mono text-xs text-secondary">
                                {staff.user_id}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            Staff
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-1.5 max-w-md">
                            {badges.length > 0 ? (
                              badges.map((b) => (
                                <span
                                  key={b.moduleName}
                                  className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-background border border-border text-primary"
                                >
                                  {b.moduleName} ({b.count})
                                </span>
                              ))
                            ) : (
                              <span className="text-xs text-secondary italic">
                                No active permissions
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-xs text-secondary">
                          {staff.created_at ? new Date(staff.created_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="inline-flex items-center space-x-2">
                            <button
                              type="button"
                              data-testid={`edit-permissions-${staff.user_id}`}
                              onClick={() => openEditModal(staff)}
                              className="p-1.5 rounded-lg border border-border text-secondary hover:text-primary hover:bg-background transition-colors"
                              title="Edit Permissions"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              data-testid={`remove-staff-${staff.user_id}`}
                              onClick={() => {
                                setDeletingStaff(staff);
                                setFormError(null);
                              }}
                              className="p-1.5 rounded-lg border border-border text-red-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                              title="Remove Staff"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Invitations Section */}
        <div className="mt-10" data-testid="invitations-section">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-primary">Pending & Recent Invitations</h2>
              <p className="text-sm text-secondary mt-0.5">
                Staff invitation links sent via email. Access is granted only when the recipient explicitly accepts.
              </p>
            </div>
            <button
              type="button"
              data-testid="section-invite-button"
              onClick={() => {
                setInviteEmail('');
                setInviteSelectedPermissions({});
                setInviteFormError(null);
                setIsInviteModalOpen(true);
              }}
              className="inline-flex items-center px-3.5 py-1.5 rounded-lg bg-accent text-white hover:bg-[#126b4a] text-xs font-medium shadow-sm transition-colors self-start sm:self-auto"
            >
              <Send className="w-3.5 h-3.5 mr-1.5" />
              Send Invitation
            </button>
          </div>

          {invitationsError && (
            <div
              className="mb-4 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center justify-between"
              role="alert"
              data-testid="invitations-error"
            >
              <div className="flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
                <span>{invitationsError}</span>
              </div>
              <button
                type="button"
                onClick={() => setInvitationsError(null)}
                className="text-xs text-[#991B1B] hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {invitationsLoading ? (
            <div
              data-testid="invitations-loading"
              className="bg-surface rounded-2xl border border-border p-8 text-center shadow-sm"
            >
              <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs text-secondary">Loading invitations...</p>
            </div>
          ) : invitationsList.length === 0 ? (
            <div
              data-testid="invitations-empty-state"
              className="bg-surface rounded-2xl border border-border p-8 text-center shadow-sm"
            >
              <Mail className="w-10 h-10 text-secondary/40 mx-auto mb-2" />
              <h3 className="text-sm font-semibold text-primary mb-1">No Pending Invitations</h3>
              <p className="text-xs text-secondary max-w-sm mx-auto mb-4">
                When you invite a new or existing user, their invitation and acceptance status will appear here.
              </p>
              <button
                type="button"
                onClick={() => {
                  setInviteEmail('');
                  setInviteSelectedPermissions({});
                  setInviteFormError(null);
                  setIsInviteModalOpen(true);
                }}
                className="inline-flex items-center px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-primary hover:bg-background transition-colors"
              >
                <Send className="w-3.5 h-3.5 mr-1.5 text-accent" />
                Invite Staff Member
              </button>
            </div>
          ) : (
            <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[50rem] table-auto text-left text-sm" data-testid="invitations-table">
                  <thead className="bg-background border-b border-border text-xs text-secondary uppercase font-semibold">
                    <tr>
                      <th className="px-6 py-3.5">Invitee Email</th>
                      <th className="px-6 py-3.5">Status</th>
                      <th className="px-6 py-3.5">Assigned Permissions</th>
                      <th className="px-6 py-3.5">Expires At</th>
                      <th className="px-6 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {invitationsList.map((inv) => {
                      const badges = getPermissionSummary(inv.permissions);
                      const isPending = inv.status === 'pending';
                      return (
                        <tr key={inv.id} className="hover:bg-background/40 transition-colors">
                          <td className="px-6 py-4">
                            <div className="font-semibold text-primary text-xs" data-testid={`invitation-email-${inv.id}`}>
                              {inv.email}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            {inv.status === 'pending' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                <Clock className="w-3 h-3 mr-1" />
                                Pending
                              </span>
                            )}
                            {inv.status === 'accepted' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <Check className="w-3 h-3 mr-1" />
                                Accepted
                              </span>
                            )}
                            {inv.status === 'expired' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-300">
                                Expired
                              </span>
                            )}
                            {inv.status === 'revoked' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                                <Ban className="w-3 h-3 mr-1" />
                                Revoked
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1.5 max-w-xs">
                              {badges.length > 0 ? (
                                badges.map((b) => (
                                  <span
                                    key={b.moduleName}
                                    className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-background border border-border text-primary"
                                  >
                                    {b.moduleName} ({b.count})
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-secondary italic">
                                  No permissions
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 text-xs text-secondary">
                            {inv.expires_at ? new Date(inv.expires_at).toLocaleString() : 'N/A'}
                          </td>
                          <td className="px-6 py-4 text-right">
                            {isPending ? (
                              <div className="inline-flex items-center space-x-2">
                                <button
                                  type="button"
                                  data-testid={`resend-invitation-${inv.id}`}
                                  disabled={resendingId === inv.id || revokingId === inv.id}
                                  onClick={() => handleResendInvitation(inv.id, inv.email)}
                                  className="inline-flex items-center px-2.5 py-1 rounded-lg border border-border text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors disabled:opacity-50"
                                  title="Resend invitation email"
                                >
                                  <RefreshCw className={`w-3 h-3 mr-1 ${resendingId === inv.id ? 'animate-spin' : ''}`} />
                                  Resend
                                </button>
                                <button
                                  type="button"
                                  data-testid={`revoke-invitation-${inv.id}`}
                                  disabled={resendingId === inv.id || revokingId === inv.id}
                                  onClick={() => handleRevokeInvitation(inv.id, inv.email)}
                                  className="inline-flex items-center px-2.5 py-1 rounded-lg border border-border text-xs font-medium text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                                  title="Revoke invitation"
                                >
                                  <Ban className="w-3.5 h-3.5 mr-1" />
                                  Revoke
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-secondary">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Add Staff Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/40 flex items-center justify-center p-4"
          data-testid="add-staff-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-border shadow-xl max-w-2xl w-full p-4 sm:p-6 md:p-8 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between pb-4 border-b border-border mb-6">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-softGreen text-accent flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-primary">Add Store Staff</h3>
                  <p className="text-xs text-secondary">
                    Add an existing user or invite a new employee with selected permissions.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-secondary hover:text-primary p-1 rounded-lg hover:bg-background"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div
                className="mb-5 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center space-x-2 shrink-0"
                role="alert"
                data-testid="add-staff-error"
              >
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleAddStaffSubmit} noValidate className="space-y-6 overflow-y-auto min-h-0 flex-1">
              <div>
                <label htmlFor="staffEmail" className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1.5">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  id="staffEmail"
                  data-testid="staff-email-input"
                  type="email"
                  required
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="employee@kirana.store"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
                <p className="text-xs text-secondary mt-1">
                  If this user does not have an account, an invitation will be sent to this email.
                </p>
              </div>

              {/* Permission Matrix */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Module Permissions
                  </span>
                  <span className="text-xs text-secondary">
                    Select permissions to delegate
                  </span>
                </div>

                <div className="space-y-4 max-h-80 overflow-y-auto pr-1">
                  {PERMISSION_MODULES.map((mod) => {
                    const allChecked = mod.permissions.every(
                      (p) => selectedPermissions[mod.id]?.[p.key] === true
                    );

                    return (
                      <div
                        key={mod.id}
                        className="p-4 rounded-xl border border-border bg-background/50 hover:bg-background/80 transition-colors"
                      >
                        <div className="flex items-center justify-between mb-2 pb-2 border-b border-border/60">
                          <div>
                            <span className="font-semibold text-xs text-primary">{mod.name}</span>
                            <p className="text-xs text-secondary">{mod.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleModuleAll(mod)}
                            className="text-xs text-accent font-medium hover:underline"
                          >
                            {allChecked ? 'Deselect All' : 'Select All'}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {mod.permissions.map((perm) => {
                            const isChecked = selectedPermissions[mod.id]?.[perm.key] === true;
                            return (
                              <label
                                key={perm.key}
                                className="flex items-start space-x-2.5 cursor-pointer text-xs"
                              >
                                <input
                                  type="checkbox"
                                  data-testid={`perm-${mod.id}-${perm.key}`}
                                  checked={isChecked}
                                  onChange={() => handleTogglePermission(mod.id, perm.key)}
                                  className="mt-0.5 rounded border-border text-accent focus:ring-accent w-4 h-4"
                                />
                                <div className="leading-tight">
                                  <span className="font-medium text-primary block">{perm.label}</span>
                                  <span className="text-secondary text-[11px]">{perm.desc}</span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Buttons */}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-border shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 border border-border rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-add-staff"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto px-5 py-2 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 flex items-center justify-center space-x-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Adding Staff...</span>
                    </>
                  ) : (
                    <span>Add Staff Member</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Permissions Modal */}
      {editingStaff && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/40 flex items-center justify-center p-4"
          data-testid="edit-permissions-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-border shadow-xl max-w-2xl w-full p-4 sm:p-6 md:p-8 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between pb-4 border-b border-border mb-6">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-softGreen text-accent flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-primary">Edit Permissions</h3>
                  <p className="text-xs text-secondary">
                    Configure access delegation for <strong className="text-primary">{editingStaff.email || editingStaff.user_id}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="text-secondary hover:text-primary p-1 rounded-lg hover:bg-background"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div
                className="mb-5 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center space-x-2 shrink-0"
                role="alert"
                data-testid="edit-staff-error"
              >
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleUpdatePermissionsSubmit} noValidate className="space-y-6 overflow-y-auto min-h-0 flex-1">
              <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
                {PERMISSION_MODULES.map((mod) => {
                  const allChecked = mod.permissions.every(
                    (p) => selectedPermissions[mod.id]?.[p.key] === true
                  );

                  return (
                    <div
                      key={mod.id}
                      className="p-4 rounded-xl border border-border bg-background/50 hover:bg-background/80 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-2 pb-2 border-b border-border/60">
                        <div>
                          <span className="font-semibold text-xs text-primary">{mod.name}</span>
                          <p className="text-xs text-secondary">{mod.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleModuleAll(mod)}
                          className="text-xs text-accent font-medium hover:underline"
                        >
                          {allChecked ? 'Deselect All' : 'Select All'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {mod.permissions.map((perm) => {
                          const isChecked = selectedPermissions[mod.id]?.[perm.key] === true;
                          return (
                            <label
                              key={perm.key}
                              className="flex items-start space-x-2.5 cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                data-testid={`perm-${mod.id}-${perm.key}`}
                                checked={isChecked}
                                onChange={() => handleTogglePermission(mod.id, perm.key)}
                                className="mt-0.5 rounded border-border text-accent focus:ring-accent w-4 h-4"
                              />
                              <div className="leading-tight">
                                <span className="font-medium text-primary block">{perm.label}</span>
                                <span className="text-secondary text-[11px]">{perm.desc}</span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Buttons */}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-border shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="w-full sm:w-auto px-4 py-2 border border-border rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-update-permissions"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto px-5 py-2 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 flex items-center justify-center space-x-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Saving Changes...</span>
                    </>
                  ) : (
                    <span>Save Permissions</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Staff Confirmation Dialog */}
      {deletingStaff && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/40 flex items-center justify-center p-4"
          data-testid="remove-staff-dialog"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-border shadow-xl max-w-md w-full p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-primary mb-2">Remove Staff Member?</h3>
            <p className="text-xs text-secondary leading-relaxed mb-6">
              Are you sure you want to remove <strong className="text-primary">{deletingStaff.email || deletingStaff.user_id}</strong> from{' '}
              <strong>{currentShop?.name}</strong>? They will immediately lose all access and permissions to this store.
            </p>

            {formError && (
              <div
                className="mb-4 p-3 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs text-left"
                role="alert"
              >
                {formError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setDeletingStaff(null)}
                className="w-full sm:w-auto px-4 py-2 border border-border rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-remove-staff"
                onClick={handleRemoveStaffConfirm}
                disabled={isSubmitting}
                className="w-full sm:w-auto px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 disabled:opacity-50 flex items-center justify-center space-x-1.5"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <span>Remove Staff</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send Staff Invitation Modal */}
      {isInviteModalOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/40 flex items-center justify-center p-4"
          data-testid="send-invite-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-2xl border border-border shadow-xl max-w-2xl w-full p-4 sm:p-6 md:p-8 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between pb-4 border-b border-border mb-6">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-softGreen text-accent flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-primary">Send Staff Invitation</h3>
                  <p className="text-xs text-secondary">
                    Send an invitation link via email. The recipient will not have access until they accept.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                className="text-secondary hover:text-primary p-1 rounded-lg hover:bg-background"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inviteFormError && (
              <div
                className="mb-5 p-3.5 rounded-xl bg-danger border border-[#FCA5A5] text-[#991B1B] text-xs flex items-center space-x-2 shrink-0"
                role="alert"
                data-testid="send-invite-error"
              >
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#B91C1C]" />
                <span>{inviteFormError}</span>
              </div>
            )}

            <form onSubmit={handleSendInviteSubmit} noValidate className="space-y-6 overflow-y-auto min-h-0 flex-1">
              <div>
                <label htmlFor="inviteEmail" className="block text-xs font-semibold text-primary uppercase tracking-wider mb-1.5">
                  Invitee Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  id="inviteEmail"
                  data-testid="invite-email-input"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="employee@kirana.store"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border text-sm text-primary placeholder-secondary/50 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
                <p className="text-xs text-secondary mt-1">
                  Works for both registered users and new users. A secure invitation link will be dispatched.
                </p>
              </div>

              {/* Permission Matrix */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                    Assigned Module Permissions
                  </span>
                  <span className="text-xs text-secondary">
                    Select permissions to delegate upon acceptance
                  </span>
                </div>

                <div className="space-y-4 max-h-80 overflow-y-auto pr-1">
                  {PERMISSION_MODULES.map((mod) => {
                    const allChecked = mod.permissions.every(
                      (p) => inviteSelectedPermissions[mod.id]?.[p.key] === true
                    );

                    return (
                      <div
                        key={mod.id}
                        className="p-4 rounded-xl border border-border bg-background/50 hover:bg-background/80 transition-colors"
                      >
                        <div className="flex items-center justify-between mb-2 pb-2 border-b border-border/60">
                          <div>
                            <span className="font-semibold text-xs text-primary">{mod.name}</span>
                            <p className="text-xs text-secondary">{mod.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleInviteModuleAll(mod)}
                            className="text-xs text-accent font-medium hover:underline"
                          >
                            {allChecked ? 'Deselect All' : 'Select All'}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {mod.permissions.map((perm) => {
                            const isChecked = inviteSelectedPermissions[mod.id]?.[perm.key] === true;
                            return (
                              <label
                                key={perm.key}
                                className="flex items-start space-x-2.5 cursor-pointer text-xs"
                              >
                                <input
                                  type="checkbox"
                                  data-testid={`invite-perm-${mod.id}-${perm.key}`}
                                  checked={isChecked}
                                  onChange={() => handleToggleInvitePermission(mod.id, perm.key)}
                                  className="mt-0.5 rounded border-border text-accent focus:ring-accent w-4 h-4"
                                />
                                <div className="leading-tight">
                                  <span className="font-medium text-primary block">{perm.label}</span>
                                  <span className="text-secondary text-[11px]">{perm.desc}</span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Buttons */}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-border shrink-0">
                <button
                  type="button"
                  onClick={() => setIsInviteModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 border border-border rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-background transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-send-invite"
                  disabled={isInviteSubmitting}
                  className="w-full sm:w-auto px-5 py-2 rounded-lg bg-accent hover:bg-[#126b4a] text-white text-xs font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 disabled:opacity-50 flex items-center justify-center space-x-1.5"
                >
                  {isInviteSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Sending Invitation...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Invitation</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
