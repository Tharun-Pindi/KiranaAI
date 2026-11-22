import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const otherShopId = 'a1111111-1111-4111-8111-111111111111';
const supplierId = 'c3c3c3c3-3c3c-43c3-83c3-3c3c3c3c3c3c';
const productId = 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f';
const purchaseId = 'b2b2b2b2-2b2b-42b2-82b2-2b2b2b2b2b2b';
const purchaseItemId = 'e5e5e5e5-5e5e-45e5-85e5-5e5e5e5e5e5e';
const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const staffId = '2c2444fc-c664-49dc-8d81-112a6e455c7c';

function createQueryMock(resolveData) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    order: vi.fn(() => query),
    maybeSingle: vi.fn(async () => resolveData),
  };
  // Allow await query directly (for array results)
  query.then = (onFulfilled) => Promise.resolve(resolveData).then(onFulfilled);
  return query;
}

function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member,
  getUser,
  tableData = {},
  rpcHandler,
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

  const defaultRpc = vi.fn(async (fnName, args) => ({
    data: { id: 'mock-rpc-result-id', status: 'ordered' },
    error: null,
  }));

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
        return createQueryMock({ data: tableData[table], error: null });
      }
      return createQueryMock({ data: [], error: null });
    }),
    rpc: rpcHandler || defaultRpc,
  };

  return {
    app: createApp({
      authClient,
      serviceClient,
      clientUrl: 'http://localhost:5173',
    }),
    authClient,
    serviceClient,
  };
}

const validCreatePayload = {
  shop_id: shopId,
  supplier_id: supplierId,
  purchase_order_number: 'PO-2026-001',
  items: [
    {
      product_id: productId,
      ordered_quantity: 10,
      unit_cost: 25.5,
    },
  ],
  notes: 'First test order',
};

const validReceivePayload = {
  shop_id: shopId,
  idempotency_key: 'idemp-key-12345',
  items: [
    {
      purchase_item_id: purchaseItemId,
      quantity_received: 10,
      batch_reference: 'BATCH-001',
      manufactured_on: '2026-01-01',
      expires_on: '2027-01-01',
    },
  ],
  notes: 'Full receipt',
};

