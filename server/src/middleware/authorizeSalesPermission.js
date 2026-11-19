import { ApiError } from '../errors/ApiError.js';

/**
 * Sales authorization middleware.
 *
 * @param {object} serviceClient
 * @param {'view' | 'create'} requiredAction
 */
export function authorizeSalesPermission(serviceClient, requiredAction) {
  return async (req, res, next) => {
    const userId = req.auth?.userId;

    if (!userId) {
      return next(
        new ApiError(401, 'unauthorized', 'Authentication is required'),
      );
    }

    // Reject unsupported actions before checking owner privileges.
    if (!['view', 'create'].includes(requiredAction)) {
      return next(
        new ApiError(403, 'forbidden', 'Unsupported sales action'),
      );
    }

    const shopId = req.body?.shop_id || req.query?.shop_id;

    if (!shopId) {
      return next(
        new ApiError(400, 'invalid_request', 'shop_id is required'),
      );
    }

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

    if (shopResult.data.owner_id === userId) {
      req.salesAccess = Object.freeze({
        role: 'owner',
        shopId,
      });
      return next();
    }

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
        new ApiError(
          503,
          'authorization_unavailable',
          'Unable to verify membership',
        ),
      );
    }

    if (membershipResult.error) {
      return next(
        new ApiError(
          503,
          'authorization_unavailable',
          'Unable to verify membership',
        ),
      );
    }

    const membership = membershipResult.data;

    if (!membership || membership.role !== 'staff') {
      return next(
        new ApiError(403, 'forbidden', 'You are not a member of this shop'),
      );
    }

    const allowed =
      membership.permissions?.sales?.[requiredAction] === true;

    if (!allowed) {
      return next(
        new ApiError(403, 'forbidden', 'Insufficient sales permissions'),
      );
    }

    req.salesAccess = Object.freeze({
      role: 'staff',
      shopId,
    });

    return next();
  };
}