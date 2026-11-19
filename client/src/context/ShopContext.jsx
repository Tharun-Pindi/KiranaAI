import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from 'react';
import apiClient from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';

export const ShopContext = createContext(null);

export function ShopProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [memberships, setMemberships] = useState([]);
  const [currentShop, setCurrentShop] = useState(null);
  const [loadingShops, setLoadingShops] = useState(true);
  const [shopError, setShopError] = useState(null);

  const fetchMemberships = useCallback(async () => {
    if (!user) {
      setMemberships([]);
      setCurrentShop(null);
      setLoadingShops(false);
      return [];
    }

    setLoadingShops(true);
    setShopError(null);
    try {
      const response = await apiClient.get('/shops/memberships');
      const data = response.data?.data || [];
      setMemberships(data);

      const shopsList = data.map((m) => m.shop).filter(Boolean);
      if (shopsList.length > 0) {
        // Preserve currentShop if still in list, else default to first
        setCurrentShop((prev) => {
          if (prev && shopsList.some((s) => s.id === prev.id)) {
            return prev;
          }
          return shopsList[0];
        });
      } else {
        setCurrentShop(null);
      }
      return data;
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to load shops';
      setShopError(msg);
      return [];
    } finally {
      setLoadingShops(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      fetchMemberships();
    }
  }, [user, authLoading, fetchMemberships]);

  const createShop = useCallback(
    async (name) => {
      setShopError(null);
      const response = await apiClient.post('/shops', { name });
      const newShop = response.data?.data;
      await fetchMemberships();
      if (newShop) {
        setCurrentShop(newShop);
      }
      return newShop;
    },
    [fetchMemberships]
  );

  const shops = useMemo(() => {
    return memberships.map((m) => m.shop).filter(Boolean);
  }, [memberships]);

  const currentMembership = useMemo(() => {
    if (!currentShop?.id) return null;
    return memberships.find((m) => m.shop_id === currentShop.id || m.shop?.id === currentShop.id) || null;
  }, [memberships, currentShop]);

  const hasPermission = useCallback(
    (module, permission) => {
      if (!currentShop) return false;

      // Owner check:
      // 1. If currentShop.owner_id matches authenticated user id
      // 2. OR currentMembership role is 'owner'
      const isOwner =
        (user?.id && currentShop.owner_id === user.id) ||
        currentMembership?.role === 'owner';

      if (isOwner) {
        return true;
      }

      // Staff check: requires an exact boolean true
      if (currentMembership?.role === 'staff') {
        return currentMembership.permissions?.[module]?.[permission] === true;
      }

      return false;
    },
    [user, currentShop, currentMembership]
  );

  const value = useMemo(
    () => ({
      memberships,
      shops,
      currentShop,
      currentMembership,
      hasPermission,
      loadingShops: authLoading || loadingShops,
      shopError,
      fetchMemberships,
      createShop,
      setCurrentShop,
      hasShop: shops.length > 0,
    }),
    [
      memberships,
      shops,
      currentShop,
      currentMembership,
      hasPermission,
      authLoading,
      loadingShops,
      shopError,
      fetchMemberships,
      createShop,
    ]
  );

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const context = useContext(ShopContext);
  if (!context) {
    throw new Error('useShop must be used within a ShopProvider');
  }
  return context;
}

export default ShopContext;
