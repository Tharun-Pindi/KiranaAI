import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const otherUserId = '8a2399fc-b124-49dc-9e81-442a6e455c99';
const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';

function createMockQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    single: vi.fn(async () => result),
    maybeSingle: vi.fn(async () => result),
  };
  return query;
}

function createTestApp({
  authenticatedUserId = ownerId,
  getUser,
  getUserClient,
  supabaseUrl,
  supabaseAnonKey,
  rpcResult = { data: shopId, error: null },
  shopRecord = {
    id: shopId,
    name: 'Kirana Store',
    owner_id: authenticatedUserId,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  membershipsResult = {
    data: [
      {
        id: 'mem-1',
        shop_id: shopId,
        user_id: authenticatedUserId,
        role: 'owner',
        permissions: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        shop: {
          id: shopId,
          name: 'Kirana Store',
          owner_id: authenticatedUserId,
        },
      },
    ],
    error: null,
  },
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

  const shopSingleQuery = createMockQuery({ data: shopRecord, error: null });
  const membershipsQuery = {
    select: vi.fn(() => membershipsQuery),
    eq: vi.fn((column, val) => {
      // Access isolation check: verify filtering by authenticated user ID
      if (column === 'user_id' && val === authenticatedUserId) {
        return Promise.resolve(membershipsResult);
      }
      return Promise.resolve({ data: [], error: null });
    }),
  };

  // Dedicated user-scoped client used for shop creation RPC
  const userClient = {
    from: vi.fn((table) => (table === 'shops' ? shopSingleQuery : membershipsQuery)),
    rpc: vi.fn(async () => rpcResult),
  };

  // Service-role client should ONLY be used for membership queries, NEVER for create_shop RPC
  const serviceClient = {
    from: vi.fn((table) => (table === 'shops' ? shopSingleQuery : membershipsQuery)),
    rpc: vi.fn(async () => {
      throw new Error('SECURITY VIOLATION: serviceClient.rpc must never be called for create_shop');
    }),
  };

  const resolvedGetUserClient =
    getUserClient !== undefined
      ? getUserClient
      : vi.fn((token) => (token === 'verified-token' ? userClient : null));

  return {
    app: createApp({
      authClient,
      serviceClient,
      clientUrl: 'http://localhost:5173',
      supabaseUrl,
      supabaseAnonKey,
      getUserClient: resolvedGetUserClient,
    }),
    authClient,
    serviceClient,
    userClient,
    membershipsQuery,
  };
}

describe('Shop Management API', () => {
  describe('POST /api/v1/shops', () => {
    it('creates a shop using user-scoped client and returns 201 with created shop data', async () => {
      const { app, userClient, serviceClient } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'Sri Krishna Stores' });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe(shopId);

      // Verify user-scoped client was called with exact RPC argument
      expect(userClient.rpc).toHaveBeenCalledWith('create_shop', {
        p_name: 'Sri Krishna Stores',
      });

      // Verify service-role client was NEVER called
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('fails safely with HTTP 503 when user-scoped database client configuration is unavailable', async () => {
      // Pass getUserClient: null and no supabaseUrl/supabaseAnonKey
      const { app, serviceClient } = createTestApp({
        getUserClient: null,
        supabaseUrl: null,
        supabaseAnonKey: null,
      });

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'Valid Store' });

      expect(response.status).toBe(503);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('database_client_unavailable');
      expect(response.body.error.message).toBe('User database client configuration is unavailable');

      // Crucial security assertion: service-role client was NEVER invoked
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('proves the shop creation RPC is never called with the service-role client even on invalid input or failures', async () => {
      const { app, serviceClient } = createTestApp();

      // Invalid shop name
      await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: '' });

      expect(serviceClient.rpc).not.toHaveBeenCalled();

      // Spoofed owner_id
      await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'Valid Name', owner_id: otherUserId });

      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('rejects a missing Authorization header with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('rejects a malformed Authorization header with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Basic 12345')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('rejects an invalid token with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer bad-token')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('returns 503 when the auth provider fails', async () => {
      const { app } = createTestApp({
        getUser: async () => {
          throw new Error('Supabase unreachable');
        },
      });

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('authentication_unavailable');
    });

    it('rejects client-supplied owner_id or user_id spoofing attempt with 400', async () => {
      const { app, userClient, serviceClient } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({
          name: 'Spoofed Shop',
          owner_id: otherUserId,
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
      expect(userClient.rpc).not.toHaveBeenCalled();
      expect(serviceClient.rpc).not.toHaveBeenCalled();

      const responseUser = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({
          name: 'Spoofed Shop',
          user_id: otherUserId,
        });

      expect(responseUser.status).toBe(400);
      expect(responseUser.body.error.code).toBe('invalid_request');
      expect(userClient.rpc).not.toHaveBeenCalled();
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('rejects empty or whitespace-only shop name with 400', async () => {
      const { app, userClient } = createTestApp();

      const resEmpty = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: '' });
      expect(resEmpty.status).toBe(400);

      const resWhitespace = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: '    ' });
      expect(resWhitespace.status).toBe(400);
      expect(userClient.rpc).not.toHaveBeenCalled();
    });

    it('rejects shop name exceeding 120 characters with 400', async () => {
      const { app, userClient } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'A'.repeat(121) });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
      expect(userClient.rpc).not.toHaveBeenCalled();
    });

    it('handles database RPC error gracefully with safe error response', async () => {
      const { app } = createTestApp({
        rpcResult: {
          data: null,
          error: { message: 'Database connection failed' },
        },
      });

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('shop_creation_failed');
    });
  });

  describe('GET /api/v1/shops/memberships', () => {
    it('retrieves shop memberships for the authenticated user only', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get('/api/v1/shops/memberships')
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.data[0].user_id).toBe(ownerId);
    });

    it('enforces access isolation and ignores any spoofed user_id in query parameters', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get(`/api/v1/shops/memberships?user_id=${otherUserId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      // Confirms isolation: returned data belongs strictly to authenticatedUserId (ownerId)
      expect(response.body.data[0].user_id).toBe(ownerId);
    });

    it('rejects unauthenticated membership requests with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app).get('/api/v1/shops/memberships');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('handles database error on membership query with 500', async () => {
      const { app } = createTestApp({
        membershipsResult: {
          data: null,
          error: { message: 'Query failed' },
        },
      });

      const response = await request(app)
        .get('/api/v1/shops/memberships')
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('membership_fetch_failed');
    });
  });

  describe('GET /api/v1/shops', () => {
    it('retrieves the shops associated with the authenticated user', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.data[0].id).toBe(shopId);
    });
  });
});
