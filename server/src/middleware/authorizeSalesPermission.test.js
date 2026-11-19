import { describe, expect, it, vi } from 'vitest';
import { authorizeSalesPermission } from './authorizeSalesPermission.js';
import { ApiError } from '../errors/ApiError.js';

const userId = '11111111-1111-4111-8111-111111111111';
const shopId = '22222222-2222-4222-8222-222222222222';
const otherOwnerId = '33333333-3333-4333-8333-333333333333';

function createMockClient({
  shopResult = { data: { owner_id: otherOwnerId }, error: null },
  membershipResult = {
    data: { role: 'staff', permissions: { sales: { view: true, create: true } } },
    error: null,
  },
  shopThrows,
  membershipThrows,
} = {}) {
  const client = { from: vi.fn() };

  client.from.mockImplementation((table) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(),
    };

    if (table === 'shops') {
      chain.maybeSingle.mockImplementation(async () => {
        if (shopThrows) throw shopThrows;
        return shopResult;
      });
    } else if (table === 'shop_members') {
      chain.maybeSingle.mockImplementation(async () => {
        if (membershipThrows) throw membershipThrows;
        return membershipResult;
      });
    }

    return chain;
  });

  return client;
}

async function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (err) => resolve(err || null));
  });
}

describe('authorizeSalesPermission middleware', () => {
  it('rejects missing authentication with 401', async () => {
    const middleware = authorizeSalesPermission(createMockClient(), 'view');
    const error = await runMiddleware(middleware, {
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(401);
  });

  it('rejects unsupported actions before looking up the shop', async () => {
    const client = createMockClient();
    const middleware = authorizeSalesPermission(client, 'delete');

    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(client.from).not.toHaveBeenCalled();
  });

  it('rejects missing shop_id with 400', async () => {
    const middleware = authorizeSalesPermission(createMockClient(), 'view');

    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: {},
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
  });

  it('returns 404 when the shop does not exist', async () => {
    const client = createMockClient({
      shopResult: { data: null, error: null },
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(404);
  });

  it('allows the shop owner to view sales', async () => {
    const client = createMockClient({
      shopResult: { data: { owner_id: userId }, error: null },
    });

    const req = { auth: { userId }, query: { shop_id: shopId } };
    const middleware = authorizeSalesPermission(client, 'view');

    const error = await runMiddleware(middleware, req);

    expect(error).toBeNull();
    expect(req.salesAccess).toEqual({ role: 'owner', shopId });
  });

  it('allows the shop owner to create sales', async () => {
    const client = createMockClient({
      shopResult: { data: { owner_id: userId }, error: null },
    });

    const req = { auth: { userId }, body: { shop_id: shopId } };
    const middleware = authorizeSalesPermission(client, 'create');

    const error = await runMiddleware(middleware, req);

    expect(error).toBeNull();
    expect(req.salesAccess).toEqual({ role: 'owner', shopId });
  });

  it('allows staff with exact sales.view true', async () => {
    const client = createMockClient({
      membershipResult: {
        data: { role: 'staff', permissions: { sales: { view: true } } },
        error: null,
      },
    });

    const req = { auth: { userId }, query: { shop_id: shopId } };
    const middleware = authorizeSalesPermission(client, 'view');

    const error = await runMiddleware(middleware, req);

    expect(error).toBeNull();
    expect(req.salesAccess).toEqual({ role: 'staff', shopId });
  });

  it('allows staff with exact sales.create true', async () => {
    const client = createMockClient({
      membershipResult: {
        data: { role: 'staff', permissions: { sales: { create: true } } },
        error: null,
      },
    });

    const req = { auth: { userId }, body: { shop_id: shopId } };
    const middleware = authorizeSalesPermission(client, 'create');

    const error = await runMiddleware(middleware, req);

    expect(error).toBeNull();
    expect(req.salesAccess).toEqual({ role: 'staff', shopId });
  });

  it('denies staff without sales.view permission', async () => {
    const client = createMockClient({
      membershipResult: {
        data: { role: 'staff', permissions: { sales: { view: false } } },
        error: null,
      },
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });

  it('denies staff without sales.create permission', async () => {
    const client = createMockClient({
      membershipResult: {
        data: { role: 'staff', permissions: { sales: { create: false } } },
        error: null,
      },
    });

    const middleware = authorizeSalesPermission(client, 'create');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      body: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });

  it('denies a string "true" permission value', async () => {
    const client = createMockClient({
      membershipResult: {
        data: { role: 'staff', permissions: { sales: { view: 'true' } } },
        error: null,
      },
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });

  it('denies a user without shop membership', async () => {
    const client = createMockClient({
      membershipResult: { data: null, error: null },
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });

  it('returns 503 when the shop lookup throws', async () => {
    const client = createMockClient({
      shopThrows: new Error('database unavailable'),
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
  });

  it('returns 503 when the membership lookup throws', async () => {
    const client = createMockClient({
      membershipThrows: new Error('database unavailable'),
    });

    const middleware = authorizeSalesPermission(client, 'create');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      body: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
  });

  it('returns 503 when the shop lookup returns a database error', async () => {
    const client = createMockClient({
      shopResult: {
        data: null,
        error: new Error('database error'),
      },
    });

    const middleware = authorizeSalesPermission(client, 'view');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      query: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
  });

  it('returns 503 when the membership lookup returns a database error', async () => {
    const client = createMockClient({
      membershipResult: {
        data: null,
        error: new Error('database error'),
      },
    });

    const middleware = authorizeSalesPermission(client, 'create');
    const error = await runMiddleware(middleware, {
      auth: { userId },
      body: { shop_id: shopId },
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
  });
});