import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import { authorizeSalesPermission } from '../middleware/authorizeSalesPermission.js';
import { saleCreateSchema } from '../validators/salesValidator.js';
import {
  getSales, getSaleProducts,
  getSaleById,
  createSale,
} from '../services/salesService.js';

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
      return next(
        new ApiError(
          400,
          'invalid_request',
          `${paramName} must be a valid UUID`,
        ),
      );
    }

    return next();
  };
};

export function createSalesRouter({
  authClient,
  serviceClient,
  getUserClient,
  transactionalWriteLimiter = (req, res, next) => next(),
}) {
  const router = Router();

  // Staff reads use their scoped client; owner reads use the server-only
  // client because authenticated users cannot select sale item cost columns.
  const getAuthenticatedReadClient = (req) => {
    if (typeof getUserClient !== 'function') {
      throw new ApiError(
        503,
        'read_client_unavailable',
        'Authenticated database access is unavailable',
      );
    }

    const authorization = req.get('authorization');
    const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);

    if (!match) {
      throw new ApiError(
        401,
        'unauthorized',
        'A valid access token is required',
      );
    }

    try {
      return getUserClient(match[1]);
    } catch {
      throw new ApiError(
        503,
        'read_client_unavailable',
        'Unable to initialize authenticated database access',
      );
    }
  };

  const getSalesReadContext = (req) => {
    const role = req.salesAccess?.role;

    if (role === 'owner') {
      return {
        userClient: serviceClient,
        role,
        shopId: req.salesAccess.shopId,
      };
    }

    if (role !== 'staff') {
      throw new ApiError(403, 'forbidden', 'Sales access is required');
    }

    return {
      userClient: getAuthenticatedReadClient(req),
      role,
      shopId: req.salesAccess.shopId,
    };
  };

  // GET / - List sales for a shop.
  router.get(
    '/',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    authorizeSalesPermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { userClient, role, shopId } = getSalesReadContext(req);

      const data = await getSales(userClient, shopId, { role });

      return res.json({
        success: true,
        data,
      });
    }),
  );

  // GET /products - List products for sales.
  router.get(
    '/products',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    authorizeSalesPermission(serviceClient, 'create'),
    asyncHandler(async (req, res) => {
      const shopId = req.salesAccess.shopId;
      const products = await getSaleProducts(serviceClient, shopId);
      return res.json({ success: true, data: products });
    }),
  );

  // GET /:saleId - Retrieve a sale and its line items.
  router.get(
    '/:saleId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('saleId', 'params'),
    authorizeSalesPermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { saleId } = req.params;
      const { userClient, role, shopId } = getSalesReadContext(req);

      const data = await getSaleById(userClient, shopId, saleId, { role });

      return res.json({
        success: true,
        data,
      });
    }),
  );

  // POST / - Create a sale and deduct stock transactionally.
  router.post(
    '/',
    authenticateUser(authClient),
    transactionalWriteLimiter,
    validateBody(saleCreateSchema),
    authorizeSalesPermission(serviceClient, 'create'),
    asyncHandler(async (req, res) => {
      const actorUserId = req.auth.userId;
      const shopId = req.salesAccess.shopId;

      const data = await createSale(
        serviceClient,
        { ...req.body, shop_id: shopId },
        actorUserId,
      );

      // A replay returns the original sale without creating another one.
      const status = data?.idempotent_replay === true ? 200 : 201;

      return res.status(status).json({
        success: true,
        data,
      });
    }),
  );

  return router;
}