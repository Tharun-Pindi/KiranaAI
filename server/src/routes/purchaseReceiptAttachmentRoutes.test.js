import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { ApiError } from '../errors/ApiError.js';

// ---------------------------------------------------------------------------
// Test UUIDs
// ---------------------------------------------------------------------------
const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const otherShopId = 'a1111111-1111-4111-8111-111111111111';
const purchaseId = 'b2b2b2b2-2b2b-42b2-82b2-2b2b2b2b2b2b';
const receiptId = '33333333-3333-4333-8333-333333333333';
const attachmentId = '44444444-4444-4444-8444-444444444444';
const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const staffId = '2c2444fc-c664-49dc-8d81-112a6e455c7c';
const otherUserId = '9c9444fc-c664-49dc-8d81-112a6e455c7d';

const validStoragePath = `${shopId}/${purchaseId}/${receiptId}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-receipt.pdf`;

function createQueryMock(resolveData) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    maybeSingle: vi.fn(async () => resolveData),
    insert: vi.fn(() => query),
    single: vi.fn(async () => resolveData),
  };
  query.then = (onFulfilled, onRejected) =>
    Promise.resolve(resolveData).then(onFulfilled, onRejected);
  return query;
}

function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member = null,
  getUser = null,
  tableData = {},
  storageOverrides = {},
} = {}) {
  const authClient = {
    auth: {
      getUser: vi.fn(
        getUser ??
          (async (token) => ({
            data: { user: { id: authenticatedUserId } },
            error: token === 'verified-token' ? null : new Error('Invalid token'),
          })),
      ),
    },
  };

  const storage = {
    generateUploadUrl: vi.fn(async (path) => ({
      signedUrl: `https://storage.mock/upload/${path}`,
      token: 'mock-upload-token',
    })),
    getObjectMetadata: vi.fn(async () => ({
      sizeBytes: 2048,
      mimeType: 'application/pdf',
    })),
    generateDownloadUrl: vi.fn(async (path) => `https://storage.mock/download/${path}`),
    ...storageOverrides,
  };

  const serviceClient = {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return createQueryMock({
          data: shopExists ? { owner_id: shopOwnerId } : null,
          error: null,
        });
      }
      if (table === 'shop_members') {
        return createQueryMock({ data: member ?? null, error: null });
      }
      if (table in tableData) {
        const val = tableData[table];
        return createQueryMock(
          val && typeof val === 'object' && ('data' in val || 'error' in val)
            ? val
            : { data: val, error: null },
        );
      }
      if (table === 'purchases') {
        return createQueryMock({
          data: { id: purchaseId, shop_id: shopId },
          error: null,
        });
      }
      if (table === 'purchase_receipts') {
        return createQueryMock({
          data: { id: receiptId, purchase_id: purchaseId, shop_id: shopId },
          error: null,
        });
      }
      if (table === 'purchase_receipt_attachments') {
        return createQueryMock({ data: [], error: null });
      }
      return createQueryMock({ data: [], error: null });
    }),
  };

  return {
    app: createApp({
      authClient,
      serviceClient,
      clientUrl: 'http://localhost:5173',
      storage,
    }),
    authClient,
    serviceClient,
    storage,
  };
}

