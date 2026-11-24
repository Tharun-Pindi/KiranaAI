// Category Routes
// Handles category CRUD with proper authentication, validation, and authorization.

import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeCatalogPermission } from '../middleware/authorizeCatalogPermission.js';
import { validateBody } from '../middleware/validateBody.js';
import {
  getCategories,
  createCategory,
  updateCategory,
} from '../services/categoryService.js';
import { categorySchema, categoryUpdateSchema } from '../validators/categoryValidator.js';

// ---------- Validation middlewares ----------

// Validate GET query parameters: shop_id (UUID) and optional is_active ('true'|'false')
const getQuerySchema = z.object({
  shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
  is_active: z.enum(['true', 'false']).optional(),
});
function validateGetQuery(req, _res, next) {
  const result = getQuerySchema.safeParse(req.query);
  if (!result.success) {
    const msg = result.error.issues.map((e) => e.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  // Attach parsed values for the handler
  req.validatedQuery = result.data;
  return next();
}

// Validate PATCH parameters: shop_id (UUID) in query and categoryId (UUID) in route params
const patchParamsSchema = z.object({
  shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
  categoryId: z.string().uuid({ message: 'categoryId must be a valid UUID' }),
});
function validatePatchParams(req, _res, next) {
  const combined = { categoryId: req.params.categoryId, shop_id: req.query.shop_id };
  const result = patchParamsSchema.safeParse(combined);
  if (!result.success) {
    const msg = result.error.issues.map((e) => e.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  req.validatedParams = result.data;
  return next();
}

export function createCategoryRouter({ authClient, serviceClient }) {
  const router = Router();

  // GET / – List categories
  router.get(
    '/',
    authenticateUser(authClient),
    validateGetQuery,
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const shopId = req.catalogAccess.shopId;
      const { is_active } = req.validatedQuery;
      const filters = {};
      if (is_active !== undefined) {
        filters.is_active = is_active === 'true';
      }
      const data = await getCategories(serviceClient, shopId, filters);
      return res.json({ success: true, data });
    }),
  );

  // POST / – Create a category
  router.post(
    '/',
    authenticateUser(authClient),
    validateBody(categorySchema),
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const shopId = req.catalogAccess.shopId;
      const payload = { ...req.body, shop_id: shopId };
      const data = await createCategory(serviceClient, payload);
      return res.status(201).json({ success: true, data });
    }),
  );

  // PATCH /:categoryId – Update a category
  router.patch(
    '/:categoryId',
    authenticateUser(authClient),
    validatePatchParams,
    validateBody(categoryUpdateSchema),
    authorizeCatalogPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { categoryId } = req.validatedParams;
      const shopId = req.catalogAccess.shopId;
      const data = await updateCategory(serviceClient, shopId, categoryId, req.body);
      return res.json({ success: true, data });
    }),
  );

  return router;
}
