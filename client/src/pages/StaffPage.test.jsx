import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import StaffPage from './StaffPage.jsx';
import { ShopContext } from '../context/ShopContext.jsx';
import { AuthContext } from '../context/AuthContext.jsx';
import { apiClient } from '../lib/api.js';

vi.mock('../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const mockShopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const ownerUserId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const staffUserId = '3d4567fc-c664-49dc-8d81-992a6e455c11';

function renderStaffPage({
  shopValue = {},
  authValue = {},
  initialEntries = ['/staff'],
} = {}) {
  const defaultShop = {
    currentShop: {
      id: mockShopId,
      name: 'Sri Krishna Stores',
      owner_id: ownerUserId,
    },
    currentMembership: {
      id: 'mem-1',
      shop_id: mockShopId,
      user_id: ownerUserId,
      role: 'owner',
      permissions: {},
    },
    memberships: [
      {
        id: 'mem-1',
        shop_id: mockShopId,
        user_id: ownerUserId,
        role: 'owner',
        permissions: {},
      },
    ],
    loadingShops: false,
    hasShop: true,
    hasPermission: vi.fn(() => true),
    ...shopValue,
  };

  const defaultAuth = {
    user: { id: ownerUserId, email: 'owner@kirana.store' },
    loading: false,
    signOut: vi.fn(),
    ...authValue,
  };

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <ShopContext.Provider value={defaultShop}>
          <MemoryRouter initialEntries={initialEntries}>
            <Routes>
              <Route path="/staff" element={<StaffPage />} />
              <Route path="/" element={<div>Dashboard Home</div>} />
            </Routes>
          </MemoryRouter>
        </ShopContext.Provider>
      </AuthContext.Provider>
    ),
    shopContext: defaultShop,
    authContext: defaultAuth,
  };
}

