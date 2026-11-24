import { ApiError } from '../errors/ApiError.js';
import { resolveShopId } from './resolveShopId.js';

const movementPermissions = Object.freeze({
  stock_received: ['inventory', 'receive'],
  sale_deduction: ['sales', 'create'],
  manual_adjustment: ['inventory', 'adjust'],
  damaged_stock: ['inventory', 'damage'],
  customer_return: ['sales', 'return'],
  supplier_return: ['purchases', 'return'],
  stock_reconciliation: ['inventory', 'reconcile'],
});

export function authorizeShopPermission(serviceClient, requiredPermission = null) {
  return async (req, res, next) => {
    const { shopId, error: shopIdError } = resolveShopId(req);
    if (shopIdError) {
      return next(shopIdError);
    }

    let permissionPath = null;
    if (requiredPermission) {
      permissionPath = Array.isArray(requiredPermission) ? requiredPermission : ['inventory', requiredPermission];
    } else if (req.body?.movement_type) {
      permissionPath = movementPermissions[req.body.movement_type];
      if (!permissionPath) {
        return next(
          new ApiError(400, 'invalid_movement_type', 'Unsupported stock movement'),
        );
      }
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
        new ApiError(503, 'authorization_unavailable', 'Authorization is unavailable'),
      );
    }

    if (shopResult.error) {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Authorization is unavailable'),
      );
    }

    if (!shopResult.data) {
      return next(new ApiError(404, 'shop_not_found', 'Shop was not found'));
    }

    if (shopResult.data.owner_id === req.auth.userId) {
      req.shopAccess = Object.freeze({ role: 'owner', shopId });
      return next();
    }

    let membershipResult;
    try {
      membershipResult = await serviceClient
        .from('shop_members')
        .select('role, permissions')
        .eq('shop_id', shopId)
        .eq('user_id', req.auth.userId)
        .maybeSingle();
    } catch {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Authorization is unavailable'),
      );
    }

    if (membershipResult.error) {
      return next(
        new ApiError(503, 'authorization_unavailable', 'Authorization is unavailable'),
      );
    }

    const membership = membershipResult.data;
    if (!membership || membership.role !== 'staff') {
      return next(
        new ApiError(403, 'forbidden', 'You are not authorized for this shop'),
      );
    }

    if (permissionPath) {
      const [moduleName, permissionName] = permissionPath;
      if (membership.permissions?.[moduleName]?.[permissionName] !== true) {
        return next(
          new ApiError(
            403,
            'forbidden',
            'You do not have permission for this inventory action',
          ),
        );
      }
    }

    req.shopAccess = Object.freeze({ role: 'staff', shopId });
    return next();
  };
}
