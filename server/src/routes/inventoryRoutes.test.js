import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const productId = 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f';
const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const validIdempotencyKey = 'a1111111-1111-4111-8111-111111111111';

function createQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
  };
  return query;
}

function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member,
  getUser,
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
  const shopQuery = createQuery({
    data: shopExists ? { owner_id: shopOwnerId } : null,
    error: null,
  });
  const membershipQuery = createQuery({ data: member ?? null, error: null });
  const productQuery = createQuery({
    data: { id: productId, purchase_cost: 10, purchase_cost_configured: true },
    error: null,
  });
  const serviceClient = {
    from: vi.fn((table) => {
      if (table === 'shops') return shopQuery;
      if (table === 'products') return productQuery;
      return membershipQuery;
    }),
    rpc: vi.fn(async () => ({ data: [{ id: 'movement-id' }], error: null })),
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

const receivingBody = {
  shop_id: shopId,
  product_id: productId,
  movement_type: 'stock_received',
  quantity_change: 3,
  batch_reference: 'batch-001',
};

const movementCases = [
  {
    movementType: 'stock_received',
    permissionPath: ['inventory', 'receive'],
    body: {
      movement_type: 'stock_received',
      quantity_change: 3,
      batch_reference: 'batch-001',
    },
  },
  {
    movementType: 'sale_deduction',
    permissionPath: ['sales', 'create'],
    body: { movement_type: 'sale_deduction', quantity_change: -1 },
  },
  {
    movementType: 'manual_adjustment',
    permissionPath: ['inventory', 'adjust'],
    body: {
      movement_type: 'manual_adjustment',
      quantity_change: 1,
      batch_reference: 'batch-adjustment',
    },
  },
  {
    movementType: 'damaged_stock',
    permissionPath: ['inventory', 'damage'],
    body: { movement_type: 'damaged_stock', quantity_change: -1 },
  },
  {
    movementType: 'customer_return',
    permissionPath: ['sales', 'return'],
    body: {
      movement_type: 'customer_return',
      quantity_change: 1,
      batch_reference: 'batch-return',
    },
  },
  {
    movementType: 'supplier_return',
    permissionPath: ['purchases', 'return'],
    body: { movement_type: 'supplier_return', quantity_change: -1 },
  },
  {
    movementType: 'stock_reconciliation',
    permissionPath: ['inventory', 'reconcile'],
    body: { movement_type: 'stock_reconciliation', quantity_change: -1 },
  },
];

const allPermissionPaths = movementCases.map(({ permissionPath }) => permissionPath);

function permissionsExcept(excludedPath) {
  const permissions = {};

  for (const path of allPermissionPaths) {
    if (path[0] === excludedPath[0] && path[1] === excludedPath[1]) {
      continue;
    }

    permissions[path[0]] ??= {};
    permissions[path[0]][path[1]] = true;
  }

  return permissions;
}

function permissionsFor(path) {
  return { [path[0]]: { [path[1]]: true } };
}

describe('inventory API foundation', () => {
  it('preserves the health endpoint response', async () => {
    const { app } = createTestApp({});
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'KiranaAI API is running',
    });
  });

  it('passes verified token user ID and idempotency key to the inventory RPC', async () => {
    const { app, authClient, serviceClient } = createTestApp({});
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(201);
    expect(authClient.auth.getUser).toHaveBeenCalledWith('verified-token');
    expect(serviceClient.rpc).toHaveBeenCalledWith(
      'apply_stock_movement_idempotent',
      expect.objectContaining({
        p_actor_user_id: ownerId,
        p_idempotency_key: validIdempotencyKey,
      }),
    );
  });

  it.each([
    ['missing', undefined],
    ['malformed', 'NotBearer token'],
    ['missing token value', 'Bearer'],
  ])('rejects a %s Authorization header', async (description, authorization) => {
    const { app, authClient, serviceClient } = createTestApp({});
    const call = request(app).post('/api/v1/inventory/movements');
    if (authorization) {
      call.set('Authorization', authorization);
    }
    call.set('Idempotency-Key', validIdempotencyKey);

    const response = await call.send(receivingBody);

    expect(response.status).toBe(401);
    expect(authClient.auth.getUser).not.toHaveBeenCalled();
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('rejects a Supabase authentication error with 401', async () => {
    const { app, serviceClient } = createTestApp({
      getUser: vi.fn(async () => ({
        data: { user: null },
        error: new Error('Invalid or expired token'),
      })),
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer rejected-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(401);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 503 when Supabase getUser throws', async () => {
    const { app, serviceClient } = createTestApp({
      getUser: vi.fn(async () => {
        throw new Error('Authentication service unavailable');
      }),
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(503);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 404 and skips the RPC when the shop does not exist', async () => {
    const { app, serviceClient } = createTestApp({ shopExists: false });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(404);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 403 and skips the RPC when the user has no shop membership', async () => {
    const { app, serviceClient } = createTestApp({
      shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(403);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 403 and skips the RPC for a non-staff membership role', async () => {
    const { app, serviceClient } = createTestApp({
      shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
      member: {
        role: 'owner',
        permissions: { inventory: { receive: true } },
      },
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(403);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('returns 403 and skips the RPC when staff permissions are missing', async () => {
    const { app, serviceClient } = createTestApp({
      shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
      member: { role: 'staff' },
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(403);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('rejects a client-supplied actor ID before calling the RPC', async () => {
    const { app, serviceClient } = createTestApp({});
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send({ ...receivingBody, actor_user_id: productId });

    expect(response.status).toBe(400);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('denies staff when the required permission is not boolean true', async () => {
    const { app, serviceClient } = createTestApp({
      shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
      member: {
        role: 'staff',
        permissions: { inventory: { receive: 'true' } },
      },
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(403);
    expect(serviceClient.rpc).not.toHaveBeenCalled();
  });

  it('allows staff only when the exact permission is boolean true', async () => {
    const { app, serviceClient } = createTestApp({
      shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
      member: {
        role: 'staff',
        permissions: { inventory: { receive: true } },
      },
    });
    const response = await request(app)
      .post('/api/v1/inventory/movements')
      .set('Authorization', 'Bearer verified-token')
      .set('Idempotency-Key', validIdempotencyKey)
      .send(receivingBody);

    expect(response.status).toBe(201);
    expect(serviceClient.rpc).toHaveBeenCalledWith(
      'apply_stock_movement_idempotent',
      expect.objectContaining({
        p_actor_user_id: ownerId,
        p_idempotency_key: validIdempotencyKey,
      }),
    );
  });

  it.each(movementCases)(
    'requires the correct permission for $movementType',
    async ({ body, permissionPath }) => {
      const { app, serviceClient } = createTestApp({
        shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
        member: {
          role: 'staff',
          permissions: permissionsExcept(permissionPath),
        },
      });
      const response = await request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer verified-token')
        .set('Idempotency-Key', validIdempotencyKey)
        .send({
          shop_id: shopId,
          product_id: productId,
          ...body,
        });

      expect(response.status).toBe(403);
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    },
  );

  it.each(movementCases)(
    'allows $movementType with its matching permission',
    async ({ body, permissionPath }) => {
      const { app, serviceClient } = createTestApp({
        shopOwnerId: '4c7b60ac-9a65-45f1-bdc9-cbbaea8396be',
        member: {
          role: 'staff',
          permissions: permissionsFor(permissionPath),
        },
      });
      const response = await request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer verified-token')
        .set('Idempotency-Key', validIdempotencyKey)
        .send({
          shop_id: shopId,
          product_id: productId,
          ...body,
        });

      expect(response.status).toBe(201);
      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement_idempotent',
        expect.objectContaining({
          p_movement_type: body.movement_type,
          p_actor_user_id: ownerId,
          p_idempotency_key: validIdempotencyKey,
        }),
      );
    },
  );

  describe('idempotency key validation', () => {
    it.each([
      ['missing key', undefined],
      ['empty key', ''],
      ['whitespace-only key', '   '],
      ['malformed non-uuid key', 'not-a-valid-uuid'],
      ['uppercase UUID key', 'A1111111-1111-4111-8111-111111111111'],
      [
        'UUID containing internal whitespace',
        validIdempotencyKey.slice(0, 8) + ' ' + validIdempotencyKey.slice(9),
      ],
      ['oversized key with trailing characters', validIdempotencyKey + '-extra-length'],
      ['UUID version 1 instead of version 4', 'a1111111-1111-1111-8111-111111111111'],
      ['UUID invalid variant character', 'a1111111-1111-4111-c111-111111111111'],
    ])('rejects %s with HTTP 400 invalid_idempotency_key and does not call RPC', async (desc, key) => {
      const { app, serviceClient } = createTestApp({});
      const call = request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer verified-token');

      if (key !== undefined) {
        call.set('Idempotency-Key', key);
      }

      const response = await call.send(receivingBody);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'invalid_idempotency_key',
          message: expect.any(String),
        },
      });
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('rejects an idempotency key supplied only in request body', async () => {
      const { app, serviceClient } = createTestApp({});
      const response = await request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer verified-token')
        .send({
          ...receivingBody,
          idempotency_key: validIdempotencyKey,
        });

      expect(response.status).toBe(400);
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('reaches the service wrapper and passes the exact idempotency key', async () => {
      const { app, serviceClient } = createTestApp({});
      const testKey = 'e573e04e-e17f-4ca2-8db8-4f815f9b4a11';

      const response = await request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer verified-token')
        .set('Idempotency-Key', testKey)
        .send(receivingBody);

      expect(response.status).toBe(201);
      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement_idempotent',
        expect.objectContaining({
          p_idempotency_key: testKey,
          p_actor_user_id: ownerId,
        }),
      );
    });
  });
});
