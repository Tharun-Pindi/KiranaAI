
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const saleId = 'b2222222-2222-4222-8222-222222222222';
const productId = 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f';
const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const staffId = '2c2444fc-c664-49dc-8d81-112a6e455c7c';

function createQueryMock(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(async () => result),
    maybeSingle: vi.fn(async () => result),
  };

  return query;
}

function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member = null,
  getUser,
  userTableData = {},
  serviceTableData = {},
  userReadError = null,
  provideUserClient = true,
  rpcHandler,
} = {}) {
  const authClient = {
    auth: {
      getUser: vi.fn(
        getUser ??
          (async (token) => ({
            data: { user: { id: authenticatedUserId } },
            error:
              token === 'verified-token'
                ? null
                : new Error('Invalid token'),
          })),
      ),
    },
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
        return createQueryMock({
          data: member,
          error: null,
        });
      }

      if (Object.prototype.hasOwnProperty.call(serviceTableData, table)) {
        return createQueryMock({
          data: serviceTableData[table],
          error: null,
        });
      }

      throw new Error(`Unexpected service-role read: ${table}`);
    }),

    rpc:
      rpcHandler ||
      vi.fn(async () => ({
        data: { id: saleId, idempotent_replay: false },
        error: null,
      })),
  };

  const userClient = {
    from: vi.fn((table) => {
      if (userReadError) {
        return createQueryMock({
          data: null,
          error: userReadError,
        });
      }

      const data = Object.prototype.hasOwnProperty.call(
        userTableData,
        table,
      )
        ? userTableData[table]
        : [];

      return createQueryMock({
        data,
        error: null,
      });
    }),
  };

  const getUserClient = provideUserClient
    ? vi.fn(() => userClient)
    : undefined;

  const app = createApp({
    authClient,
    serviceClient,
    getUserClient,
    clientUrl: 'http://localhost:5173',
  });

  return {
    app,
    authClient,
    serviceClient,
    getUserClient,
    userClient,
  };
}

const validCreatePayload = {
  shop_id: shopId,
  invoice_number: 'INV-2026-001',
  items: [
    {
      product_id: productId,
      quantity: 2,
      line_discount: 5,
    },
  ],
  payment_method: 'cash',
  payment_status: 'paid',
  notes: 'Counter sale',
  idempotency_key: 'sale-key-001',
};

