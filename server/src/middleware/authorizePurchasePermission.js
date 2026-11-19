import { ApiError } from '../errors/ApiError.js';

/**
 * Middleware factory for purchase authorization.
 *
 * @param {object} serviceClient - Supabase service client
 * @param {string} requiredAction - 'view' | 'create' | 'receive'
 */
export function authorizePurchasePermission(serviceClient, requiredAction) {
  return async (req, res, next) => {
    const userId = req.auth?.userId;
    if (!userId) {
      return next(new ApiError(401, 'unauthorized', 'Authentication is required'));
    }

    // Resolve shop_id from body or query
    const shopId = req.body?.shop_id || req.query?.shop_id;
    if (!shopId) {
      return next(new ApiError(400, 'invalid_request', 'shop_id is required'));
    }

    // Verify shop exists and get owner
    let shopResult;
    try {
      shopResult = await serviceClient
        .from('shops')
        .select('owner_id')
        .eq('id', shopId)
        .maybeSingle();
    } catch {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Unable to verify shop'),
      );
    }

    if (shopResult.error) {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Unable to verify shop'),
      );
    }

    if (!shopResult.data) {
      return next(new ApiError(404, 'shop_not_found', 'Shop not found'));
    }

    // Owner has full access
    if (shopResult.data.owner_id === userId) {
      req.purchaseAccess = { role: 'owner', shopId };
      return next();
    }

    // Check staff membership and permissions
    let membershipResult;
    try {
      membershipResult = await serviceClient
        .from('shop_members')
        .select('role, permissions')
        .eq('shop_id', shopId)
        .eq('user_id', userId)
        .maybeSingle();
    } catch {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Unable to verify membership'),
      );
    }

    if (membershipResult.error) {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Unable to verify membership'),
      );
    }

    const membership = membershipResult.data;
    if (!membership || membership.role !== 'staff') {
      return next(new ApiError(403, 'forbidden', 'You are not a member of this shop'));
    }

    const permissions = membership.permissions || {};

    if (requiredAction === 'view') {
      if (permissions?.purchases?.view === true) {
        req.purchaseAccess = { role: 'staff', shopId };
        return next();
      }
      return next(new ApiError(403, 'forbidden', 'Insufficient purchase permissions'));
    }

    if (requiredAction === 'create') {
      if (permissions?.purchases?.create === true) {
        req.purchaseAccess = { role: 'staff', shopId };
        return next();
      }
      return next(new ApiError(403, 'forbidden', 'Insufficient purchase permissions'));
    }

    if (requiredAction === 'receive') {
      // Contract: inventory.receive is required for stock receiving
      if (permissions?.inventory?.receive === true) {
        req.purchaseAccess = { role: 'staff', shopId };
        return next();
      }
      return next(new ApiError(403, 'forbidden', 'Insufficient inventory receive permissions'));
    }

    return next(new ApiError(403, 'forbidden', 'Unsupported purchase action'));
  };
}
