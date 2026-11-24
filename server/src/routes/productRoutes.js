// Product Routes
// Implements product CRUD with proper authentication, validation, and authorization.

import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeCatalogPermission } from '../middleware/authorizeCatalogPermission.js';
import { validateBody } from '../middleware/validateBody.js';
import {
  getProducts,
  createProduct,
  updateProduct,
  archiveProduct,
} from '../services/productService.js';
import { productSchema, productUpdateSchema } from '../validators/productValidator.js';

// ---------- Validation middlewares ----------

// GET query validation: shop_id (UUID) required, optional category_id (UUID), optional include_archived ('true'|'false')
const getQuerySchema = z.object({
  shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
  category_id: z.string().uuid({ message: 'category_id must be a valid UUID' }).optional(),
  include_archived: z.enum(['true', 'false']).optional(),
});
function validateGetQuery(req, _res, next) {
  const result = getQuerySchema.safeParse(req.query);
  if (!result.success) {
    const msg = result.error.issues.map((e) => e.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  req.validatedQuery = result.data;
  return next();
}

// PATCH (and archive) params validation: shop_id in query, productId in params
const patchParamsSchema = z.object({
  shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
  productId: z.string().uuid({ message: 'productId must be a valid UUID' }),
});
function validatePatchParams(req, _res, next) {
  const combined = { shop_id: req.query?.shop_id, productId: req.params?.productId };
  const result = patchParamsSchema.safeParse(combined);
  if (!result.success) {
    const msg = result.error.issues.map((e) => e.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  req.validatedParams = result.data;
  return next();
}

export function createProductRouter({ authClient, serviceClient }) {
  const router = Router();

  // GET / – list products
  router.get(
    '/',
    authenticateUser(authClient),
    validateGetQuery,
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const shopId = req.catalogAccess.shopId;
      const { category_id: categoryId, include_archived: includeArchived } = req.validatedQuery;
      const filters = {};
      if (categoryId) filters.category_id = categoryId;
      if (includeArchived !== undefined) filters.includeArchived = includeArchived === 'true';
      const role = req.catalogAccess?.role || 'staff';
      const data = await getProducts(serviceClient, shopId, filters, role);
      return res.json({ success: true, data });
    }),
  );

  // POST / – create product
  router.post(
    '/',
    authenticateUser(authClient),
    validateBody(productSchema),
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const role = req.catalogAccess?.role || 'staff';
      const shopId = req.catalogAccess.shopId;
      // Staff cannot supply purchase_cost or configuration flag
      if (role !== 'owner') {
        if (Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost')) {
          throw new ApiError(403, 'purchase_cost_forbidden', 'Only owners may set purchase_cost');
        }
        if (Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost_configured')) {
          throw new ApiError(403, 'forbidden', 'Only owners may configure purchase cost state');
        }
      }

      // Never allow clients to set purchase_cost_configured directly
      const payload = { ...req.body, shop_id: shopId };
      delete payload.purchase_cost_configured;

      // If owner explicitly provided purchase_cost, mark configured
      if (role === 'owner' && Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost') && req.body.purchase_cost !== undefined) {
        payload.purchase_cost_configured = true;
      }

      const data = await createProduct(serviceClient, payload, role);
      return res.status(201).json({ success: true, data });
    }),
  );

  // PATCH /:productId – update product
  router.patch(
    '/:productId',
    authenticateUser(authClient),
    validatePatchParams,
    validateBody(productUpdateSchema),
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { productId } = req.validatedParams;
      const shopId = req.catalogAccess.shopId;
      const role = req.catalogAccess?.role || 'staff';
      // Staff cannot supply purchase_cost or configuration flag in updates
      if (role !== 'owner') {
        if (Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost')) {
          throw new ApiError(403, 'purchase_cost_forbidden', 'Only owners may set purchase_cost');
        }
        if (Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost_configured')) {
          throw new ApiError(403, 'forbidden', 'Only owners may configure purchase cost state');
        }
      }

      const updates = { ...req.body };
      delete updates.purchase_cost_configured;

      // If owner explicitly provided purchase_cost, mark configured
      if (role === 'owner' && Object.prototype.hasOwnProperty.call(req.body, 'purchase_cost') && req.body.purchase_cost !== undefined) {
        updates.purchase_cost_configured = true;
      }

      const data = await updateProduct(serviceClient, shopId, productId, updates, role);
      return res.json({ success: true, data });
    }),
  );

  // PATCH /:productId/archive – archive product
  router.patch(
    '/:productId/archive',
    authenticateUser(authClient),
    validatePatchParams,
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { productId } = req.validatedParams;
      const shopId = req.catalogAccess.shopId;
      const role = req.catalogAccess?.role || 'staff';
      const data = await archiveProduct(serviceClient, shopId, productId, role);
      return res.json({ success: true, data });
    }),
  );

  return router;
}
