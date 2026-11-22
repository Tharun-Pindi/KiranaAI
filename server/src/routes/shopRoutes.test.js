import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const otherUserId = '8a2399fc-b124-49dc-9e81-442a6e455c99';
const staffUserId = '3d4567fc-c664-49dc-8d81-992a6e455c11';
const newUserId = '5e6789fc-c664-49dc-8d81-882a6e455c22';
const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const otherShopId = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';

function createMockQuery(result) {
  const query = {
    select: vi.fn(() => query),
    order: vi.fn(() => query),
    eq: vi.fn(() => query),
    single: vi.fn(async () => result),
    maybeSingle: vi.fn(async () => result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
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
    owner_id: ownerId,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  membershipsResult,
  customShops,
  customMembers,
  customUsers,
} = {}) {
  const defaultShops = customShops || [
    shopRecord,
    {
      id: otherShopId,
      name: 'Other Shop',
      owner_id: otherUserId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  let members = customMembers || [
    {
      id: 'mem-1',
      shop_id: shopId,
      user_id: ownerId,
      role: 'owner',
      permissions: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      shop: {
        id: shopId,
        name: 'Kirana Store',
        owner_id: ownerId,
      },
    },
    {
      id: 'mem-staff-1',
      shop_id: shopId,
      user_id: staffUserId,
      role: 'staff',
      permissions: { inventory: { view: true, receive: true } },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      shop: {
        id: shopId,
        name: 'Kirana Store',
        owner_id: ownerId,
      },
    },
  ];

  const authUsers = customUsers || [
    { id: ownerId, email: 'owner@kirana.store' },
    { id: staffUserId, email: 'staff@kirana.store' },
    { id: otherUserId, email: 'other@kirana.store' },
  ];

  const authClient = {
    auth: {
      getUser: vi.fn(
        getUser ??
          (async (token) => ({
            data: { user: { id: authenticatedUserId } },
            error: token === 'verified-token' ? null : new Error('Invalid token'),
          })),
      ),
      admin: {
        listUsers: vi.fn(async () => ({ data: { users: authUsers }, error: null })),
        getUserById: vi.fn(async (id) => {
          const found = authUsers.find((u) => u.id === id);
          return { data: found ? { user: found } : null, error: found ? null : new Error('User not found') };
        }),
        inviteUserByEmail: vi.fn(async (email) => {
          const invited = { id: newUserId, email };
          authUsers.push(invited);
          return { data: { user: invited }, error: null };
        }),
      },
    },
  };

  function createTableQuery(tableName) {
    const filters = [];
    let isSingle = false;

    const query = {
      select: vi.fn(() => query),
      order: vi.fn(() => query),
      eq: vi.fn((col, val) => {
        filters.push({ col, val });
        return query;
      }),
      single: vi.fn(async () => {
        isSingle = true;
        const source = tableName === 'shops' ? defaultShops : members;
        const item = source.find((row) => filters.every((f) => row[f.col] === f.val));
        if (!item) {
          return { data: null, error: { message: `${tableName} record not found` } };
        }
        return { data: item, error: null };
      }),
      maybeSingle: vi.fn(async () => {
        const source = tableName === 'shops' ? defaultShops : members;
        const item = source.find((row) => filters.every((f) => row[f.col] === f.val));
        return { data: item || null, error: null };
      }),
      then: (resolve, reject) => {
        if (tableName === 'shop_members' && membershipsResult !== undefined) {
          return Promise.resolve(membershipsResult).then(resolve, reject);
        }
        const source = tableName === 'shops' ? defaultShops : members;
        const filtered = source.filter((row) => filters.every((f) => row[f.col] === f.val));
        return Promise.resolve({ data: filtered, error: null }).then(resolve, reject);
      },
    };

    return query;
  }

  // User-scoped client for owner RPCs
  const userClient = {
    from: vi.fn((tableName) => createTableQuery(tableName)),
    rpc: vi.fn(async (funcName, args) => {
      if (funcName === 'create_shop') {
        const found = defaultShops.find((s) => s.id === shopId);
        if (found && args?.p_name) {
          found.name = args.p_name;
        }
        return rpcResult;
      }
      if (funcName === 'add_shop_staff') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Only the shop owner can add staff' } };
        }
        if (args.p_user_id === authenticatedUserId) {
          return { data: null, error: { message: 'Invalid staff user' } };
        }
        const created = {
          id: `mem-staff-${args.p_user_id}`,
          shop_id: args.p_shop_id,
          user_id: args.p_user_id,
          role: 'staff',
          permissions: args.p_permissions || {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        members.push(created);
        return { data: null, error: null };
      }
      if (funcName === 'update_shop_staff') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Only the shop owner can update staff permissions' } };
        }
        const target = members.find(
          (m) => m.shop_id === args.p_shop_id && m.user_id === args.p_user_id && m.role === 'staff'
        );
        if (!target) {
          return { data: null, error: { message: 'Staff membership not found' } };
        }
        target.permissions = args.p_permissions;
        return { data: null, error: null };
      }
      if (funcName === 'remove_shop_staff') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Only the shop owner can remove staff' } };
        }
        const idx = members.findIndex(
          (m) => m.shop_id === args.p_shop_id && m.user_id === args.p_user_id && m.role === 'staff'
        );
        if (idx === -1) {
          return { data: null, error: { message: 'Staff membership not found' } };
        }
        members.splice(idx, 1);
        return { data: null, error: null };
      }
      return { data: null, error: new Error(`Unknown RPC ${funcName}`) };
    }),
  };

  // Service-role client
  const serviceClient = {
    from: vi.fn((tableName) => createTableQuery(tableName)),
    auth: authClient.auth,
    rpc: vi.fn(async () => {
      throw new Error('SECURITY VIOLATION: serviceClient.rpc must never be called for staff mutation RPCs');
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
    members,
    authUsers,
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
      expect(response.body.data.name).toBe('Sri Krishna Stores');
      expect(response.body.data.owner_id).toBe(ownerId);

      expect(userClient.rpc).toHaveBeenCalledWith('create_shop', {
        p_name: 'Sri Krishna Stores',
      });
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('rejects shop creation when shop name is missing with 400 invalid_request', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects shop creation with empty string with 400 invalid_request', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: '' });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects shop creation with whitespace-only name with 400 invalid_request', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: '     ' });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects shop creation with name exceeding 120 characters with 400 invalid_request', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer verified-token')
        .send({ name: 'a'.repeat(121) });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects unauthenticated request with 401 unauthorized when Authorization header is missing', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('rejects unauthenticated request with 401 unauthorized when Authorization header is malformed', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'NotBearer token')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('rejects unauthenticated request with 401 unauthorized when bearer token is invalid', async () => {
      const { app } = createTestApp();

      const response = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', 'Bearer invalid-token')
        .send({ name: 'Valid Shop' });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('unauthorized');
    });

    it('handles database error on RPC create_shop with 500 shop_creation_failed', async () => {
      const { app } = createTestApp({
        rpcResult: { data: null, error: { message: 'Database connection failed' } },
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
      expect(response.body.data[0].user_id).toBe(ownerId);
    });

    it('rejects unauthenticated membership requests with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app).get('/api/v1/shops/memberships');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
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

  // ---------------------------------------------------------------------------
  // Staff Management Route Tests
  // ---------------------------------------------------------------------------

  describe('GET /api/v1/shops/:shopId/staff', () => {
    it('allows the shop owner to retrieve the staff list for their shop', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(response.body.data.length).toBe(1);
      expect(response.body.data[0].user_id).toBe(staffUserId);
      expect(response.body.data[0].role).toBe('staff');
      expect(response.body.data[0].email).toBe('staff@kirana.store');
    });

    it('allows retrieval via alias /api/shops/:shopId/staff', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get(`/api/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data[0].user_id).toBe(staffUserId);
    });

    it('rejects staff member attempting to list staff with 403 forbidden', async () => {
      const { app } = createTestApp({ authenticatedUserId: staffUserId });

      const response = await request(app)
        .get(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('forbidden');
    });

    it('rejects an unauthorized user attempting to list staff with 403 forbidden', async () => {
      const { app } = createTestApp({ authenticatedUserId: otherUserId });

      const response = await request(app)
        .get(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    });

    it('returns 404 when shop does not exist', async () => {
      const nonExistentShop = '00000000-0000-4000-8000-000000000000';
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get(`/api/v1/shops/${nonExistentShop}/staff`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('shop_not_found');
    });

    it('rejects invalid shopId parameter with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .get('/api/v1/shops/not-a-uuid/staff')
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects unauthenticated requests with 401', async () => {
      const { app } = createTestApp();

      const response = await request(app).get(`/api/v1/shops/${shopId}/staff`);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
    });
  });

  describe('POST /api/v1/shops/:shopId/staff', () => {
    it('allows owner to add an existing user as staff with permissions', async () => {
      const { app, userClient, serviceClient } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'other@kirana.store',
          permissions: {
            sales: { view: true, create: true },
          },
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user_id).toBe(otherUserId);
      expect(response.body.data.role).toBe('staff');
      expect(response.body.data.permissions).toEqual({
        sales: { view: true, create: true },
      });

      // Verify userClient RPC was called with owner-scoped token
      expect(userClient.rpc).toHaveBeenCalledWith('add_shop_staff', {
        p_shop_id: shopId,
        p_user_id: otherUserId,
        p_permissions: { sales: { view: true, create: true } },
      });
      expect(serviceClient.rpc).not.toHaveBeenCalled();
    });

    it('invites a new user via auth admin when email does not exist yet', async () => {
      const { app, authClient, userClient } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'newuser@example.com',
          permissions: {
            inventory: { view: true },
          },
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user_id).toBe(newUserId);
      expect(response.body.data.email).toBe('newuser@example.com');
      expect(authClient.auth.admin.inviteUserByEmail).toHaveBeenCalledWith(
        'newuser@example.com',
        expect.objectContaining({ redirectTo: 'http://localhost:5173/accept-invitation' }),
      );
      expect(userClient.rpc).toHaveBeenCalledWith('add_shop_staff', {
        p_shop_id: shopId,
        p_user_id: newUserId,
        p_permissions: { inventory: { view: true } },
      });
    });

    it('rejects owner adding themselves as staff with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'owner@kirana.store',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
      expect(response.body.error.message).toContain('Cannot add shop owner as staff');
    });

    it('rejects adding a user who is already a member of the shop with 409 conflict', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'staff@kirana.store',
        });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('conflict');
      expect(response.body.error.message).toContain('already a member');
    });

    it('rejects non-owner from adding staff with 403 forbidden', async () => {
      const { app } = createTestApp({ authenticatedUserId: staffUserId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'newperson@example.com',
        });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    });

    it('rejects invalid email address with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'not-valid-email',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    });

    it('rejects spoofed or invalid permission modules with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .post(`/api/v1/shops/${shopId}/staff`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'valid@example.com',
          permissions: {
            admin_control: { delete_store: true },
          },
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    });
  });

  describe('PATCH /api/v1/shops/:shopId/staff/:userId', () => {
    it('allows owner to update permissions for an existing staff member', async () => {
      const { app, userClient } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .patch(`/api/v1/shops/${shopId}/staff/${staffUserId}`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          permissions: {
            inventory: { view: true, adjust: true },
            suppliers: { manage: true },
          },
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user_id).toBe(staffUserId);
      expect(response.body.data.permissions).toEqual({
        inventory: { view: true, adjust: true },
        suppliers: { manage: true },
      });

      expect(userClient.rpc).toHaveBeenCalledWith('update_shop_staff', {
        p_shop_id: shopId,
        p_user_id: staffUserId,
        p_permissions: {
          inventory: { view: true, adjust: true },
          suppliers: { manage: true },
        },
      });
    });

    it('rejects attempt to modify owner permissions with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .patch(`/api/v1/shops/${shopId}/staff/${ownerId}`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          permissions: {},
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
      expect(response.body.error.message).toContain('Cannot modify owner permissions');
    });

    it('rejects updating non-existent staff member with 404 staff_not_found', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .patch(`/api/v1/shops/${shopId}/staff/${otherUserId}`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          permissions: {},
        });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('staff_not_found');
    });

    it('rejects non-owner attempting to update staff permissions with 403 forbidden', async () => {
      const { app } = createTestApp({ authenticatedUserId: staffUserId });

      const response = await request(app)
        .patch(`/api/v1/shops/${shopId}/staff/${staffUserId}`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          permissions: {},
        });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    });
  });

  describe('DELETE /api/v1/shops/:shopId/staff/:userId', () => {
    it('allows owner to remove a staff member from the shop', async () => {
      const { app, userClient } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .delete(`/api/v1/shops/${shopId}/staff/${staffUserId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain('removed successfully');

      expect(userClient.rpc).toHaveBeenCalledWith('remove_shop_staff', {
        p_shop_id: shopId,
        p_user_id: staffUserId,
      });
    });

    it('rejects attempt to remove the shop owner with 400 invalid_request', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .delete(`/api/v1/shops/${shopId}/staff/${ownerId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
      expect(response.body.error.message).toContain('Cannot remove shop owner');
    });

    it('returns 404 when attempting to remove non-existent staff member', async () => {
      const { app } = createTestApp({ authenticatedUserId: ownerId });

      const response = await request(app)
        .delete(`/api/v1/shops/${shopId}/staff/${otherUserId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('staff_not_found');
    });

    it('rejects staff member attempting to remove staff with 403 forbidden', async () => {
      const { app } = createTestApp({ authenticatedUserId: staffUserId });

      const response = await request(app)
        .delete(`/api/v1/shops/${shopId}/staff/${staffUserId}`)
        .set('Authorization', 'Bearer verified-token');

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    });
  });
});
