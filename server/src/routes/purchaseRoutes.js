import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import { authorizePurchasePermission } from '../middleware/authorizePurchasePermission.js';
import {
  purchaseCreateSchema,
  purchaseReceiveSchema,
} from '../validators/purchaseValidator.js';
import {
  getPurchases,
  getPurchase,
  createPurchaseOrder,
  receivePurchaseOrder,
} from '../services/purchaseService.js';
import { createSupabaseStorage } from '../services/storage/supabaseStorage.js';
import {
  createPurchaseReceiptAttachmentUploadUrl,
  confirmPurchaseReceiptAttachment,
  listPurchaseReceiptAttachments,
  createPurchaseReceiptAttachmentDownloadUrl,
} from '../services/purchaseReceiptAttachmentService.js';
import {
  purchaseReceiptAttachmentUploadSchema,
  purchaseReceiptAttachmentConfirmSchema,
} from '../validators/purchaseReceiptAttachmentValidator.js';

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
        new ApiError(400, 'invalid_request', `${paramName} must be a valid UUID`),
      );
    }
    return next();
  };
};

export function createPurchaseRouter({
  authClient,
  serviceClient,
  getUserClient,
  storage: customStorage,
  attachmentUrlLimiter = (req, res, next) => next(),
  transactionalWriteLimiter = (req, res, next) => next(),
}) {
  const router = Router();
  const storage = customStorage || (serviceClient ? createSupabaseStorage(serviceClient) : null);

  // Helper to get client for RLS reads if available, else serviceClient
  const getReadClient = (req) => {
    if (getUserClient) {
      const authorization = req.get('authorization');
      const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
      if (match) {
        return getUserClient(match[1]);
      }
    }
    return serviceClient;
  };

  // GET / - List purchase orders for a shop
  router.get(
    '/',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    authorizePurchasePermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const shopId = req.purchaseAccess.shopId;
      const role = req.purchaseAccess?.role || 'staff';
      // Use serviceClient to guarantee read access after revoking authenticated SELECT,
      // and filter fields via role in getPurchases
      const data = await getPurchases(serviceClient, shopId, role);
      return res.json({ success: true, data });
    }),
  );

  // GET /:purchaseId - Retrieve purchase order details and line items
  router.get(
    '/:purchaseId',
    authenticateUser(authClient),
    validateUuidParam('shop_id', 'query'),
    validateUuidParam('purchaseId', 'params'),
    authorizePurchasePermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { purchaseId } = req.params;
      const shopId = req.purchaseAccess.shopId;
      const role = req.purchaseAccess?.role || 'staff';
      // Use serviceClient to guarantee read access after revoking authenticated SELECT,
      // and filter fields via role in getPurchase
      const data = await getPurchase(serviceClient, shopId, purchaseId, role);
      return res.json({ success: true, data });
    }),
  );

  // POST / - Create purchase order
  router.post(
    '/',
    authenticateUser(authClient),
    transactionalWriteLimiter,
    validateBody(purchaseCreateSchema),
    authorizePurchasePermission(serviceClient, 'create'),
    asyncHandler(async (req, res) => {
      const actorUserId = req.auth.userId;
      const role = req.purchaseAccess?.role || 'staff';
      const shopId = req.purchaseAccess.shopId;
      const body = { ...req.body, shop_id: shopId };

      if (role === 'owner') {
        for (const item of body.items) {
          if (
            item.unit_cost === undefined ||
            item.unit_cost === null ||
            typeof item.unit_cost !== 'number' ||
            Number.isNaN(item.unit_cost) ||
            item.unit_cost < 0
          ) {
            throw new ApiError(400, 'unit_cost_missing', 'Each purchase item must have a valid nonnegative numeric unit_cost');
          }
        }
      } else {
        // Staff cannot supply unit_cost or line_total
        for (const item of body.items) {
          if (Object.prototype.hasOwnProperty.call(item, 'unit_cost')) {
            throw new ApiError(403, 'unit_cost_forbidden', 'Staff cannot supply unit_cost');
          }
          if (Object.prototype.hasOwnProperty.call(item, 'line_total')) {
            throw new ApiError(403, 'line_total_forbidden', 'Staff cannot supply line_total');
          }
        }

        // Derive costs server-side from product's configured purchase cost
        const productIds = body.items.map((i) => i.product_id);
        const { data: products, error: prodErr } = await serviceClient
          .from('products')
          .select('id, purchase_cost, purchase_cost_configured')
          .in('id', productIds)
          .eq('shop_id', shopId);

        if (prodErr) {
          throw new ApiError(500, 'database_error', 'Failed to retrieve products for cost verification');
        }

        const productMap = new Map((products || []).map((p) => [p.id, p]));

        for (const item of body.items) {
          const product = productMap.get(item.product_id);
          if (!product) {
            throw new ApiError(404, 'resource_not_found', `Product ${item.product_id} not found in this shop`);
          }
          if (!product.purchase_cost_configured) {
            throw new ApiError(
              409,
              'product_cost_not_configured',
              `Product "${item.product_id}" purchase cost has not been configured by an owner`,
            );
          }
          item.unit_cost = product.purchase_cost;
        }
      }

      const data = await createPurchaseOrder(
        serviceClient,
        body,
        actorUserId,
      );

      if (role !== 'owner' && data && typeof data === 'object') {
        const { total_amount, ...safeData } = data;
        return res.status(201).json({ success: true, data: safeData });
      }

      return res.status(201).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receive - Receive stock against a purchase order
  router.post(
    '/:purchaseId/receive',
    authenticateUser(authClient),
    transactionalWriteLimiter,
    validateUuidParam('purchaseId', 'params'),
    validateBody(purchaseReceiveSchema),
    authorizePurchasePermission(serviceClient, 'receive'),
    asyncHandler(async (req, res) => {
      const { purchaseId } = req.params;
      const actorUserId = req.auth.userId;
      const shopId = req.purchaseAccess.shopId;
      const data = await receivePurchaseOrder(
        serviceClient,
        purchaseId,
        { ...req.body, shop_id: shopId },
        actorUserId,
      );
      return res.status(200).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receipts/:receiptId/attachments/upload-url - Generate signed upload URL
  router.post(
    '/:purchaseId/receipts/:receiptId/attachments/upload-url',
    authenticateUser(authClient),
    attachmentUrlLimiter,
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateBody(purchaseReceiptAttachmentUploadSchema),
    authorizePurchasePermission(serviceClient, 'receive'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId } = req.params;
      const shopId = req.purchaseAccess.shopId;
      const { file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes } = req.body;
      const data = await createPurchaseReceiptAttachmentUploadUrl(
        serviceClient,
        storage,
        { shopId, purchaseId, receiptId, fileName, mimeType, sizeBytes },
      );
      return res.status(200).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receipts/:receiptId/attachments/confirm - Confirm uploaded attachment
  router.post(
    '/:purchaseId/receipts/:receiptId/attachments/confirm',
    authenticateUser(authClient),
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateBody(purchaseReceiptAttachmentConfirmSchema),
    authorizePurchasePermission(serviceClient, 'receive'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId } = req.params;
      const actorUserId = req.auth.userId;
      const shopId = req.purchaseAccess.shopId;
      const { storage_path: storagePath, file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes } = req.body;
      const data = await confirmPurchaseReceiptAttachment(
        serviceClient,
        storage,
        { shopId, purchaseId, receiptId, storagePath, fileName, mimeType, sizeBytes },
        actorUserId,
      );
      return res.status(201).json({ success: true, data });
    }),
  );

  // GET /:purchaseId/receipts/:receiptId/attachments - List attachments for a receipt
  router.get(
    '/:purchaseId/receipts/:receiptId/attachments',
    authenticateUser(authClient),
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateUuidParam('shop_id', 'query'),
    authorizePurchasePermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId } = req.params;
      const shopId = req.purchaseAccess.shopId;
      const data = await listPurchaseReceiptAttachments(serviceClient, {
        shopId,
        purchaseId,
        receiptId,
      });
      return res.status(200).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receipts/:receiptId/attachments/:attachmentId/download-url - Get signed download URL
  router.post(
    '/:purchaseId/receipts/:receiptId/attachments/:attachmentId/download-url',
    authenticateUser(authClient),
    attachmentUrlLimiter,
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateUuidParam('attachmentId', 'params'),
    validateUuidParam('shop_id', 'query'),
    authorizePurchasePermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId, attachmentId } = req.params;
      const shopId = req.purchaseAccess.shopId;
      const signedUrl = await createPurchaseReceiptAttachmentDownloadUrl(
        serviceClient,
        storage,
        { shopId, purchaseId, receiptId, attachmentId },
      );
      return res.status(200).json({ success: true, data: { download_url: signedUrl } });
    }),
  );

  return router;
}