describe('Purchase Routes - Authentication & Authorization', () => {
  it('rejects unauthenticated requests without bearer token', async () => {
    const { app } = createTestApp();
    const res = await request(app).get(`/api/v1/purchases?shop_id=${shopId}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('rejects requests with invalid bearer token', async () => {
    const { app } = createTestApp();
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer invalid-token');
    expect(res.status).toBe(401);
  });

  it('allows shop owner full access to list purchases', async () => {
    const { app, serviceClient } = createTestApp({
      authenticatedUserId: ownerId,
      shopOwnerId: ownerId,
      tableData: { purchases: [{ id: purchaseId, purchase_order_number: 'PO-1' }] },
    });
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
  });

  it('allows staff with purchases.view to list purchases', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { view: true } } },
      tableData: { purchases: [{ id: purchaseId }] },
    });
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');
    expect(res.status).toBe(200);
  });

  it('denies staff without purchases.view permission', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { view: false } } },
    });
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('denies non-member access to shop purchases', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: null,
    });
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');
    expect(res.status).toBe(403);
  });

  it('returns 404 if shop does not exist', async () => {
    const { app } = createTestApp({ shopExists: false });
    const res = await request(app)
      .get(`/api/v1/purchases?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');
    expect(res.status).toBe(404);
  });
});

describe('Purchase Order Creation (POST /api/v1/purchases)', () => {
  it('creates purchase order for owner and passes verified actor ID to RPC', async () => {
    const rpcMock = vi.fn(async () => ({
      data: { id: purchaseId, purchase_order_number: 'PO-2026-001', status: 'ordered' },
      error: null,
    }));
    const { app } = createTestApp({
      authenticatedUserId: ownerId,
      shopOwnerId: ownerId,
      rpcHandler: rpcMock,
    });

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith('create_purchase_order', {
      p_shop_id: shopId,
      p_supplier_id: supplierId,
      p_purchase_order_number: 'PO-2026-001',
      p_items: validCreatePayload.items,
      p_notes: 'First test order',
      p_actor_user_id: ownerId,
    });
  });

  it('allows staff with purchases.create permission', async () => {
    const rpcMock = vi.fn(async () => ({
      data: { id: purchaseId, status: 'ordered' },
      error: null,
    }));
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
      tableData: {
        products: [
          {
            id: productId,
            shop_id: shopId,
            purchase_cost: 25.5,
            purchase_cost_configured: true,
          },
        ],
      },
      rpcHandler: rpcMock,
    });

    const staffPayload = {
      shop_id: shopId,
      supplier_id: supplierId,
      purchase_order_number: 'PO-2026-001',
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
        },
      ],
      notes: 'First test order',
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(staffPayload);

    expect(res.status).toBe(201);
    expect(rpcMock).toHaveBeenCalledWith(
      'create_purchase_order',
      expect.objectContaining({
        p_actor_user_id: staffId,
        p_items: [
          {
            product_id: productId,
            ordered_quantity: 10,
            unit_cost: 25.5,
          },
        ],
      }),
    );
  });

  it('denies staff without purchases.create permission without calling RPC', async () => {
    const rpcMock = vi.fn();
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { view: true } } },
      rpcHandler: rpcMock,
    });

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(res.status).toBe(403);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('rejects invalid payloads with 400', async () => {
    const { app } = createTestApp();
    // Empty items
    const resEmptyItems = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send({ ...validCreatePayload, items: [] });
    expect(resEmptyItems.status).toBe(400);

    // Negative unit cost
    const resNegCost = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send({
        ...validCreatePayload,
        items: [{ product_id: productId, ordered_quantity: 1, unit_cost: -5 }],
      });
    expect(resNegCost.status).toBe(400);

    // Negative quantity
    const resNegQty = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send({
        ...validCreatePayload,
        items: [{ product_id: productId, ordered_quantity: 0, unit_cost: 10 }],
      });
    expect(resNegQty.status).toBe(400);
  });

  it('maps RPC missing resource or conflict error correctly', async () => {
    const rpcMock = vi.fn(async () => ({
      data: null,
      error: { message: 'Supplier does not exist or is not active in this shop' },
    }));
    const { app } = createTestApp({ rpcHandler: rpcMock });

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('resource_not_found');
  });

  it('rejects owner creation missing unit_cost with 400 and unit_cost_missing', async () => {
    const { app } = createTestApp({
      authenticatedUserId: ownerId,
      shopOwnerId: ownerId,
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('unit_cost_missing');
  });

  it('rejects owner creation with null unit_cost with 400 and unit_cost_missing', async () => {
    const { app } = createTestApp({
      authenticatedUserId: ownerId,
      shopOwnerId: ownerId,
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
          unit_cost: null,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('unit_cost_missing');
  });

  it('rejects staff creation supplying unit_cost with 403 and unit_cost_forbidden', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
          unit_cost: 25.5,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('unit_cost_forbidden');
  });

  it('rejects staff creation supplying null unit_cost with 403 and unit_cost_forbidden', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
          unit_cost: null,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('unit_cost_forbidden');
  });

  it('rejects staff creation supplying line_total with 403 and line_total_forbidden', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
          line_total: 255.0,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('line_total_forbidden');
  });

  it('rejects staff creation supplying null line_total with 403 and line_total_forbidden', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
          line_total: null,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('line_total_forbidden');
  });

  it('rejects staff creation when product purchase cost is unconfigured with 409', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
      tableData: {
        products: [
          {
            id: productId,
            shop_id: shopId,
            purchase_cost: 0,
            purchase_cost_configured: false,
          },
        ],
      },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('product_cost_not_configured');
  });

  it('rejects staff creation when product is not found with 404', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
      tableData: {
        products: [],
      },
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('resource_not_found');
  });

  it('omits total_amount in staff purchase creation response', async () => {
    const rpcMock = vi.fn(async () => ({
      data: {
        id: 'new-po-id',
        purchase_order_number: 'PO-2026-001',
        status: 'ordered',
        total_amount: 255.0,
      },
      error: null,
    }));

    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { create: true } } },
      tableData: {
        products: [
          {
            id: productId,
            shop_id: shopId,
            purchase_cost: 25.5,
            purchase_cost_configured: true,
          },
        ],
      },
      rpcHandler: rpcMock,
    });

    const payload = {
      ...validCreatePayload,
      items: [
        {
          product_id: productId,
          ordered_quantity: 10,
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', 'Bearer verified-token')
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe('new-po-id');
    expect(res.body.data.total_amount).toBeUndefined();
  });
});

