import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, renderHook, waitFor } from '@testing-library/react';
import { ShopProvider, useShop } from './ShopContext.jsx';
import { AuthContext } from './AuthContext.jsx';
import apiClient from '../lib/api.js';

describe('ShopContext', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('throws an error if useShop is accessed outside ShopProvider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useShop())).toThrow(
      'useShop must be used within a ShopProvider'
    );
    consoleSpy.mockRestore();
  });

  it('fetches shop memberships when an authenticated user is present', async () => {
    const mockMemberships = [
      {
        id: 'mem-1',
        shop_id: 'shop-1',
        role: 'owner',
        shop: { id: 'shop-1', name: 'Krishna Stores', owner_id: 'usr-1' },
      },
    ];

    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, data: mockMemberships },
    });

    const mockAuth = {
      user: { id: 'usr-1', email: 'owner@kirana.store' },
      loading: false,
    };

    function Consumer() {
      const { shops, currentShop, loadingShops } = useShop();
      if (loadingShops) return <div>Loading...</div>;
      return (
        <div>
          <span data-testid="shop-count">{shops.length}</span>
          <span data-testid="current-shop-name">{currentShop?.name}</span>
        </div>
      );
    }

    render(
      <AuthContext.Provider value={mockAuth}>
        <ShopProvider>
          <Consumer />
        </ShopProvider>
      </AuthContext.Provider>
    );

    const countEl = await screen.findByTestId('shop-count');
    expect(countEl).toHaveTextContent('1');
    expect(screen.getByTestId('current-shop-name')).toHaveTextContent('Krishna Stores');
  });

  it('calls createShop API and updates active shop', async () => {
    const initialMemberships = [];
    const createdShop = { id: 'shop-new', name: 'New Mart', owner_id: 'usr-1' };
    const updatedMemberships = [
      {
        id: 'mem-new',
        shop_id: 'shop-new',
        role: 'owner',
        shop: createdShop,
      },
    ];

    vi.spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: { success: true, data: initialMemberships } })
      .mockResolvedValueOnce({ data: { success: true, data: updatedMemberships } });

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: createdShop },
    });

    const mockAuth = {
      user: { id: 'usr-1', email: 'owner@kirana.store' },
      loading: false,
    };

    let shopCtx;
    function Consumer() {
      shopCtx = useShop();
      return <div>Ready</div>;
    }

    render(
      <AuthContext.Provider value={mockAuth}>
        <ShopProvider>
          <Consumer />
        </ShopProvider>
      </AuthContext.Provider>
    );

    await act(async () => {
      const result = await shopCtx.createShop('New Mart');
      expect(result.name).toBe('New Mart');
    });

    expect(postSpy).toHaveBeenCalledWith('/shops', { name: 'New Mart' });
  });

  describe('permission helper and currentMembership', () => {
    it('grants owner access even without a shop_members row', async () => {
      const mockMemberships = [
        {
          id: 'mem-1',
          shop_id: 'shop-owner-only',
          // Notice: no role or invalid role, but shop.owner_id matches auth user id
          role: null,
          shop: { id: 'shop-owner-only', name: 'Owner Store', owner_id: 'owner-uuid' },
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'owner-uuid', email: 'owner@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-owner-only'));
      expect(shopCtx.currentShop?.id).toBe('shop-owner-only');
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(true);
      expect(shopCtx.hasPermission('inventory', 'adjust')).toBe(true);
      expect(shopCtx.hasPermission('anything', 'whatever')).toBe(true);
    });

    it('grants owner access when membership role is owner', async () => {
      const mockMemberships = [
        {
          id: 'mem-1',
          shop_id: 'shop-owner',
          role: 'owner',
          shop: { id: 'shop-owner', name: 'Owner Store', owner_id: 'other-uuid' },
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'user-uuid', email: 'owner@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-owner'));
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(true);
    });

    it('handles staff with explicitly granted permission', async () => {
      const mockMemberships = [
        {
          id: 'mem-staff',
          shop_id: 'shop-staff',
          role: 'staff',
          permissions: {
            inventory: {
              receive: true,
              damage: true,
            },
          },
          shop: { id: 'shop-staff', name: 'Staff Store', owner_id: 'owner-uuid' },
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'staff-uuid', email: 'staff@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-staff'));
      expect(shopCtx.currentMembership?.role).toBe('staff');
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(true);
      expect(shopCtx.hasPermission('inventory', 'damage')).toBe(true);
    });

    it('denies staff when permission is explicitly false, missing, or invalid value', async () => {
      const mockMemberships = [
        {
          id: 'mem-staff',
          shop_id: 'shop-staff',
          role: 'staff',
          permissions: {
            inventory: {
              receive: false,
              adjust: 'true', // string, not exact boolean true
              damage: 1, // number, not exact boolean true
              reconcile: null,
            },
          },
          shop: { id: 'shop-staff', name: 'Staff Store', owner_id: 'owner-uuid' },
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'staff-uuid', email: 'staff@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-staff'));
      // Explicit false
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(false);
      // String 'true'
      expect(shopCtx.hasPermission('inventory', 'adjust')).toBe(false);
      // Number 1
      expect(shopCtx.hasPermission('inventory', 'damage')).toBe(false);
      // Null
      expect(shopCtx.hasPermission('inventory', 'reconcile')).toBe(false);
      // Missing permission key
      expect(shopCtx.hasPermission('inventory', 'view')).toBe(false);
      // Missing module
      expect(shopCtx.hasPermission('sales', 'create')).toBe(false);
    });

    it('denies access when there is no membership and user is not owner', async () => {
      const mockMemberships = [
        {
          id: 'mem-other',
          shop_id: 'shop-1',
          role: 'staff',
          permissions: { inventory: { receive: true } },
          shop: { id: 'shop-1', name: 'Store 1', owner_id: 'owner-uuid' },
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'staff-uuid', email: 'staff@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-1'));

      // Set active shop to another shop for which no membership exists
      await act(async () => {
        shopCtx.setCurrentShop({ id: 'shop-unknown', name: 'Unknown Shop', owner_id: 'someone-else' });
      });

      expect(shopCtx.currentMembership).toBeNull();
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(false);
    });

    it('handles switching between shops with different permissions without carryover', async () => {
      const shop1 = { id: 'shop-1', name: 'Store 1', owner_id: 'owner-uuid' };
      const shop2 = { id: 'shop-2', name: 'Store 2', owner_id: 'owner-uuid' };

      const mockMemberships = [
        {
          id: 'mem-1',
          shop_id: 'shop-1',
          role: 'staff',
          permissions: { inventory: { receive: true, adjust: false } },
          shop: shop1,
        },
        {
          id: 'mem-2',
          shop_id: 'shop-2',
          role: 'staff',
          permissions: { inventory: { receive: false, adjust: true } },
          shop: shop2,
        },
      ];

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: mockMemberships },
      });

      const mockAuth = {
        user: { id: 'staff-uuid', email: 'staff@store.com' },
        loading: false,
      };

      let shopCtx;
      function Consumer() {
        shopCtx = useShop();
        return <div>Ready</div>;
      }

      render(
        <AuthContext.Provider value={mockAuth}>
          <ShopProvider>
            <Consumer />
          </ShopProvider>
        </AuthContext.Provider>
      );

      await waitFor(() => expect(shopCtx.currentShop?.id).toBe('shop-1'));

      // Initially active shop is shop-1
      expect(shopCtx.currentShop.id).toBe('shop-1');
      expect(shopCtx.currentMembership.shop_id).toBe('shop-1');
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(true);
      expect(shopCtx.hasPermission('inventory', 'adjust')).toBe(false);

      // Switch to shop-2
      await act(async () => {
        shopCtx.setCurrentShop(shop2);
      });

      expect(shopCtx.currentShop.id).toBe('shop-2');
      expect(shopCtx.currentMembership.shop_id).toBe('shop-2');
      // Permissions must reflect shop-2, no carryover from shop-1
      expect(shopCtx.hasPermission('inventory', 'receive')).toBe(false);
      expect(shopCtx.hasPermission('inventory', 'adjust')).toBe(true);
    });
  });
});
