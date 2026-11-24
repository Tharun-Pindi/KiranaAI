import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { getSafeIpKey, getSafeUserIpKey } from './rateLimit.js';

describe('SEC-05: Rate Limiting & Abuse Prevention Suite', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherOwnerId = '22222222-2222-4222-8222-222222222222';
  const staffUserId = '33333333-3333-4333-8333-333333333333';
  const shopId = '44444444-4444-4444-8444-444444444444';
  const otherShopId = '55555555-5555-4555-8555-555555555555';
  const purchaseId = '66666666-6666-4666-8666-666666666666';
  const receiptId = '77777777-7777-4777-8777-777777777777';
  const attachmentId = '88888888-8888-4888-8888-888888888888';
  const productId = '99999999-9999-4999-8999-999999999999';
  const supplierId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const purchaseItemId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const cronSecret = 'test-cron-secret-12345';

  function createQueryChain(data) {
    let currentData = Array.isArray(data) ? [...data] : data;
    const chain = {
      select: vi.fn(() => chain),
      insert: vi.fn(() => chain),
      update: vi.fn(() => chain),
      delete: vi.fn(() => chain),
      eq: vi.fn((col, val) => {
        if (Array.isArray(currentData)) {
          currentData = currentData.filter((item) => item[col] === val);
        } else if (currentData && currentData[col] !== val) {
          currentData = null;
        }
        return chain;
      }),
      in: vi.fn((col, vals) => {
        if (Array.isArray(currentData)) {
          currentData = currentData.filter((item) => vals.includes(item[col]));
        }
        return chain;
      }),
      order: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      single: vi.fn(async () => {
        const item = Array.isArray(currentData) ? currentData[0] : currentData;
        if (!item) return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
        return { data: item, error: null };
      }),
      maybeSingle: vi.fn(async () => {
        const item = Array.isArray(currentData) ? currentData[0] : currentData;
        return { data: item || null, error: null };
      }),
      then: (resolve) => resolve({ data: Array.isArray(currentData) ? currentData : currentData ? [currentData] : [], error: null }),
    };
    return chain;
  }

  function createTestApp(rateLimitConfig = {}) {
    const dbState = {
      shops: [
        { id: shopId, name: 'Kirana Store A', owner_id: ownerId },
        { id: otherShopId, name: 'Kirana Store B', owner_id: otherOwnerId },
      ],
      shopMembers: [
        {
          id: 'mem-owner-1',
          shop_id: shopId,
          user_id: ownerId,
          role: 'owner',
          permissions: {},
        },
        {
          id: 'mem-staff-1',
          shop_id: shopId,
          user_id: staffUserId,
          role: 'staff',
          permissions: {
            products: { manage: false },
            inventory: { view: true, receive: true },
            sales: { view: true, create: true },
            purchases: { view: true, create: true },
          },
        },
      ],
      products: [
        {
          id: productId,
          shop_id: shopId,
          name: 'Rice 5kg',
          sku: 'RICE-01',
          purchase_cost: 200,
          purchase_cost_configured: true,
          selling_price: 250,
          is_archived: false,
        },
      ],
      purchases: [
        {
          id: purchaseId,
          shop_id: shopId,
          status: 'ordered',
          purchase_order_number: 'PO-001',
        },
      ],
      receipts: [
        {
          id: receiptId,
          shop_id: shopId,
          purchase_id: purchaseId,
        },
      ],
      attachments: [
        {
          id: attachmentId,
          shop_id: shopId,
          purchase_id: purchaseId,
          receipt_id: receiptId,
          storage_path: `${shopId}/${purchaseId}/${receiptId}/${attachmentId}.pdf`,
          file_name: 'receipt.pdf',
        },
      ],
      suppliers: [
        {
          id: supplierId,
          shop_id: shopId,
          name: 'Main Supplier',
        },
      ],
      purchaseItems: [
        {
          id: purchaseItemId,
          shop_id: shopId,
          purchase_id: purchaseId,
          product_id: productId,
          ordered_quantity: 10,
          received_quantity: 0,
        },
      ],
    };

    const authClient = {
      auth: {
        getUser: vi.fn(async (token) => {
          if (token === 'owner-token') {
            return { data: { user: { id: ownerId } }, error: null };
          }
          if (token === 'other-owner-token') {
            return { data: { user: { id: otherOwnerId } }, error: null };
          }
          if (token === 'staff-token') {
            return { data: { user: { id: staffUserId } }, error: null };
          }
          return { data: null, error: new Error('Invalid token') };
        }),
        admin: {
          listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })),
          inviteUserByEmail: vi.fn(async (email) => ({
            data: { user: { id: 'invited-staff-uid', email } },
            error: null,
          })),
        },
      },
    };

    const serviceClient = {
      from: vi.fn((table) => {
        if (table === 'shops') return createQueryChain(dbState.shops);
        if (table === 'shop_members') return createQueryChain(dbState.shopMembers);
        if (table === 'products') return createQueryChain(dbState.products);
        if (table === 'purchases') return createQueryChain(dbState.purchases);
        if (table === 'purchase_receipts') return createQueryChain(dbState.receipts);
        if (table === 'purchase_receipt_attachments') return createQueryChain(dbState.attachments);
        if (table === 'suppliers') return createQueryChain(dbState.suppliers);
        if (table === 'purchase_items') return createQueryChain(dbState.purchaseItems);
        return createQueryChain([]);
      }),
      rpc: vi.fn(async (fnName) => {
        if (fnName === 'create_sale') {
          return { data: { id: 'sale-123', idempotent_replay: false }, error: null };
        }
        if (fnName === 'apply_stock_movement') {
          return { data: { id: 'sm-123' }, error: null };
        }
        if (fnName === 'create_purchase_order') {
          return { data: { id: 'po-123', purchase_order_number: 'PO-TEST', total_amount: 500 }, error: null };
        }
        if (fnName === 'receive_purchase_order') {
          return { data: { id: purchaseId, status: 'received' }, error: null };
        }
        if (fnName === 'add_shop_staff') {
          return { data: null, error: null };
        }
        return { data: null, error: null };
      }),
      auth: authClient.auth,
    };

    const userClient = {
      rpc: vi.fn(async (fnName) => {
        if (fnName === 'create_shop') {
          return { data: 'new-shop-id-123', error: null };
        }
        if (fnName === 'add_shop_staff') {
          return { data: null, error: null };
        }
        return { data: null, error: null };
      }),
      from: serviceClient.from,
    };

    const getUserClient = vi.fn(() => userClient);

    const mockStorage = {
      generateUploadUrl: vi.fn(async () => ({ signedUrl: 'https://mock.storage/upload', token: 'tok' })),
      generateDownloadUrl: vi.fn(async () => 'https://mock.storage/download'),
      verifyObjectExists: vi.fn(async () => true),
      getObjectMetadata: vi.fn(async () => ({ sizeBytes: 1024, mimeType: 'application/pdf' })),
    };

    const app = createApp({
      authClient,
      serviceClient,
      getUserClient,
      storage: mockStorage,
      clientUrl: 'http://localhost:5173',
      cronSecret,
      rateLimitConfig,
    });

    return { app, serviceClient, userClient, storage: mockStorage };
  }

  // ---------------------------------------------------------------------------
  // 1. Requests below the limit succeed
  // ---------------------------------------------------------------------------
  it('1. Requests below the limit succeed with 200/201 and valid rate-limit headers', async () => {
    const { app } = createTestApp({
      global: { limit: 5, windowMs: 10000 },
    });

    const res1 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res1.status).toBe(200);
    expect(res1.headers['x-ratelimit-remaining']).toBeDefined();

    const res2 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res2.status).toBe(200);
    expect(Number(res2.headers['x-ratelimit-remaining'])).toBeLessThan(Number(res1.headers['x-ratelimit-remaining']));
  });

  // ---------------------------------------------------------------------------
  // 2. Requests exceeding the limit return HTTP 429 with correct envelope & headers
  // ---------------------------------------------------------------------------
  it('2. Requests exceeding the limit return HTTP 429 with correct envelope and Retry-After header', async () => {
    const { app } = createTestApp({
      global: { limit: 2, windowMs: 10000 },
    });

    await request(app).get(`/api/v1/products?shop_id=${shopId}`).set('Authorization', 'Bearer owner-token');
    await request(app).get(`/api/v1/products?shop_id=${shopId}`).set('Authorization', 'Bearer owner-token');

    // 3rd request exceeds limit of 2
    const res = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('Origin', 'http://localhost:5173');

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'too_many_requests',
        message: 'Too many requests, please try again later.',
      },
    });
    expect(res.headers['retry-after']).toBeDefined();
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.headers['x-ratelimit-remaining']).toBe('0');
    expect(res.headers['ratelimit-policy']).toBeDefined();
    expect(res.headers['ratelimit']).toBeDefined();
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('2b. Counts failed requests (4xx) toward the rate-limit quota', async () => {
    const { app } = createTestApp({
      global: { limit: 2, windowMs: 10000 },
    });

    // 1st request fails with 404
    const res1 = await request(app).get('/api/v1/nonexistent-endpoint');
    expect(res1.status).toBe(404);

    // 2nd request fails with 400
    const res2 = await request(app)
      .get('/api/v1/products?shop_id=invalid-uuid-format')
      .set('Authorization', 'Bearer owner-token');
    expect(res2.status).toBe(400);

    // 3rd request is blocked with 429 even though previous requests failed
    const res3 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res3.status).toBe(429);
    expect(res3.body.error.code).toBe('too_many_requests');
  });

  // ---------------------------------------------------------------------------
  // 3. Counters reset after the configured window
  // ---------------------------------------------------------------------------
  it('3. Counters reset after the configured windowMs elapses', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 400 },
    });

    const res1 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res1.status).toBe(200);

    const res2 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res2.status).toBe(429);

    // Wait past windowMs (400ms)
    await new Promise((resolve) => setTimeout(resolve, 500));

    const res3 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res3.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // 4. Different client IPs have independent global limits
  // ---------------------------------------------------------------------------
  it('4. Different client IPs have independent global rate-limit quotas', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 10000 },
    });

    // Client IP A makes request and hits limit
    const resA1 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.1');
    expect(resA1.status).toBe(200);

    const resA2 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.1');
    expect(resA2.status).toBe(429);

    // Client IP B makes request; should not be affected by IP A
    const resB = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.2');
    expect(resB.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // 5. Different authenticated users have independent authenticated limits
  // ---------------------------------------------------------------------------
  it('5. Different authenticated users have independent authenticated limits', async () => {
    const { app } = createTestApp({
      shopCreation: { limit: 1, windowMs: 10000 },
    });

    // Owner 1 creates a shop and reaches limit
    const resUser1_1 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', 'Bearer owner-token')
      .send({ name: 'Shop One' });
    expect(resUser1_1.status).toBe(201);

    const resUser1_2 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', 'Bearer owner-token')
      .send({ name: 'Shop One Second Attempt' });
    expect(resUser1_2.status).toBe(429);

    // Owner 2 creates a shop; should not be throttled by Owner 1's limit
    const resUser2 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', 'Bearer other-owner-token')
      .send({ name: 'Shop Two' });
    expect(resUser2.status).toBe(201);
  });

  // ---------------------------------------------------------------------------
  // 6. Spoofed forwarding headers cannot bypass IP-based limits
  // ---------------------------------------------------------------------------
  it('6. Spoofed forwarding headers cannot bypass IP-based limits', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 10000 },
    });

    // Client connects with real client IP 198.51.100.50 via CF-Connecting-IP
    // Client initially sends spoofed X-Forwarded-For and X-Real-IP
    const res1 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.50')
      .set('X-Forwarded-For', '1.1.1.1')
      .set('X-Real-IP', '1.1.1.1');
    expect(res1.status).toBe(200);

    // Client tries to bypass limit by spoofing different X-Forwarded-For and X-Real-IP
    // But CF-Connecting-IP is the trusted header and pins rate limiting to 198.51.100.50
    const res2 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.50')
      .set('X-Forwarded-For', '2.2.2.2')
      .set('X-Real-IP', '2.2.2.2');

    expect(res2.status).toBe(429);
    expect(res2.body.error.code).toBe('too_many_requests');

    // Multiple spoofed hops also cannot bypass
    const res3 = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.50')
      .set('X-Forwarded-For', '10.0.0.1, 10.0.0.2')
      .set('X-Real-IP', '10.0.0.1');
    expect(res3.status).toBe(429);

    // Another distinct client IP (198.51.100.99) that sends the same spoofed IP '1.1.1.1' succeeds
    const resOtherClient = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token')
      .set('CF-Connecting-IP', '198.51.100.99')
      .set('X-Forwarded-For', '1.1.1.1');
    expect(resOtherClient.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // 7. OPTIONS preflight requests do not consume quota
  // ---------------------------------------------------------------------------
  it('7. OPTIONS preflight requests do not consume rate-limit quota', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 10000 },
    });

    // Send 3 OPTIONS preflight requests
    const opt1 = await request(app).options('/api/v1/sales');
    expect(opt1.status).toBe(204);

    const opt2 = await request(app).options('/api/v1/sales');
    expect(opt2.status).toBe(204);

    const opt3 = await request(app).options('/api/v1/sales');
    expect(opt3.status).toBe(204);

    // Standard GET still has its full limit of 1
    const res = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
  });

  // ---------------------------------------------------------------------------
  // 8. Both health endpoints remain exempt
  // ---------------------------------------------------------------------------
  it('8. Both /api/v1/health and /api/v1/health/db remain completely exempt from rate limiting', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 10000 },
    });

    // Send multiple requests to /api/v1/health
    for (let i = 0; i < 4; i++) {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, message: 'KiranaAI API is running' });
    }

    // Send multiple requests to /api/v1/health/db
    for (let i = 0; i < 4; i++) {
      const res = await request(app)
        .get('/api/v1/health/db')
        .set('x-cron-secret', cronSecret);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, database: 'reachable' });
    }
  });

  // ---------------------------------------------------------------------------
  // 9. Staff invitation and shop creation receive their intended additional limits
  // ---------------------------------------------------------------------------
  it('9. Staff invitation and shop creation receive additional tight limits', async () => {
    const { app } = createTestApp({
      staffInvite: { limit: 2, windowMs: 10000 },
      shopCreation: { limit: 2, windowMs: 10000 },
    });

    // Staff invitations
    const invitePayload = { email: 'staff@example.com', permissions: {} };
    const inv1 = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', 'Bearer owner-token')
      .send(invitePayload);
    expect(inv1.status).toBe(201);

    const inv2 = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', 'Bearer owner-token')
      .send(invitePayload);
    expect(inv2.status).toBe(201);

    const inv3 = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', 'Bearer owner-token')
      .send(invitePayload);
    expect(inv3.status).toBe(429);
    expect(inv3.body.error.code).toBe('too_many_requests');

    // Shop creation via /api/v1/shops and legacy /api/shops
    const shop1 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', 'Bearer owner-token')
      .send({ name: 'Shop 1' });
    expect(shop1.status).toBe(201);

    const shop2 = await request(app)
      .post('/api/shops')
      .set('Authorization', 'Bearer owner-token')
      .send({ name: 'Shop 2' });
    expect(shop2.status).toBe(201);

    const shop3 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', 'Bearer owner-token')
      .send({ name: 'Shop 3' });
    expect(shop3.status).toBe(429);
    expect(shop3.body.error.code).toBe('too_many_requests');
  });

  // ---------------------------------------------------------------------------
  // 10. Storage URL and transactional write endpoints receive additional limits
  // ---------------------------------------------------------------------------
  it('10. Storage URL and transactional write endpoints receive additional limits', async () => {
    const { app } = createTestApp({
      attachmentUrls: { limit: 2, windowMs: 10000 },
      transactionalWrites: { limit: 2, windowMs: 10000 },
    });

    // Attachment upload-url (request 1 of 2)
    const upPayload = { shop_id: shopId, file_name: 'rec.pdf', mime_type: 'application/pdf', size_bytes: 500 };
    const up1 = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`)
      .set('Authorization', 'Bearer owner-token')
      .send(upPayload);
    expect(up1.status).toBe(200);

    // Attachment download-url (request 2 of 2)
    const down1 = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(down1.status).toBe(200);

    // Request 3 exceeds limit of 2 for attachment URLs
    const down2 = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`)
      .set('Authorization', 'Bearer owner-token');
    expect(down2.status).toBe(429);
    expect(down2.body.error.code).toBe('too_many_requests');

    // Transactional write: POST /sales
    const salePayload1 = {
      shop_id: shopId,
      invoice_number: 'INV-001',
      payment_method: 'cash',
      payment_status: 'paid',
      idempotency_key: 'ik-001',
      items: [
        {
          product_id: productId,
          quantity: 1,
        },
      ],
    };

    const salePayload2 = {
      ...salePayload1,
      invoice_number: 'INV-002',
      idempotency_key: 'ik-002',
    };

    const salePayload3 = {
      ...salePayload1,
      invoice_number: 'INV-003',
      idempotency_key: 'ik-003',
    };

    const sale1 = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer owner-token')
      .send(salePayload1);
    expect(sale1.status).toBe(201);

    const sale2 = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer owner-token')
      .send(salePayload2);
    expect(sale2.status).toBe(201);

    const sale3 = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer owner-token')
      .send(salePayload3);
    expect(sale3.status).toBe(429);
    expect(sale3.body.error.code).toBe('too_many_requests');
  });

  it('10b. Additional transactional writes (purchases, purchase receive, inventory movements) are rate-limited', async () => {
    const { app } = createTestApp({
      transactionalWrites: { limit: 1, windowMs: 10000 },
    });

    // 1. POST /purchases
    const poPayload = {
      shop_id: shopId,
      supplier_id: supplierId,
      purchase_order_number: 'PO-TEST-1',
      items: [{ product_id: productId, ordered_quantity: 5, unit_cost: 100 }],
    };
    const po1 = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer owner-token')
      .send(poPayload);
    expect(po1.status).toBe(201);

    // Limit of 1 reached for transactionalWrites; next transactional write is 429
    const po2 = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer owner-token')
      .send(poPayload);
    expect(po2.status).toBe(429);
    expect(po2.body.error.code).toBe('too_many_requests');

    // 2. POST /purchases/:purchaseId/receive with fresh app instance
    const { app: app2 } = createTestApp({
      transactionalWrites: { limit: 1, windowMs: 10000 },
    });
    const receivePayload = {
      shop_id: shopId,
      idempotency_key: 'ik-rec-1',
      items: [
        {
          purchase_item_id: purchaseItemId,
          quantity_received: 5,
        },
      ],
    };
    const rec1 = await request(app2)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer owner-token')
      .send(receivePayload);
    expect(rec1.status).toBe(200);

    const rec2 = await request(app2)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer owner-token')
      .send(receivePayload);
    expect(rec2.status).toBe(429);
    expect(rec2.body.error.code).toBe('too_many_requests');

    // 3. POST /inventory/movements with fresh app instance
    const { app: app3 } = createTestApp({
      transactionalWrites: { limit: 1, windowMs: 10000 },
    });
    const movementPayload = {
      shop_id: shopId,
      product_id: productId,
      movement_type: 'stock_received',
      quantity_change: 3,
      batch_reference: 'batch-001',
    };
    const mov1 = await request(app3)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer owner-token')
      .set('Idempotency-Key', 'a0000000-0000-4000-8000-000000000001')
      .send(movementPayload);
    expect(mov1.status).toBe(201);

    const mov2 = await request(app3)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer owner-token')
      .set('Idempotency-Key', 'a0000000-0000-4000-8000-000000000002')
      .send(movementPayload);
    expect(mov2.status).toBe(429);
    expect(mov2.body.error.code).toBe('too_many_requests');
  });

  // ---------------------------------------------------------------------------
  // 11. Existing authorization middleware still runs and blocks unauthorized requests
  // ---------------------------------------------------------------------------
  it('11. Existing authorization middleware runs normally; unauthorized requests are rejected with 401 or 403', async () => {
    const { app, serviceClient } = createTestApp({
      global: { limit: 10, windowMs: 10000 },
      staffInvite: { limit: 10, windowMs: 10000 },
    });

    // 1. Unauthenticated request rejected with 401 Unauthorized before business logic
    const resUnauth = await request(app)
      .get(`/api/v1/products?shop_id=${shopId}`);
    expect(resUnauth.status).toBe(401);
    expect(resUnauth.body.error.code).toBe('unauthorized');

    // 2. Staff without permission to add staff (owner only) is rejected with 403 Forbidden
    const resStaffInvite = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', 'Bearer staff-token')
      .send({ email: 'newstaff@example.com', permissions: {} });
    expect(resStaffInvite.status).toBe(403);
    expect(resStaffInvite.body.error.code).toBe('forbidden');

    // 3. Cross-shop access attempt rejected with 403 Forbidden
    const resCrossShop = await request(app)
      .get(`/api/v1/products?shop_id=${otherShopId}`)
      .set('Authorization', 'Bearer staff-token');
    expect(resCrossShop.status).toBe(403);
    expect(resCrossShop.body.error.code).toBe('forbidden');
  });

  // ---------------------------------------------------------------------------
  // IPv6 Key Generation Unit Checks
  // ---------------------------------------------------------------------------
  describe('IPv6 Key Generation Safety', () => {
    it('normalizes IPv6 addresses to /56 subnets and maps IPv4-mapped addresses', () => {
      const mockReqIpv6 = { headers: { 'cf-connecting-ip': '2001:0db8:85a3:0000:0000:8a2e:0370:7334' } };
      const safeIp = getSafeIpKey(mockReqIpv6);
      expect(safeIp).toBe('2001:db8:85a3::/56');
      expect(mockReqIpv6.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });

      const mockReqIpv4Mapped = { headers: { 'cf-connecting-ip': '::ffff:192.168.1.1' } };
      const mappedIp = getSafeIpKey(mockReqIpv4Mapped);
      expect(mappedIp).toBe('192.168.1.1');
      expect(mockReqIpv4Mapped.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });

      const mockUserReq = {
        headers: { 'cf-connecting-ip': '2001:0db8:85a3:0000:0000:8a2e:0370:7334' },
        auth: { userId: 'user-xyz' },
      };
      const userCompositeKey = getSafeUserIpKey(mockUserReq);
      expect(userCompositeKey).toBe('user:user-xyz:2001:db8:85a3::/56');
    });
  });

  // ---------------------------------------------------------------------------
  // SEC-05: CF-Connecting-IP Validation & Header Hardening
  // ---------------------------------------------------------------------------
  describe('SEC-05: CF-Connecting-IP Validation & Header Hardening', () => {
    it('accepts a valid single IPv4 address from CF-Connecting-IP', () => {
      const req = {
        headers: { 'cf-connecting-ip': '203.0.113.195' },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('203.0.113.195');
      expect(req.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });
    });

    it('accepts a valid single IPv6 address from CF-Connecting-IP and normalizes to /56 subnet', () => {
      const req = {
        headers: { 'cf-connecting-ip': '2606:4700:4700::1111' },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('2606:4700:4700::/56');
      expect(req.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });
    });

    it('normalizes IPv4-mapped IPv6 address from CF-Connecting-IP to plain IPv4', () => {
      const req = {
        headers: { 'cf-connecting-ip': '::ffff:203.0.113.50' },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('203.0.113.50');
      expect(req.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });
    });

    it('ignores client-supplied X-Forwarded-For and X-Real-IP when CF-Connecting-IP is valid', () => {
      const req = {
        headers: {
          'cf-connecting-ip': '203.0.113.10',
          'x-forwarded-for': '198.51.100.1, 10.0.0.1',
          'x-real-ip': '198.51.100.1',
        },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('203.0.113.10');
      expect(req.rateLimitDiagnostic).toEqual({ ipSource: 'cf-connecting-ip' });
    });

    it('falls back to socket remoteAddress when CF-Connecting-IP is missing, ignoring X-Forwarded-For and X-Real-IP', () => {
      const req = {
        headers: {
          'x-forwarded-for': '198.51.100.1, 10.0.0.1',
          'x-real-ip': '198.51.100.1',
        },
        socket: { remoteAddress: '10.20.30.40' },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('10.20.30.40');
      expect(req.rateLimitDiagnostic).toEqual({
        ipSource: 'socket-fallback',
        headerPresent: false,
      });
    });

    it('falls back to 127.0.0.1 when CF-Connecting-IP and socket are both missing', () => {
      const req = { headers: {} };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('127.0.0.1');
      expect(req.rateLimitDiagnostic).toEqual({
        ipSource: 'socket-fallback',
        headerPresent: false,
      });
    });

    it('falls back to socket remoteAddress when CF-Connecting-IP is malformed or invalid', () => {
      const invalidIps = [
        'not-an-ip',
        '999.999.999.999',
        '2001:xyz::1',
        '192.168.1.1:8080',
        'http://192.168.1.1',
        'null',
        'undefined',
      ];

      for (const invalid of invalidIps) {
        const req = {
          headers: { 'cf-connecting-ip': invalid },
          socket: { remoteAddress: '10.50.60.70' },
        };
        const ip = getSafeIpKey(req);
        expect(ip).toBe('10.50.60.70');
        expect(req.rateLimitDiagnostic).toEqual({
          ipSource: 'socket-fallback',
          headerPresent: true,
        });
      }
    });

    it('falls back to socket remoteAddress when CF-Connecting-IP contains multiple/comma-separated IPs', () => {
      const req = {
        headers: { 'cf-connecting-ip': '203.0.113.1, 203.0.113.2' },
        socket: { remoteAddress: '10.50.60.70' },
      };
      const ip = getSafeIpKey(req);
      expect(ip).toBe('10.50.60.70');
      expect(req.rateLimitDiagnostic).toEqual({
        ipSource: 'socket-fallback',
        headerPresent: true,
      });
    });

    it('falls back to socket remoteAddress when CF-Connecting-IP is empty or whitespace', () => {
      const reqEmpty = {
        headers: { 'cf-connecting-ip': '' },
        socket: { remoteAddress: '10.50.60.70' },
      };
      expect(getSafeIpKey(reqEmpty)).toBe('10.50.60.70');
      expect(reqEmpty.rateLimitDiagnostic).toEqual({
        ipSource: 'socket-fallback',
        headerPresent: true,
      });

      const reqWhitespace = {
        headers: { 'cf-connecting-ip': '   ' },
        socket: { remoteAddress: '10.50.60.70' },
      };
      expect(getSafeIpKey(reqWhitespace)).toBe('10.50.60.70');
      expect(reqWhitespace.rateLimitDiagnostic).toEqual({
        ipSource: 'socket-fallback',
        headerPresent: true,
      });
    });

    it('generates composite user:userId:safeIp keys for authenticated requests and ip:safeIp for unauthenticated', () => {
      const authReq = {
        headers: { 'cf-connecting-ip': '203.0.113.10' },
        auth: { userId: 'usr-456' },
      };
      expect(getSafeUserIpKey(authReq)).toBe('user:usr-456:203.0.113.10');

      const unauthReq = {
        headers: { 'cf-connecting-ip': '203.0.113.10' },
      };
      expect(getSafeUserIpKey(unauthReq)).toBe('ip:203.0.113.10');
    });

    it('maintains key isolation across users and IPs in composite key generation', () => {
      const u1_ip1 = getSafeUserIpKey({
        headers: { 'cf-connecting-ip': '203.0.113.1' },
        auth: { userId: 'user-1' },
      });
      const u1_ip2 = getSafeUserIpKey({
        headers: { 'cf-connecting-ip': '203.0.113.2' },
        auth: { userId: 'user-1' },
      });
      const u2_ip1 = getSafeUserIpKey({
        headers: { 'cf-connecting-ip': '203.0.113.1' },
        auth: { userId: 'user-2' },
      });

      expect(u1_ip1).toBe('user:user-1:203.0.113.1');
      expect(u1_ip2).toBe('user:user-1:203.0.113.2');
      expect(u2_ip1).toBe('user:user-2:203.0.113.1');

      // All keys must be mutually distinct
      expect(u1_ip1).not.toBe(u1_ip2);
      expect(u1_ip1).not.toBe(u2_ip1);
      expect(u1_ip2).not.toBe(u2_ip1);
    });

    it('enforces composite authenticated rate-limit quota across different users on same IP', async () => {
      const { app } = createTestApp({
        shopCreation: { limit: 1, windowMs: 10000 },
      });

      // User 1 creates shop from IP 198.51.100.1
      const resU1 = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer owner-token')
        .set('CF-Connecting-IP', '198.51.100.1')
        .send({ name: 'User 1 Shop' });
      expect(resU1.status).toBe(201);

      // User 1 tries again from same IP -> throttled (429)
      const resU1_again = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer owner-token')
        .set('CF-Connecting-IP', '198.51.100.1')
        .send({ name: 'User 1 Shop 2' });
      expect(resU1_again.status).toBe(429);

      // User 2 (other owner) creates shop from the same IP 198.51.100.1 -> succeeds because key is user:userId:safeIp
      const resU2 = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer other-owner-token')
        .set('CF-Connecting-IP', '198.51.100.1')
        .send({ name: 'User 2 Shop' });
      expect(resU2.status).toBe(201);
    });
  });
});