describe('StaffPage Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders staff list for owner with staff details, badges, and actions', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            id: 'mem-staff-1',
            shop_id: mockShopId,
            user_id: staffUserId,
            role: 'staff',
            permissions: {
              inventory: { view: true, receive: true },
              sales: { create: true },
            },
            email: 'employee@kirana.store',
            created_at: '2026-02-01T12:00:00.000Z',
          },
        ],
      },
    });

    renderStaffPage();

    expect(screen.getByTestId('staff-loading')).toBeInTheDocument();

    expect(await screen.findByText('Staff Management')).toBeInTheDocument();
    expect(screen.getByText('employee@kirana.store')).toBeInTheDocument();
    expect(screen.getByText(/Inventory \(2\)/)).toBeInTheDocument();
    expect(screen.getByText(/Sales \(1\)/)).toBeInTheDocument();
    expect(screen.getByTestId(`edit-permissions-${staffUserId}`)).toBeInTheDocument();
    expect(screen.getByTestId(`remove-staff-${staffUserId}`)).toBeInTheDocument();
  });

  it('keeps the header responsive and its shop and actions accessible', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: [] },
    });

    renderStaffPage();
    await screen.findByTestId('staff-empty-state');

    const headerContainer = screen.getByRole('banner').firstElementChild;
    expect(headerContainer).toHaveClass('min-h-16', 'flex-col', 'lg:h-16', 'lg:flex-row');

    expect(screen.getByText('Staff Management')).toBeInTheDocument();
    expect(screen.getByText('Sri Krishna Stores')).toHaveClass('max-w-full', 'break-words');
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');

    const addStaffButton = screen.getByRole('button', { name: 'Add Staff Member' });
    expect(addStaffButton).toHaveAttribute('data-testid', 'add-staff-button');
    expect(addStaffButton).toHaveClass('min-h-11', 'lg:min-h-0');
    expect(addStaffButton.parentElement).toHaveClass('w-full', 'lg:w-auto');
  });

  it('keeps long staff emails and user IDs within the horizontally scrollable table', async () => {
    const longEmail = `${'employee-address'.repeat(8)}@kirana.store`;
    const longUserId = 'usr_identifier_'.repeat(8);
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [{
          id: 'mem-long',
          shop_id: mockShopId,
          user_id: longUserId,
          role: 'staff',
          permissions: {},
          email: longEmail,
        }],
      },
    });

    renderStaffPage();
    await screen.findByText(longEmail);

    const table = screen.getByTestId('staff-table');
    expect(table).toHaveClass('min-w-[56rem]');
    expect(table.closest('.overflow-x-auto')).toContainElement(table);
    expect(screen.getByText(longEmail)).toHaveClass('break-all');
    expect(screen.getByText(longUserId)).toHaveClass('break-all');
  });

  it('blocks non-owner staff users with access denied view', async () => {
    renderStaffPage({
      authValue: {
        user: { id: staffUserId, email: 'employee@kirana.store' },
      },
      shopValue: {
        currentMembership: {
          id: 'mem-staff-1',
          shop_id: mockShopId,
          user_id: staffUserId,
          role: 'staff',
          permissions: {},
        },
        memberships: [
          {
            id: 'mem-staff-1',
            shop_id: mockShopId,
            user_id: staffUserId,
            role: 'staff',
            permissions: {},
          },
        ],
      },
    });

    expect(await screen.findByText('Access Denied')).toBeInTheDocument();
    expect(
      screen.getByText(/Only the store owner has permission to manage staff members/)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Return to Dashboard/i })).toBeInTheDocument();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('displays empty state when no staff members exist for the shop', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [],
      },
    });

    renderStaffPage();

    expect(await screen.findByTestId('staff-empty-state')).toBeInTheDocument();
    expect(screen.getByText('No Staff Members Added Yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Your First Staff Member/i })).toBeInTheDocument();
  });

  it('displays error message and allows retry when API call fails', async () => {
    apiClient.get.mockRejectedValueOnce(new Error('Network error loading staff'));

    renderStaffPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Network error loading staff');
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();

    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: [] },
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByTestId('staff-empty-state')).toBeInTheDocument();
  });

  it('opens Add Staff modal, validates input, and successfully adds staff member', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: [] },
    });

    renderStaffPage();

    await screen.findByTestId('staff-empty-state');

    fireEvent.click(screen.getByTestId('add-staff-button'));

    expect(screen.getByTestId('add-staff-modal')).toBeInTheDocument();
    expect(screen.getByText('Add Store Staff')).toBeInTheDocument();

    // Submit without email -> validation error
    fireEvent.click(screen.getByTestId('submit-add-staff'));
    expect(await screen.findByTestId('add-staff-error')).toHaveTextContent(
      'Staff email address is required.'
    );

    // Enter email
    fireEvent.change(screen.getByTestId('staff-email-input'), {
      target: { value: 'cashier@kirana.store' },
    });

    // Select permissions
    fireEvent.click(screen.getByTestId('perm-inventory-view'));
    fireEvent.click(screen.getByTestId('perm-sales-create'));

    // Mock API post and subsequent get
    apiClient.post.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 'mem-staff-2',
          shop_id: mockShopId,
          user_id: 'usr-new-cashier',
          role: 'staff',
          permissions: {
            inventory: { view: true },
            sales: { create: true },
          },
          email: 'cashier@kirana.store',
        },
      },
    });

    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            id: 'mem-staff-2',
            shop_id: mockShopId,
            user_id: 'usr-new-cashier',
            role: 'staff',
            permissions: {
              inventory: { view: true },
              sales: { create: true },
            },
            email: 'cashier@kirana.store',
            created_at: new Date().toISOString(),
          },
        ],
      },
    });

    fireEvent.click(screen.getByTestId('submit-add-staff'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(`/shops/${mockShopId}/staff`, {
        email: 'cashier@kirana.store',
        permissions: {
          inventory: { view: true },
          sales: { create: true },
        },
      });
    });

    expect(
      await screen.findByText(/Staff member \(cashier@kirana.store\) added successfully\./)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('add-staff-modal')).not.toBeInTheDocument();
    expect(screen.getByText('cashier@kirana.store')).toBeInTheDocument();
  });

  it('allows owner to edit permissions for existing staff member', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            id: 'mem-staff-1',
            shop_id: mockShopId,
            user_id: staffUserId,
            role: 'staff',
            permissions: {
              inventory: { view: true },
            },
            email: 'employee@kirana.store',
            created_at: '2026-02-01T12:00:00.000Z',
          },
        ],
      },
    });

    renderStaffPage();

    await screen.findByText('employee@kirana.store');

    // Click edit button
    fireEvent.click(screen.getByTestId(`edit-permissions-${staffUserId}`));

    expect(screen.getByTestId('edit-permissions-modal')).toBeInTheDocument();
    expect(screen.getByTestId('perm-inventory-view')).toBeChecked();
    expect(screen.getByTestId('perm-sales-create')).not.toBeChecked();

    // Toggle additional permission
    fireEvent.click(screen.getByTestId('perm-sales-create'));
    expect(screen.getByTestId('perm-sales-create')).toBeChecked();

    apiClient.patch.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 'mem-staff-1',
          shop_id: mockShopId,
          user_id: staffUserId,
          role: 'staff',
          permissions: {
            inventory: { view: true },
            sales: { create: true },
          },
          email: 'employee@kirana.store',
        },
      },
    });

    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            id: 'mem-staff-1',
            shop_id: mockShopId,
            user_id: staffUserId,
            role: 'staff',
            permissions: {
              inventory: { view: true },
              sales: { create: true },
            },
            email: 'employee@kirana.store',
            created_at: '2026-02-01T12:00:00.000Z',
          },
        ],
      },
    });

    fireEvent.click(screen.getByTestId('submit-update-permissions'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        `/shops/${mockShopId}/staff/${staffUserId}`,
        {
          permissions: {
            inventory: { view: true },
            sales: { create: true },
          },
        }
      );
    });

    expect(
      await screen.findByText(/Permissions updated successfully for employee@kirana.store\./)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('edit-permissions-modal')).not.toBeInTheDocument();
  });

  it('prompts confirmation and deletes staff member', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            id: 'mem-staff-1',
            shop_id: mockShopId,
            user_id: staffUserId,
            role: 'staff',
            permissions: {},
            email: 'leaving-staff@kirana.store',
            created_at: '2026-02-01T12:00:00.000Z',
          },
        ],
      },
    });

    renderStaffPage();

    await screen.findByText('leaving-staff@kirana.store');

    // Click remove button
    fireEvent.click(screen.getByTestId(`remove-staff-${staffUserId}`));

    expect(screen.getByTestId('remove-staff-dialog')).toBeInTheDocument();
    expect(screen.getByText(/Remove Staff Member\?/)).toBeInTheDocument();
    expect(screen.getAllByText('leaving-staff@kirana.store').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/They will immediately lose all access/)).toBeInTheDocument();

    apiClient.delete.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Staff member removed successfully',
      },
    });

    apiClient.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: [],
      },
    });

    fireEvent.click(screen.getByTestId('confirm-remove-staff'));

    await waitFor(() => {
      expect(apiClient.delete).toHaveBeenCalledWith(
        `/shops/${mockShopId}/staff/${staffUserId}`
      );
    });

    expect(
      await screen.findByText(/Staff member \(leaving-staff@kirana.store\) removed successfully\./)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('remove-staff-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-empty-state')).toBeInTheDocument();
  });
});
