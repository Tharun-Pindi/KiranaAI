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

describe('StaffPage Invitations UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders invitations list with status badges and details', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url === `/shops/${mockShopId}/staff`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url === `/shops/${mockShopId}/invitations`) {
        return Promise.resolve({
          data: {
            success: true,
            data: [
              {
                id: 'inv-1',
                shop_id: mockShopId,
                email: 'invited1@kirana.store',
                status: 'pending',
                permissions: { inventory: { view: true } },
                expires_at: '2026-03-01T12:00:00.000Z',
              },
              {
                id: 'inv-2',
                shop_id: mockShopId,
                email: 'invited2@kirana.store',
                status: 'accepted',
                permissions: { sales: { create: true } },
                expires_at: '2026-03-01T12:00:00.000Z',
              },
              {
                id: 'inv-3',
                shop_id: mockShopId,
                email: 'invited3@kirana.store',
                status: 'expired',
                permissions: {},
                expires_at: '2026-01-01T12:00:00.000Z',
              },
              {
                id: 'inv-4',
                shop_id: mockShopId,
                email: 'invited4@kirana.store',
                status: 'revoked',
                permissions: {},
                expires_at: '2026-03-01T12:00:00.000Z',
              },
            ],
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    renderStaffPage();

    expect(await screen.findByText('Pending & Recent Invitations')).toBeInTheDocument();
    expect(screen.getByText('invited1@kirana.store')).toBeInTheDocument();
    expect(screen.getByText('invited2@kirana.store')).toBeInTheDocument();
    expect(screen.getByText('invited3@kirana.store')).toBeInTheDocument();
    expect(screen.getByText('invited4@kirana.store')).toBeInTheDocument();

    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText('Revoked')).toBeInTheDocument();

    // Resend and Revoke only present for pending
    expect(screen.getByTestId('resend-invitation-inv-1')).toBeInTheDocument();
    expect(screen.getByTestId('revoke-invitation-inv-1')).toBeInTheDocument();
    expect(screen.queryByTestId('resend-invitation-inv-2')).not.toBeInTheDocument();
  });

  it('displays empty state when no invitations exist', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url === `/shops/${mockShopId}/staff`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url === `/shops/${mockShopId}/invitations`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    renderStaffPage();

    expect(await screen.findByTestId('invitations-empty-state')).toBeInTheDocument();
    expect(screen.getByText('No Pending Invitations')).toBeInTheDocument();
  });

  it('opens Send Invitation modal, validates email, selects permissions, and sends invitation', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url === `/shops/${mockShopId}/staff`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url === `/shops/${mockShopId}/invitations`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    renderStaffPage();

    await screen.findByTestId('invitations-empty-state');

    // Click Invite Staff button in header
    fireEvent.click(screen.getByTestId('invite-staff-button'));

    expect(screen.getByTestId('send-invite-modal')).toBeInTheDocument();

    // Attempt submit with empty email -> form error
    fireEvent.click(screen.getByTestId('submit-send-invite'));
    expect(await screen.findByTestId('send-invite-error')).toHaveTextContent(
      'Staff email address is required.'
    );

    // Enter invalid email
    fireEvent.change(screen.getByTestId('invite-email-input'), {
      target: { value: 'invalid-email' },
    });
    fireEvent.click(screen.getByTestId('submit-send-invite'));
    expect(await screen.findByTestId('send-invite-error')).toHaveTextContent(
      'Please enter a valid email address.'
    );

    // Enter valid email
    fireEvent.change(screen.getByTestId('invite-email-input'), {
      target: { value: 'newemployee@kirana.store' },
    });

    // Check permissions
    fireEvent.click(screen.getByTestId('invite-perm-inventory-view'));
    fireEvent.click(screen.getByTestId('invite-perm-sales-create'));

    apiClient.post.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 'inv-new',
          shop_id: mockShopId,
          email: 'newemployee@kirana.store',
          status: 'pending',
          permissions: {
            inventory: { view: true },
            sales: { create: true },
          },
        },
      },
    });

    fireEvent.click(screen.getByTestId('submit-send-invite'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(`/shops/${mockShopId}/invitations`, {
        email: 'newemployee@kirana.store',
        permissions: {
          inventory: { view: true },
          sales: { create: true },
        },
      });
    });

    expect(
      await screen.findByText(/Invitation sent to newemployee@kirana.store successfully\./)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('send-invite-modal')).not.toBeInTheDocument();
  });

  it('resends an existing pending invitation', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url === `/shops/${mockShopId}/staff`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url === `/shops/${mockShopId}/invitations`) {
        return Promise.resolve({
          data: {
            success: true,
            data: [
              {
                id: 'inv-to-resend',
                shop_id: mockShopId,
                email: 'resendme@kirana.store',
                status: 'pending',
                permissions: {},
                expires_at: '2026-03-01T12:00:00.000Z',
              },
            ],
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    renderStaffPage();

    await screen.findByText('resendme@kirana.store');

    apiClient.post.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 'inv-to-resend',
          status: 'pending',
        },
      },
    });

    fireEvent.click(screen.getByTestId('resend-invitation-inv-to-resend'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        `/shops/${mockShopId}/invitations/inv-to-resend/resend`
      );
    });

    expect(
      await screen.findByText(/Invitation resent to resendme@kirana.store successfully\./)
    ).toBeInTheDocument();
  });

  it('revokes an existing pending invitation', async () => {
    apiClient.get.mockImplementation((url) => {
      if (url === `/shops/${mockShopId}/staff`) {
        return Promise.resolve({ data: { success: true, data: [] } });
      }
      if (url === `/shops/${mockShopId}/invitations`) {
        return Promise.resolve({
          data: {
            success: true,
            data: [
              {
                id: 'inv-to-revoke',
                shop_id: mockShopId,
                email: 'revokeme@kirana.store',
                status: 'pending',
                permissions: {},
                expires_at: '2026-03-01T12:00:00.000Z',
              },
            ],
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    renderStaffPage();

    await screen.findByText('revokeme@kirana.store');

    apiClient.post.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 'inv-to-revoke',
          status: 'revoked',
        },
      },
    });

    fireEvent.click(screen.getByTestId('revoke-invitation-inv-to-revoke'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        `/shops/${mockShopId}/invitations/inv-to-revoke/revoke`
      );
    });

    expect(
      await screen.findByText(/Invitation for revokeme@kirana.store revoked\./)
    ).toBeInTheDocument();
  });
});