describe('Sales Routes - Authentication and Authorization', () => {
  it('rejects requests without a bearer token', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`);

    expect(response.status).toBe(401);
  });

  it('rejects an invalid bearer token', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`)
      .set('Authorization', 'Bearer invalid-token');

    expect(response.status).toBe(401);
  });

  it('rejects an invalid shop UUID', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get('/api/v1/sales?shop_id=invalid')
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(400);
  });

  it('allows the owner to list sales with cost fields using the server client', async () => {
    const sales = [{
      id: saleId,
      shop_id: shopId,
      sale_items: [{ unit_cost: 4.5 }],
    }];

    const { app, serviceClient, getUserClient, userClient } =
      createTestApp({
        serviceTableData: { sales },
      });

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(sales);
    expect(getUserClient).not.toHaveBeenCalled();
    expect(userClient.from).not.toHaveBeenCalledWith('sales');

    expect(
      serviceClient.from.mock.calls.some(
        ([table]) => table === 'sales',
      ),
    ).toBe(true);
  });

  it('omits sale item costs for staff with sales.view permission', async () => {
    const { app, userClient } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { view: true } },
      },
      userTableData: {
        sales: [{
          id: saleId,
          shop_id: shopId,
          sale_items: [{ id: 'item-1', unit_cost: 4.5, line_total: 12 }],
        }],
      },
    });

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.data[0].sale_items[0]).not.toHaveProperty(
      'unit_cost',
    );
    expect(userClient.from).toHaveBeenCalledWith('sales');
  });

  it('denies staff without sales.view permission', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { create: true } },
      },
    });

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(403);
  });

  it('does not fall back to service role when user client is unavailable', async () => {
    const { app, serviceClient } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { view: true } },
      },
      provideUserClient: false,
    });

    const response = await request(app)
      .get(`/api/v1/sales?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(503);

    expect(
      serviceClient.from.mock.calls.some(
        ([table]) => table === 'sales',
      ),
    ).toBe(false);
  });
});

describe('Sales Products - GET /products', () => {
  const products = [
    {
      id: productId,
      name: 'Apple',
      sku: 'A1',
      unit: 'kg',
      selling_price: 10,
    },
  ];

  it('allows the owner to retrieve products', async () => {
    const { app, serviceClient } = createTestApp({
      serviceTableData: { products },
    });

    const response = await request(app)
      .get(`/api/v1/sales/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(products);
    expect(serviceClient.from).toHaveBeenCalledWith('products');
  });

  it('allows staff with sales.create permission to retrieve products', async () => {
    const { app, serviceClient } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { create: true } },
      },
      serviceTableData: { products },
    });

    const response = await request(app)
      .get(`/api/v1/sales/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(products);
    expect(serviceClient.from).toHaveBeenCalledWith('products');
  });

  it('denies staff without sales.create permission', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { view: true } },
      },
      serviceTableData: { products },
    });

    const response = await request(app)
      .get(`/api/v1/sales/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(403);
  });

  it('rejects an invalid shop UUID', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get('/api/v1/sales/products?shop_id=invalid')
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(400);
  });

  it('uses authorized serviceClient for product reads and omits purchase cost', async () => {
    const { app, serviceClient } = createTestApp({
      serviceTableData: { products },
    });

    const response = await request(app)
      .get(`/api/v1/sales/products?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(
      serviceClient.from.mock.calls.some(
        ([table]) => table === 'products',
      ),
    ).toBe(true);
    // Ensure no product in response has purchase_cost
    response.body.data.forEach((p) => {
      expect(p).not.toHaveProperty('purchase_cost');
    });
  });
});

describe('Sales Creation - POST /api/v1/sales', () => {
  it('allows the owner to create a sale through the create_sale RPC', async () => {
    const saleResult = {
      id: saleId,
      invoice_number: validCreatePayload.invoice_number,
      idempotent_replay: false,
    };

    const rpcHandler = vi.fn(async () => ({
      data: saleResult,
      error: null,
    }));

    const { app, serviceClient } = createTestApp({ rpcHandler });

    const response = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(saleResult);

    expect(serviceClient.rpc).toHaveBeenCalledWith('create_sale', {
      p_shop_id: shopId,
      p_invoice_number: validCreatePayload.invoice_number,
      p_items: validCreatePayload.items,
      p_payment_method: validCreatePayload.payment_method,
      p_payment_status: validCreatePayload.payment_status,
      p_notes: validCreatePayload.notes,
      p_idempotency_key: validCreatePayload.idempotency_key,
      p_actor_user_id: ownerId,
    });
  });

  it('allows staff with sales.create permission to create a sale', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { create: true } },
      },
    });

    const response = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(response.status).toBe(201);
  });

  it('denies staff without sales.create permission', async () => {
    const rpcHandler = vi.fn();

    const { app, serviceClient } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { view: true } },
      },
      rpcHandler,
    });

    const response = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(response.status).toBe(403);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('rejects a request without authentication', async () => {
    const { app, serviceClient } = createTestApp();

    const response = await request(app)
      .post('/api/v1/sales')
      .send(validCreatePayload);

    expect(response.status).toBe(401);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('rejects tax fields because tax is not supported in this phase', async () => {
    const { app, serviceClient } = createTestApp();

    const response = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer verified-token')
      .send({
        ...validCreatePayload,
        tax: 10,
      });

    expect(response.status).toBe(400);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 200 for an idempotent replay', async () => {
    const replayResult = {
      id: saleId,
      invoice_number: validCreatePayload.invoice_number,
      idempotent_replay: true,
    };

    const rpcHandler = vi.fn(async () => ({
      data: replayResult,
      error: null,
    }));

    const { app } = createTestApp({ rpcHandler });

    const response = await request(app)
      .post('/api/v1/sales')
      .set('Authorization', 'Bearer verified-token')
      .send(validCreatePayload);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(replayResult);
  });
});

describe('Sales Details - GET /:saleId', () => {
  const sale = {
    id: saleId,
    shop_id: shopId,
    invoice_number: 'INV-2026-001',
    subtotal: 20,
    discount: 5,
    tax: 0,
    total: 15,
    payment_method: 'cash',
    payment_status: 'paid',
    sale_items: [
      {
        product_id: productId,
        product_name: 'Apple',
        quantity: 2,
        unit_selling_price: 10,
        unit_cost: 4.5,
        line_discount: 5,
        line_total: 15,
      },
    ],
  };

  it('allows the owner to retrieve a sale with its item snapshots', async () => {
    const { app } = createTestApp({
      serviceTableData: { sales: sale },
    });

    const response = await request(app)
      .get(`/api/v1/sales/${saleId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(sale);
    expect(response.body.data.sale_items[0].unit_cost).toBe(4.5);
  });

  it('allows staff with sales.view permission to retrieve a sale', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { view: true } },
      },
      userTableData: { sales: sale },
    });

    const response = await request(app)
      .get(`/api/v1/sales/${saleId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(200);
    expect(response.body.data.sale_items[0]).not.toHaveProperty(
      'unit_cost',
    );
  });

  it('denies staff without sales.view permission', async () => {
    const { app } = createTestApp({
      authenticatedUserId: staffId,
      shopOwnerId: ownerId,
      member: {
        role: 'staff',
        permissions: { sales: { create: true } },
      },
      userTableData: { sales: sale },
    });

    const response = await request(app)
      .get(`/api/v1/sales/${saleId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(403);
  });

  it('rejects an invalid sale UUID', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get(`/api/v1/sales/invalid?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(400);
  });

  it('returns 404 when the sale does not exist', async () => {
    const { app } = createTestApp({
      serviceTableData: { sales: null },
    });

    const response = await request(app)
      .get(`/api/v1/sales/${saleId}?shop_id=${shopId}`)
      .set('Authorization', 'Bearer verified-token');

    expect(response.status).toBe(404);
  });
});
