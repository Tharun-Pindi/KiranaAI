// Authorization middleware for catalog (products & categories)
// Derives user identity from req.auth.userId (set by authenticateUser)
// Checks that the requested shop exists and that the user is a member.
// Owner gets full access. Staff read access is allowed for members.
// Staff mutation access requires permissions.products.manage === true.
// Rejects non‑members and unauthenticated users.
// Supports shop_id from body, query, or route params.

import { ApiError } from '../errors/ApiError.js';

export function authorizeCatalogPermission(serviceClient) {
  return async (req, res, next) => {
    const userId = req.auth?.userId;
    if (!userId) {
      return next(new ApiError(401, 'unauthorized', 'Authentication is required'));
    }

    // Resolve shop_id from possible locations
    const shopId =
      req.body?.shop_id ||
      req.query?.shop_id ||
      req.params?.shop_id;

    if (!shopId) {
      return next(new ApiError(400, 'invalid_request', 'shop_id is required'));
    }

    // Verify shop exists and fetch owner_id
    let shopResult;
    try {
      shopResult = await serviceClient
        .from('shops')
        .select('owner_id')
        .eq('id', shopId)
        .maybeSingle();
    } catch (e) {
      return next(new ApiError(503, 'authorization_unavailable', 'Unable to verify shop'));
    }

    if (shopResult.error) {
      return next(new ApiError(503, 'authorization_unavailable', 'Unable to verify shop'));
    }
    if (!shopResult.data) {
      return next(new ApiError(404, 'shop_not_found', 'Shop not found'));
    }

    // Owner has full access
    if (shopResult.data.owner_id === userId) {
      req.catalogAccess = Object.freeze({ role: 'owner' });
      return next();
    }

    // Fetch membership (if any)
    let membershipResult;
    try {
      membershipResult = await serviceClient
        .from('shop_members')
        .select('role, permissions')
        .eq('shop_id', shopId)
        .eq('user_id', userId)
        .maybeSingle();
    } catch (e) {
      return next(new ApiError(503, 'authorization_unavailable', 'Unable to verify membership'));
    }
    if (membershipResult.error) {
      return next(new ApiError(503, 'authorization_unavailable', 'Unable to verify membership'));
    }
    const membership = membershipResult.data;
    if (!membership) {
      return next(new ApiError(403, 'forbidden', 'You are not a member of this shop'));
    }

    // Ensure the member has the exact role 'staff'
    if (membership.role !== 'staff') {
      return next(new ApiError(403, 'forbidden', 'You are not authorized for this shop'));
    }

    // Staff read access is always allowed for members
    const isRead = req.method === 'GET';
    if (isRead) {
      req.catalogAccess = Object.freeze({ role: 'staff' });
      return next();
    }

    // For mutations, require explicit permission
    const hasPermission =
      membership.permissions?.products?.manage === true;
    if (hasPermission) {
      req.catalogAccess = Object.freeze({ role: 'staff' });
      return next();
    }

    return next(new ApiError(403, 'forbidden', 'Insufficient catalog permissions'));
  };
}
