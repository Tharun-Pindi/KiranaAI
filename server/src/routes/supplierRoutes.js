// Supplier Routes
// Implements CRUD for suppliers with authentication and permission checks.

import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import {
  getSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  archiveSupplier,
} from '../services/supplierService.js';
import { supplierCreateSchema, supplierUpdateSchema } from '../validators/supplierValidator.js';
import { authorizeSupplierPermission } from '../middleware/authorizeSupplierPermission.js';
// Import association service functions
import {
  listSupplierProducts,
  createSupplierProduct,
  updateSupplierProduct,
  deleteSupplierProduct,
} from '../services/supplierAssociationService.js';
// Import association validators
import {
  supplierAssociationCreateSchema,
  supplierAssociationUpdateSchema,
} from '../validators/supplierAssociationValidator.js';

// Helper middleware to validate a UUID parameter (either in params, query or body)
const validateUuidParam = (paramName, location = 'params') => {
  return (req, res, next) => {
    const value =
      location === 'params'
        ? req.params[paramName]
        : location === 'query'
        ? req.query[paramName]
        : req.body[paramName];
    const result = z.string().uuid().safeParse(value);
    if (!result.success) {
      return next(new ApiError(400, 'invalid_request', `${paramName} must be a valid UUID`));
    }
    return next();
  };
};

export function createSupplierRouter({ authClient, serviceClient }) {
  const router = Router();

  // List suppliers for a shop – shop_id is required in query string
  router.get(
    '/',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const shopId = req.supplierAccess.shopId;
      const data = await getSuppliers(serviceClient, shopId);
      return res.json({ success: true, data });
    })
  );

  // Get a single supplier – both shop_id (query) and supplierId (path) must be UUIDs
  router.get(
    '/:supplierId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const data = await getSupplier(serviceClient, shopId, supplierId);
      return res.json({ success: true, data });
    })
  );

  // Create supplier – shop_id comes from request body and is validated by the auth middleware
  router.post(
    '/',
    authenticateUser(authClient),
    validateBody(supplierCreateSchema),
    // shop_id validation – required and UUID
    validateUuidParam('shop_id', 'body'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const shopId = req.supplierAccess.shopId;
      const data = await createSupplier(serviceClient, { ...req.body, shop_id: shopId });
      return res.status(201).json({ success: true, data });
    })
  );

  // Update supplier – shop_id in query, supplierId in path
  router.patch(
    '/:supplierId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    validateBody(supplierUpdateSchema),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const data = await updateSupplier(serviceClient, shopId, supplierId, req.body);
      return res.json({ success: true, data });
    })
  );

  // Archive (soft‑delete) supplier – shop_id in query, supplierId in path
  router.delete(
    '/:supplierId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const data = await archiveSupplier(serviceClient, shopId, supplierId);
      return res.json({ success: true, data });
    })
  );

  // ---------------------------------------------------------------------
  // Product‑Supplier Association routes (nested under a supplier)
  // ---------------------------------------------------------------------

  // GET /:supplierId/products – list products for a supplier in a shop
  router.get(
    '/:supplierId/products',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const role = req.supplierAccess?.role || 'staff';
      const data = await listSupplierProducts(serviceClient, shopId, supplierId, role);
      return res.json({ success: true, data });
    })
  );

  // POST /:supplierId/products – create association
  router.post(
    '/:supplierId/products',
    authenticateUser(authClient),
    validateUuidParam('supplierId', 'params'),
    validateBody(supplierAssociationCreateSchema),
    // Body schema validates shop_id and product_id UUIDs
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const role = req.supplierAccess?.role || 'staff';
      if (role !== 'owner' && Object.prototype.hasOwnProperty.call(req.body, 'last_purchase_cost')) {
        throw new ApiError(403, 'last_purchase_cost_forbidden', 'Staff cannot supply last_purchase_cost');
      }
      const data = await createSupplierProduct(serviceClient, { ...req.body, shop_id: shopId }, supplierId, role);
      return res.status(201).json({ success: true, data });
    })
  );

  // PATCH /:supplierId/products/:productId – update association
  router.patch(
    '/:supplierId/products/:productId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    validateUuidParam('productId', 'params'),
    validateBody(supplierAssociationUpdateSchema),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId, productId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const role = req.supplierAccess?.role || 'staff';
      if (role !== 'owner' && Object.prototype.hasOwnProperty.call(req.body, 'last_purchase_cost')) {
        throw new ApiError(403, 'last_purchase_cost_forbidden', 'Staff cannot supply last_purchase_cost');
      }
      const data = await updateSupplierProduct(serviceClient, shopId, supplierId, productId, req.body, role);
      return res.json({ success: true, data });
    })
  );

  // DELETE /:supplierId/products/:productId – remove association
  router.delete(
    '/:supplierId/products/:productId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('supplierId', 'params'),
    validateUuidParam('productId', 'params'),
    authorizeSupplierPermission(serviceClient),
    asyncHandler(async (req, res) => {
      const { supplierId, productId } = req.params;
      const shopId = req.supplierAccess.shopId;
      const role = req.supplierAccess?.role || 'staff';
      const data = await deleteSupplierProduct(serviceClient, shopId, supplierId, productId, role);
      return res.json({ success: true, data });
    })
  );

  return router;
}
