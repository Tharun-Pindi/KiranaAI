import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeShopPermission } from '../middleware/authorizeShopPermission.js';
import { validateBody } from '../middleware/validateBody.js';
import { validateIdempotencyKey } from '../middleware/validateIdempotencyKey.js';
import {
  applyStockMovementIdempotent,
  listBatches,
  listStockMovements,
} from '../services/inventoryService.js';
import { inventoryMovementSchema } from '../validators/inventoryMovement.js';

const validateShopIdQuery = (req, res, next) => {
  const result = z.string().uuid({ message: 'shop_id must be a valid UUID' }).safeParse(req.query?.shop_id);
  if (!result.success) {
    return next(new ApiError(400, 'invalid_request', 'shop_id must be a valid UUID'));
  }
  return next();
};

export function createInventoryRouter({
  authClient,
  serviceClient,
  transactionalWriteLimiter = (req, res, next) => next(),
}) {
  const router = Router();

  // GET /batches - List product batches for a shop
  router.get(
    '/batches',
    authenticateUser(authClient),
    validateShopIdQuery,
    authorizeShopPermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const shopId = req.shopAccess.shopId;
      const role = req.shopAccess?.role || 'staff';
      const data = await listBatches(serviceClient, shopId, role);
      return res.json({ success: true, data });
    }),
  );

  // GET /movements - List stock movements for a shop
  router.get(
    '/movements',
    authenticateUser(authClient),
    validateShopIdQuery,
    authorizeShopPermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const shopId = req.shopAccess.shopId;
      const role = req.shopAccess?.role || 'staff';
      const data = await listStockMovements(serviceClient, shopId, role);
      return res.json({ success: true, data });
    }),
  );

  router.post(
    '/movements',
    authenticateUser(authClient),
    transactionalWriteLimiter,
    validateBody(inventoryMovementSchema),
    authorizeShopPermission(serviceClient),
    validateIdempotencyKey,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const role = req.shopAccess?.role || 'staff';
      const movement = req.body;
      movement.shop_id = req.shopAccess.shopId;

      // Rule: Reject staff-supplied non-null unit_cost with HTTP 403
      if (role !== 'owner' && movement.unit_cost !== null && movement.unit_cost !== undefined) {
        throw new ApiError(403, 'unit_cost_forbidden', 'Staff may not specify or override unit_cost');
      }

      // If staff is receiving stock (movement_type === 'stock_received'), derive cost internally
      // only if product's purchase_cost_configured is true. If not configured, reject with 409.
      if (role !== 'owner' && movement.movement_type === 'stock_received' && !movement.product_batch_id) {
        const { data: product, error: prodErr } = await serviceClient
          .from('products')
          .select('id, purchase_cost, purchase_cost_configured')
          .eq('id', movement.product_id)
          .eq('shop_id', req.shopAccess.shopId)
          .maybeSingle();

        if (prodErr) {
          throw new ApiError(500, 'database_error', 'Failed to verify product purchase cost configuration');
        }

        if (!product) {
          throw new ApiError(404, 'resource_not_found', 'Product was not found');
        }

        if (!product.purchase_cost_configured) {
          throw new ApiError(
            409,
            'product_cost_not_configured',
            'Product purchase cost has not been configured by an owner. Receiving cannot proceed.',
          );
        }

        // Set verified configured unit_cost for the internal RPC
        movement.unit_cost = product.purchase_cost;
      }

      const data = await applyStockMovementIdempotent(
        serviceClient,
        movement,
        req.auth.userId,
        req.idempotencyKey,
      );

      return res.status(201).json({ success: true, data });
    }),
  );

  return router;
}
