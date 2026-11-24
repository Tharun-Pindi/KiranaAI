import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { findAuthUserByEmail, findAuthUserById } from '../services/shopService.js';

describe('SEC-07B: Supabase Auth User Pagination & Error Handling Suite', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const shopId = '22222222-2222-4222-8222-222222222222';
  const verifiedToken = 'verified-token';

  function createTestApp(authAdminOverrides = {}) {
    const shops = [{ id: shopId, name: 'Kirana Test Store', owner_id: ownerId }];
    const members = [{ id: 'm-owner', shop_id: shopId, user_id: ownerId, role: 'owner', permissions: {} }];

    const authClient = {
      auth: {
        getUser: vi.fn(async (token) => {
          if (token === verifiedToken) {
            return { data: { user: { id: ownerId } }, error: null };
          }
          return { data: { user: null }, error: new Error('Invalid token') };
        }),
        admin: {
          listUsers: vi.fn(),
          getUserById: vi.fn(),
          inviteUserByEmail: vi.fn(),
          ...authAdminOverrides,
        },
      },
    };

    const userClient = {
      from: vi.fn((table) => {
        const query = {
          select: vi.fn(() => query),
          eq: vi.fn(() => query),
          single: vi.fn(async () => ({ data: shops[0], error: null })),
          maybeSingle: vi.fn(async () => ({ data: shops[0], error: null })),
        };
        return query;
      }),
      rpc: vi.fn(async (func, args) => {
        if (func === 'add_shop_staff') {
          members.push({
            id: `staff-${args.p_user_id}`,
            shop_id: args.p_shop_id,
            user_id: args.p_user_id,
            role: 'staff',
            permissions: args.p_permissions,
          });
          return { data: null, error: null };
        }
        if (func === 'update_shop_staff') {
          const m = members.find((row) => row.user_id === args.p_user_id);
          if (m) m.permissions = args.p_permissions;
          return { data: null, error: null };
        }
        return { data: null, error: null };
      }),
    };

    const serviceClient = {
      from: vi.fn((table) => {
        let filters = [];
        const query = {
          select: vi.fn(() => query),
          eq: vi.fn((col, val) => {
            filters.push({ col, val });
            return query;
          }),
          order: vi.fn(() => query),
          single: vi.fn(async () => {
            const source = table === 'shops' ? shops : members;
            const item = source.find((r) => filters.every((f) => r[f.col] === f.val));
            return { data: item || null, error: item ? null : { message: 'Not found' } };
          }),
          maybeSingle: vi.fn(async () => {
            const source = table === 'shops' ? shops : members;
            const item = source.find((r) => filters.every((f) => r[f.col] === f.val));
            return { data: item || null, error: null };
          }),
          then: (resolve) => {
            const source = table === 'shops' ? shops : members;
            const filtered = source.filter((r) => filters.every((f) => r[f.col] === f.val));
            return resolve({ data: filtered, error: null });
          },
        };
        return query;
      }),
      auth: authClient.auth,
    };

    const app = createApp({
      clientUrl: 'http://localhost:5173',
      authClient,
      serviceClient,
      getUserClient: () => userClient,
    });

    return { app, authClient, userClient, serviceClient, members };
  }

  // ---------------------------------------------------------------------------
  // 1. User found on page 1
  // ---------------------------------------------------------------------------
  it('1. finds user on page 1 and adds as staff without calling inviteUserByEmail', async () => {
    const targetUser = { id: 'user-page-1', email: 'worker1@kirana.store' };
    const listUsersMock = vi.fn(async ({ page, perPage }) => ({
      data: {
        users: [targetUser],
        nextPage: null,
        lastPage: 1,
        total: 1,
      },
      error: null,
    }));

    const { app, authClient, userClient } = createTestApp({ listUsers: listUsersMock });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'worker1@kirana.store', permissions: { sales: { view: true } } });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user_id).toBe('user-page-1');
    expect(listUsersMock).toHaveBeenCalledWith({ page: 1, perPage: 100 });
    expect(authClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(userClient.rpc).toHaveBeenCalledWith('add_shop_staff', {
      p_shop_id: shopId,
      p_user_id: 'user-page-1',
      p_permissions: { sales: { view: true } },
    });
  });

  // ---------------------------------------------------------------------------
  // 2. User found on page 2
  // ---------------------------------------------------------------------------
  it('2. finds user on page 2 and adds as staff without calling inviteUserByEmail', async () => {
    const page1Users = Array.from({ length: 50 }, (_, i) => ({
      id: `u-p1-${i}`,
      email: `user-p1-${i}@kirana.store`,
    }));
    const targetUser = { id: 'user-on-page-2', email: 'staff.page2@kirana.store' };

    const listUsersMock = vi.fn(async ({ page, perPage }) => {
      if (page === 1) {
        return {
          data: {
            users: page1Users,
            nextPage: 2,
            lastPage: 2,
            total: 51,
          },
          error: null,
        };
      }
      if (page === 2) {
        return {
          data: {
            users: [targetUser],
            nextPage: null,
            lastPage: 2,
            total: 51,
          },
          error: null,
        };
      }
      return { data: { users: [], nextPage: null, lastPage: 2 }, error: null };
    });

    const { app, authClient, userClient } = createTestApp({ listUsers: listUsersMock });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'staff.page2@kirana.store' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user_id).toBe('user-on-page-2');
    expect(listUsersMock).toHaveBeenCalledTimes(2);
    expect(listUsersMock).toHaveBeenNthCalledWith(1, { page: 1, perPage: 100 });
    expect(listUsersMock).toHaveBeenNthCalledWith(2, { page: 2, perPage: 100 });
    expect(authClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(userClient.rpc).toHaveBeenCalledWith('add_shop_staff', expect.objectContaining({
      p_user_id: 'user-on-page-2',
    }));
  });

  // ---------------------------------------------------------------------------
  // 3. User found on a later page (e.g. page 3)
  // ---------------------------------------------------------------------------
  it('3. traverses multiple pages and finds user on page 3', async () => {
    const targetUser = { id: 'user-on-page-3', email: 'staff.page3@kirana.store' };

    const listUsersMock = vi.fn(async ({ page }) => {
      if (page === 1) {
        return {
          data: {
            users: [{ id: 'u1', email: 'a@test.com' }],
            nextPage: 2,
            lastPage: 3,
          },
          error: null,
        };
      }
      if (page === 2) {
        return {
          data: {
            users: [{ id: 'u2', email: 'b@test.com' }],
            nextPage: 3,
            lastPage: 3,
          },
          error: null,
        };
      }
      if (page === 3) {
        return {
          data: {
            users: [targetUser],
            nextPage: null,
            lastPage: 3,
          },
          error: null,
        };
      }
      return { data: { users: [] }, error: null };
    });

    const { app, authClient } = createTestApp({ listUsers: listUsersMock });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'staff.page3@kirana.store' });

    expect(res.status).toBe(201);
    expect(res.body.data.user_id).toBe('user-on-page-3');
    expect(listUsersMock).toHaveBeenCalledTimes(3);
    expect(authClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 4. User genuinely absent after the final page
  // ---------------------------------------------------------------------------
  it('4. invites new user only after all pages are exhausted and user is conclusively absent', async () => {
    const listUsersMock = vi.fn(async ({ page }) => {
      if (page === 1) {
        return {
          data: {
            users: [{ id: 'u1', email: 'existing1@kirana.store' }],
            nextPage: 2,
            lastPage: 2,
          },
          error: null,
        };
      }
      if (page === 2) {
        return {
          data: {
            users: [{ id: 'u2', email: 'existing2@kirana.store' }],
            nextPage: null,
            lastPage: 2,
          },
          error: null,
        };
      }
      return { data: { users: [] }, error: null };
    });

    const inviteMock = vi.fn(async (email) => ({
      data: { user: { id: 'new-invited-user', email } },
      error: null,
    }));

    const { app, authClient } = createTestApp({
      listUsers: listUsersMock,
      inviteUserByEmail: inviteMock,
    });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'brand.new@example.com' });

    expect(res.status).toBe(201);
    expect(res.body.data.user_id).toBe('new-invited-user');
    expect(listUsersMock).toHaveBeenCalledTimes(2);
    expect(inviteMock).toHaveBeenCalledWith(
      'brand.new@example.com',
      expect.objectContaining({ redirectTo: 'http://localhost:5173/accept-invitation' }),
    );
  });

  // ---------------------------------------------------------------------------
  // 5. listUsers() returns an error -> HTTP 503, no invitation sent
  // ---------------------------------------------------------------------------
  it('5. returns HTTP 503 auth_service_unavailable and does not invite when listUsers returns an error', async () => {
    const listUsersMock = vi.fn(async () => ({
      data: null,
      error: { status: 500, message: 'Database connection failed' },
    }));

    const inviteMock = vi.fn();
    const { app, authClient } = createTestApp({
      listUsers: listUsersMock,
      inviteUserByEmail: inviteMock,
    });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'anyuser@example.com' });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('auth_service_unavailable');
    expect(inviteMock).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 6. listUsers() throws an exception -> HTTP 503, no invitation sent
  // ---------------------------------------------------------------------------
  it('6. returns HTTP 503 auth_service_unavailable and does not invite when listUsers throws', async () => {
    const listUsersMock = vi.fn(async () => {
      throw new Error('Network timeout talking to Supabase Auth');
    });

    const inviteMock = vi.fn();
    const { app } = createTestApp({
      listUsers: listUsersMock,
      inviteUserByEmail: inviteMock,
    });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'anyuser@example.com' });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('auth_service_unavailable');
    expect(inviteMock).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 7. Pagination metadata is missing or malformed -> terminates safely
  // ---------------------------------------------------------------------------
  it('7. handles missing or malformed pagination metadata safely without infinite loop', async () => {
    // Returns 5 users without nextPage or lastPage
    const listUsersMock = vi.fn(async () => ({
      data: {
        users: [
          { id: 'u1', email: 'a@kirana.store' },
          { id: 'u2', email: 'b@kirana.store' },
        ],
        nextPage: undefined,
        lastPage: undefined,
      },
      error: null,
    }));

    const inviteMock = vi.fn(async (email) => ({
      data: { user: { id: 'new-u', email } },
      error: null,
    }));

    const { app, authClient } = createTestApp({
      listUsers: listUsersMock,
      inviteUserByEmail: inviteMock,
    });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'c@kirana.store' });

    // Because users.length (2) < perPage (100) and no hasNext, it terminates after page 1
    expect(res.status).toBe(201);
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(inviteMock).toHaveBeenCalledWith('c@kirana.store', expect.anything());
  });

  // ---------------------------------------------------------------------------
  // 8. Maximum page limit reached -> HTTP 503, no invitation sent
  // ---------------------------------------------------------------------------
  it('8. stops and returns HTTP 503 when maximum page limit is reached without finding user', async () => {
    // Endless pages of users
    const listUsersMock = vi.fn(async ({ page }) => ({
      data: {
        users: Array.from({ length: 100 }, (_, i) => ({
          id: `u-p${page}-${i}`,
          email: `u-p${page}-${i}@test.com`,
        })),
        nextPage: page + 1,
        lastPage: 999,
      },
      error: null,
    }));

    const inviteMock = vi.fn();
    const { app } = createTestApp({
      listUsers: listUsersMock,
      inviteUserByEmail: inviteMock,
    });

    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ email: 'never.found@test.com' });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('auth_service_unavailable');
    expect(res.body.error.message).toContain('maximum page limit');
    expect(listUsersMock).toHaveBeenCalledTimes(20); // Stopped at maxPages = 20
    expect(inviteMock).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 9. No invitation is sent after lookup failure (Unit Verification)
  // ---------------------------------------------------------------------------
  it('9. unit test: findAuthUserByEmail throws 503 on error and never returns falsy success', async () => {
    const errorAdmin = {
      listUsers: vi.fn(async () => ({ error: { message: 'Auth server error' } })),
    };
    await expect(findAuthUserByEmail(errorAdmin, 'test@example.com')).rejects.toThrow(
      'Authentication service returned an error during user lookup',
    );

    const throwingAdmin = {
      listUsers: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    };
    await expect(findAuthUserByEmail(throwingAdmin, 'test@example.com')).rejects.toThrow(
      'Authentication service is temporarily unavailable',
    );
  });

  // ---------------------------------------------------------------------------
  // 10. Existing staff listing and permission-update behavior remains correct
  // ---------------------------------------------------------------------------
  it('10. listShopStaff and updateShopStaff correctly resolve staff emails across paginated users', async () => {
    const staffId = '33333333-3333-4333-8333-333333333333';
    const staffEmail = 'staff.resolved@kirana.store';

    // Mock listUsers returning staff on page 2 when getUserById is absent
    const listUsersMock = vi.fn(async ({ page }) => {
      if (page === 1) {
        return {
          data: {
            users: [{ id: 'other-user', email: 'other@test.com' }],
            nextPage: 2,
            lastPage: 2,
          },
          error: null,
        };
      }
      if (page === 2) {
        return {
          data: {
            users: [{ id: staffId, email: staffEmail }],
            nextPage: null,
            lastPage: 2,
          },
          error: null,
        };
      }
      return { data: { users: [] }, error: null };
    });

    const { app, members } = createTestApp({
      listUsers: listUsersMock,
      getUserById: null, // Force listUsers fallback
    });

    // Add staff member to shop
    members.push({
      id: 'm-staff',
      shop_id: shopId,
      user_id: staffId,
      role: 'staff',
      permissions: { inventory: { view: true } },
    });

    // 1. GET staff list resolves email from page 2
    const listRes = await request(app)
      .get(`/api/v1/shops/${shopId}/staff`)
      .set('Authorization', `Bearer ${verifiedToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.success).toBe(true);
    const listedStaff = listRes.body.data.find((s) => s.user_id === staffId);
    expect(listedStaff).toBeDefined();
    expect(listedStaff.email).toBe(staffEmail);

    // 2. PATCH staff permissions preserves resolved email
    const patchRes = await request(app)
      .patch(`/api/v1/shops/${shopId}/staff/${staffId}`)
      .set('Authorization', `Bearer ${verifiedToken}`)
      .send({ permissions: { inventory: { view: true, adjust: true } } });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.success).toBe(true);
    expect(patchRes.body.data.email).toBe(staffEmail);
    expect(patchRes.body.data.permissions).toEqual({ inventory: { view: true, adjust: true } });
  });
});
