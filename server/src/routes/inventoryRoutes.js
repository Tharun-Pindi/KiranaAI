import { Router } from 'express';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeShopPermission } from '../middleware/authorizeShopPermission.js';
import { validateBody } from '../middleware/validateBody.js';
import { applyStockMovement } from '../services/inventoryService.js';
import { inventoryMovementSchema } from '../validators/inventoryMovement.js';

export function createInventoryRouter({ authClient, serviceClient }) {
  const router = Router();

  router.post(
    '/movements',
    authenticateUser(authClient),
    validateBody(inventoryMovementSchema),
    authorizeShopPermission(serviceClient),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const data = await applyStockMovement(
        serviceClient,
        req.body,
        req.auth.userId,
      );

      return res.status(201).json({ success: true, data });
    }),
  );

  return router;
}
