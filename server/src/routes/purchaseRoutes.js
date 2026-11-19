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

export function createPurchaseRouter({ authClient, serviceClient, getUserClient, storage: customStorage }) {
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
      const shopId = req.query.shop_id;
      const client = getReadClient(req);
      const data = await getPurchases(client, shopId);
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
      const shopId = req.query.shop_id;
      const client = getReadClient(req);
      const data = await getPurchase(client, shopId, purchaseId);
      return res.json({ success: true, data });
    }),
  );

  // POST / - Create purchase order
  router.post(
    '/',
    authenticateUser(authClient),
    validateBody(purchaseCreateSchema),
    authorizePurchasePermission(serviceClient, 'create'),
    asyncHandler(async (req, res) => {
      const actorUserId = req.auth.userId;
      const data = await createPurchaseOrder(
        serviceClient,
        req.body,
        actorUserId,
      );
      return res.status(201).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receive - Receive stock against a purchase order
  router.post(
    '/:purchaseId/receive',
    authenticateUser(authClient),
    validateUuidParam('purchaseId', 'params'),
    validateBody(purchaseReceiveSchema),
    authorizePurchasePermission(serviceClient, 'receive'),
    asyncHandler(async (req, res) => {
      const { purchaseId } = req.params;
      const actorUserId = req.auth.userId;
      const data = await receivePurchaseOrder(
        serviceClient,
        purchaseId,
        req.body,
        actorUserId,
      );
      return res.status(200).json({ success: true, data });
    }),
  );

  // POST /:purchaseId/receipts/:receiptId/attachments/upload-url - Generate signed upload URL
  router.post(
    '/:purchaseId/receipts/:receiptId/attachments/upload-url',
    authenticateUser(authClient),
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateBody(purchaseReceiptAttachmentUploadSchema),
    authorizePurchasePermission(serviceClient, 'receive'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId } = req.params;
      const { shop_id: shopId, file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes } = req.body;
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
      const { shop_id: shopId, storage_path: storagePath, file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes } = req.body;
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
      const shopId = req.query.shop_id;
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
    validateUuidParam('purchaseId', 'params'),
    validateUuidParam('receiptId', 'params'),
    validateUuidParam('attachmentId', 'params'),
    validateUuidParam('shop_id', 'query'),
    authorizePurchasePermission(serviceClient, 'view'),
    asyncHandler(async (req, res) => {
      const { purchaseId, receiptId, attachmentId } = req.params;
      const shopId = req.query.shop_id;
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