describe('Purchase Receipt Attachment Routes (Phase 7A.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // -------------------------------------------------------------------------
  // 1. POST /purchases/:purchaseId/receipts/:receiptId/attachments/upload-url
  // -------------------------------------------------------------------------
  describe('POST /purchases/:purchaseId/receipts/:receiptId/attachments/upload-url', () => {
    const validPayload = {
      shop_id: shopId,
      file_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      size_bytes: 2048,
    };

    it('generates signed upload URL successfully for owner', async () => {
      const { app, storage } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('signedUrl');
      expect(res.body.data).toHaveProperty('token');
      expect(res.body.data).toHaveProperty('storagePath');
      expect(storage.generateUploadUrl).toHaveBeenCalledOnce();
    });

    it('allows staff with inventory.receive permission', async () => {
      const { app } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { inventory: { receive: true } } },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('denies staff without inventory.receive permission', async () => {
      const { app, storage } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { inventory: { receive: false }, purchases: { view: true } } },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
      expect(storage.generateUploadUrl).not.toHaveBeenCalled();
    });

    it('denies unauthenticated request', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .send(validPayload);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('denies request with invalid bearer token', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer invalid-token')
        .send(validPayload);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('denies non-member user', async () => {
      const { app } = createTestApp({
        authenticatedUserId: otherUserId,
        member: null,
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('rejects invalid UUID in route params', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/invalid-uuid/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });

    it('rejects invalid request body (unsupported MIME type)', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send({ ...validPayload, mime_type: 'text/plain' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });

    it('rejects request body with oversized file', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send({ ...validPayload, size_bytes: 20_000_000 });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });

    it('rejects cross-shop access when purchase does not belong to shop', async () => {
      const { app } = createTestApp({
        tableData: {
          purchases: { data: null, error: null },
        },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('purchase_not_found');
    });

    it('handles storage failure when generating upload URL', async () => {
      const { app } = createTestApp({
        storageOverrides: {
          generateUploadUrl: vi.fn().mockRejectedValue(new ApiError(500, 'SUPABASE_UPLOAD_URL_ERROR', 'Storage failure')),
        },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
        .set('Authorization', 'Bearer verified-token')
        .send(validPayload);

      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('SUPABASE_UPLOAD_URL_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // 2. POST /purchases/:purchaseId/receipts/:receiptId/attachments/confirm
  // -------------------------------------------------------------------------
  describe('POST /purchases/:purchaseId/receipts/:receiptId/attachments/confirm', () => {
    const validConfirmPayload = {
      shop_id: shopId,
      storage_path: validStoragePath,
      file_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      size_bytes: 2048,
    };

    const insertedRow = {
      id: attachmentId,
      shop_id: shopId,
      purchase_id: purchaseId,
      receipt_id: receiptId,
      storage_path: validStoragePath,
      file_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      size_bytes: 2048,
      uploaded_by: ownerId,
      created_at: '2026-11-19T10:00:00Z',
    };

    it('confirms attachment successfully for owner and derives actor ID from auth context', async () => {
      let insertedRecord = null;
      const { app, serviceClient } = createTestApp({
        authenticatedUserId: ownerId,
        tableData: {
          purchase_receipt_attachments: {
            data: insertedRow,
            error: null,
          },
        },
      });

      // Spy on insert to verify uploaded_by matches authenticated user
      const originalFrom = serviceClient.from;
      serviceClient.from = vi.fn((table) => {
        if (table === 'purchase_receipt_attachments') {
          const q = createQueryMock({ data: null, error: null });
          q.insert = vi.fn((payload) => {
            insertedRecord = payload;
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: { ...insertedRow, ...payload }, error: null })),
              })),
            };
          });
          return q;
        }
        return originalFrom(table);
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(insertedRecord).not.toBeNull();
      expect(insertedRecord.uploaded_by).toBe(ownerId);
    });

    it('allows staff with inventory.receive and records staff actor ID', async () => {
      let insertedRecord = null;
      const { app, serviceClient } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { inventory: { receive: true } } },
      });

      const originalFrom = serviceClient.from;
      serviceClient.from = vi.fn((table) => {
        if (table === 'purchase_receipt_attachments') {
          const q = createQueryMock({ data: null, error: null });
          q.insert = vi.fn((payload) => {
            insertedRecord = payload;
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: { ...insertedRow, ...payload }, error: null })),
              })),
            };
          });
          return q;
        }
        return originalFrom(table);
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(insertedRecord.uploaded_by).toBe(staffId);
    });

    it('denies staff without inventory.receive permission', async () => {
      const { app } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { inventory: { receive: false } } },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('rejects confirmation when storage object is missing', async () => {
      const { app } = createTestApp({
        storageOverrides: {
          getObjectMetadata: vi.fn().mockResolvedValue(null),
        },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('object_not_found');
    });

    it('rejects confirmation on size or MIME mismatch with storage', async () => {
      const { app } = createTestApp({
        storageOverrides: {
          getObjectMetadata: vi.fn().mockResolvedValue({
            sizeBytes: 9999,
            mimeType: 'application/pdf',
          }),
        },
      });
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('size_mismatch');
    });

    it('rejects storagePath segment mismatch with route params', async () => {
      const mismatchedPath = `${shopId}/${purchaseId}/00000000-0000-0000-0000-000000000000/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-file.pdf`;
      const { app } = createTestApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send({ ...validConfirmPayload, storage_path: mismatchedPath });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_storage_path');
    });

    it('handles database insertion error safely', async () => {
      const { app, serviceClient } = createTestApp();
      const originalFrom = serviceClient.from;
      serviceClient.from = vi.fn((table) => {
        if (table === 'purchase_receipt_attachments') {
          const q = createQueryMock({ data: null, error: null });
          q.insert = vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: null, error: new Error('DB connection failed') })),
            })),
          }));
          return q;
        }
        return originalFrom(table);
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`)
        .set('Authorization', 'Bearer verified-token')
        .send(validConfirmPayload);

      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('database_error');
    });
  });

  // -------------------------------------------------------------------------
  // 3. GET /purchases/:purchaseId/receipts/:receiptId/attachments
  // -------------------------------------------------------------------------
  describe('GET /purchases/:purchaseId/receipts/:receiptId/attachments', () => {
    const fakeAttachments = [
      {
        id: attachmentId,
        shop_id: shopId,
        purchase_id: purchaseId,
        receipt_id: receiptId,
        file_name: 'invoice.pdf',
        mime_type: 'application/pdf',
        size_bytes: 1024,
        uploaded_by: ownerId,
        created_at: '2026-11-19T08:00:00Z',
      },
    ];

    it('lists attachments successfully for owner without exposing storage paths', async () => {
      const { app } = createTestApp({
        tableData: {
          purchase_receipt_attachments: fakeAttachments,
        },
      });

      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({
        id: attachmentId,
        file_name: 'invoice.pdf',
        mime_type: 'application/pdf',
        size_bytes: 1024,
      });
      // CRITICAL: Ensure internal storage path is NOT exposed in list response
      expect(res.body.data[0]).not.toHaveProperty('storage_path');
    });

    it('allows staff with purchases.view permission to list attachments', async () => {
      const { app } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { purchases: { view: true } } },
        tableData: {
          purchase_receipt_attachments: fakeAttachments,
        },
      });

      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
    });

    it('denies staff without purchases.view permission', async () => {
      const { app } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { purchases: { view: false } } },
      });

      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('returns 400 when shop_id query param is missing or malformed', async () => {
      const { app } = createTestApp();
      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });

    it('rejects cross-shop access if receipt does not belong to purchase/shop', async () => {
      const { app } = createTestApp({
        tableData: {
          purchase_receipts: { data: null, error: null },
        },
      });

      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('receipt_not_found');
    });
  });

  // -------------------------------------------------------------------------
  // 4. POST /purchases/:purchaseId/receipts/:receiptId/attachments/:attachmentId/download-url
  // -------------------------------------------------------------------------
  describe('POST /purchases/:purchaseId/receipts/:receiptId/attachments/:attachmentId/download-url', () => {
    const existingAttachment = {
      id: attachmentId,
      storage_path: validStoragePath,
    };

    it('generates signed download URL successfully for owner', async () => {
      const { app, storage } = createTestApp({
        tableData: {
          purchase_receipt_attachments: {
            data: existingAttachment,
            error: null,
          },
        },
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.download_url).toBe(`https://storage.mock/download/${validStoragePath}`);
      expect(storage.generateDownloadUrl).toHaveBeenCalledWith(validStoragePath);
    });

    it('allows staff with purchases.view permission', async () => {
      const { app, storage } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { purchases: { view: true } } },
        tableData: {
          purchase_receipt_attachments: {
            data: existingAttachment,
            error: null,
          },
        },
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('download_url');
      expect(storage.generateDownloadUrl).toHaveBeenCalledOnce();
    });

    it('denies staff without purchases.view permission', async () => {
      const { app, storage } = createTestApp({
        authenticatedUserId: staffId,
        member: { role: 'staff', permissions: { purchases: { view: false } } },
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
      expect(storage.generateDownloadUrl).not.toHaveBeenCalled();
    });

    it('returns 404 if attachment is not found or does not belong to receipt/purchase/shop', async () => {
      const { app } = createTestApp({
        tableData: {
          purchase_receipt_attachments: {
            data: null,
            error: null,
          },
        },
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('attachment_not_found');
    });

    it('handles storage failure on download URL generation', async () => {
      const { app } = createTestApp({
        tableData: {
          purchase_receipt_attachments: {
            data: existingAttachment,
            error: null,
          },
        },
        storageOverrides: {
          generateDownloadUrl: vi.fn().mockRejectedValue(new ApiError(500, 'SUPABASE_DOWNLOAD_URL_ERROR', 'Download generation failed')),
        },
      });

      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('SUPABASE_DOWNLOAD_URL_ERROR');
    });
  });
});