describe('Purchase Stock Receiving (POST /api/v1/purchases/:purchaseId/receive)', () => {
  it('receives stock successfully when called by owner', async () => {
    const rpcMock = vi.fn(async () => ({
      data: {
        id: 'receipt-1',
        purchase_id: purchaseId,
        status: 'received',
        idempotent_replay: false,
      },
      error: null,
    }));
    const { app } = createTestApp({
      authenticatedUserId: ownerId,
      shopOwnerId: ownerId,
      rpcHandler: rpcMock,
    });

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('received');
    expect(rpcMock).toHaveBeenCalledWith('receive_purchase_order', {
      p_shop_id: shopId,
      p_purchase_id: purchaseId,
      p_items: validReceivePayload.items,
      p_idempotency_key: 'idemp-key-12345',
      p_notes: 'Full receipt',
      p_actor_user_id: ownerId,
    });
  });

  it('allows staff with inventory.receive permission', async () => {
    const rpcMock = vi.fn(async () => ({
      data: { id: 'receipt-1', status: 'partially_received', idempotent_replay: false },
      error: null,
    }));
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { inventory: { receive: true } } },
      rpcHandler: rpcMock,
    });

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith(
      'receive_purchase_order',
      expect.objectContaining({ p_actor_user_id: staffId }),
    );
  });

  it('denies staff lacking inventory.receive without invoking RPC', async () => {
    const rpcMock = vi.fn();
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { view: true } } },
      rpcHandler: rpcMock,
    });

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(res.status).toBe(403);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('rejects duplicate purchase item IDs in receive payload', async () => {
    const { app } = createTestApp();
    const duplicatePayload = {
      ...validReceivePayload,
      items: [
        { purchase_item_id: purchaseItemId, quantity_received: 2 },
        { purchase_item_id: purchaseItemId, quantity_received: 3 },
      ],
    };

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(duplicatePayload);

    expect(res.status).toBe(400);
  });

  it('rejects manufacturing date later than expiry date', async () => {
    const { app } = createTestApp();
    const invalidDatesPayload = {
      ...validReceivePayload,
      items: [
        {
          purchase_item_id: purchaseItemId,
          quantity_received: 5,
          manufactured_on: '2027-01-01',
          expires_on: '2026-01-01',
        },
      ],
    };

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(invalidDatesPayload);

    expect(res.status).toBe(400);
  });

  it('handles over-receiving conflict error from RPC', async () => {
    const rpcMock = vi.fn(async () => ({
      data: null,
      error: { message: 'Cannot receive 20 for product, exceeds ordered quantity (10) by 10' },
    }));
    const { app } = createTestApp({ rpcHandler: rpcMock });

    const res = await request(app)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('conflict');
  });

  it('handles idempotency replay vs conflict', async () => {
    // Replay returns 200 with idempotent_replay: true
    const replayRpcMock = vi.fn(async () => ({
      data: {
        id: 'existing-receipt-id',
        purchase_id: purchaseId,
        idempotent_replay: true,
      },
      error: null,
    }));
    const { app: replayApp } = createTestApp({ rpcHandler: replayRpcMock });
    const resReplay = await request(replayApp)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(resReplay.status).toBe(200);
    expect(resReplay.body.data.idempotent_replay).toBe(true);

    // Conflict returns 409
    const conflictRpcMock = vi.fn(async () => ({
      data: null,
      error: { message: 'Idempotency key reuse with different receipt payload' },
    }));
    const { app: conflictApp } = createTestApp({ rpcHandler: conflictRpcMock });
    const resConflict = await request(conflictApp)
      .post(`/api/v1/purchases/${purchaseId}/receive`)
      .set('Authorization', 'Bearer verified-token')
      .send(validReceivePayload);

    expect(resConflict.status).toBe(409);
    expect(resConflict.body.error.code).toBe('conflict');
  });
});

describe('Purchase Details (GET /api/v1/purchases/:purchaseId)', () => {
  it('returns purchase details with items and receipts', async () => {
    const tableData = {
      purchases: {
        id: purchaseId,
        shop_id: shopId,
        purchase_order_number: 'PO-2026-001',
        status: 'ordered',
        supplier: { id: supplierId, name: 'Vendor Inc' },
      },
      purchase_items: [
        {
          id: purchaseItemId,
          product_id: productId,
          ordered_quantity: 10,
          received_quantity: 0,
        },
      ],
      purchase_receipts: [],
    };

    const { app } = createTestApp({ tableData });

    const res = await request(app)
      .get(`/api/v1/purchases/${purchaseId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(purchaseId);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.receipts).toHaveLength(0);
  });

  it('returns 404 for non-existent purchase order', async () => {
    const { app } = createTestApp({
      tableData: {
        purchases: null,
      },
    });

    const res = await request(app)
      .get(`/api/v1/purchases/${purchaseId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('purchase_not_found');
  });

  it('staff view omits total_amount, unit_cost, and line_total', async () => {
    const tableData = {
      purchases: {
        id: purchaseId,
        shop_id: shopId,
        purchase_order_number: 'PO-2026-001',
        status: 'ordered',
        supplier: { id: supplierId, name: 'Vendor Inc' },
      },
      purchase_items: [
        {
          id: purchaseItemId,
          product_id: productId,
          ordered_quantity: 10,
          received_quantity: 0,
        },
      ],
      purchase_receipts: [],
    };

    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: { role: 'staff', permissions: { purchases: { view: true } } },
      tableData,
    });

    const res = await request(app)
      .get(`/api/v1/purchases/${purchaseId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total_amount).toBeUndefined();
    expect(res.body.data.items[0].unit_cost).toBeUndefined();
    expect(res.body.data.items[0].line_total).toBeUndefined();
  });
});
