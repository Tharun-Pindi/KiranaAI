import { describe, expect, test, vi } from 'vitest';
import { authorizeCatalogPermission } from './authorizeCatalogPermission.js';
import { ApiError } from '../errors/ApiError.js';

// Helper to create a mock Supabase client with configurable responses
function createMockClient({ shopResult, shopError, membershipResult, membershipError }) {
  const client = { from: vi.fn() };

  client.from.mockImplementation((table) => {
    const chain = {
      select: vi.fn().mockImplementation((cols) => {
        chain._select = cols;
        return chain;
      }),
      eq: vi.fn().mockImplementation((col, val) => {
        chain._eq = { col, val };
        return chain;
      }),
      maybeSingle: vi.fn(),
    };

    if (table === 'shops') {
      chain.maybeSingle.mockImplementation(() => {
        if (shopError) throw shopError;
        return shopResult;
      });
    } else if (table === 'shop_members') {
      chain.maybeSingle.mockImplementation(() => {
        if (membershipError) throw membershipError;
        return membershipResult;
      });
    } else {
      chain.maybeSingle.mockImplementation(() => ({}));
    }
    return chain;
  });

  return client;
}

function runMiddleware({ req, mockClient }) {
  return new Promise((resolve) => {
    const next = (err) => {
      resolve({ err, req });
    };
    const middleware = authorizeCatalogPermission(mockClient);
    middleware(req, {}, next);
  });
}

describe('authorizeCatalogPermission middleware', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const shopId = '22222222-2222-4222-8222-222222222222';

  test('missing authenticated user → 401', async () => {
    const mockClient = createMockClient({});
    const { err } = await runMiddleware({ req: { method: 'GET', query: { shop_id: shopId } }, mockClient });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
  });

  test('missing shop_id → 400', async () => {
    const mockClient = createMockClient({});
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
  });

  test('shop does not exist → 404', async () => {
    const mockClient = createMockClient({
      shopResult: { data: null, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(404);
  });

  test('shop owner can perform GET and POST without membership', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: userId }, error: null },
    });
    // GET
    let res = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(res.err).toBeUndefined();
    expect(res.req.catalogAccess.role).toBe('owner');
    // POST
    res = await runMiddleware({
      req: { method: 'POST', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(res.err).toBeUndefined();
    expect(res.req.catalogAccess.role).toBe('owner');
  });

  test('staff can perform GET', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'some-other-id' }, error: null },
      membershipResult: { data: { role: 'staff', permissions: {} }, error: null },
    });
    const { err, req } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeUndefined();
    expect(req.catalogAccess.role).toBe('staff');
  });

  test('staff with manage permission can perform mutations', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: { role: 'staff', permissions: { products: { manage: true } } }, error: null },
    });
    const methods = ['POST', 'PATCH', 'DELETE'];
    for (const method of methods) {
      const { err, req } = await runMiddleware({
        req: { method, auth: { userId }, query: { shop_id: shopId } },
        mockClient,
      });
      expect(err).toBeUndefined();
      expect(req.catalogAccess.role).toBe('staff');
    }
  });

  test('staff with manage false is denied mutations', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: { role: 'staff', permissions: { products: { manage: false } } }, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'POST', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('staff with missing permission is denied mutations', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: { role: 'staff', permissions: {} }, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'PATCH', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('staff with permission as string "true" is denied mutations', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: { role: 'staff', permissions: { products: { manage: 'true' } } }, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'POST', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('missing membership is denied with 403', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: null, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('membership role other than staff is denied', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipResult: { data: { role: 'owner', permissions: {} }, error: null },
    });
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('supabase shop lookup error returns 503', async () => {
    const mockClient = createMockClient({ shopError: new Error('db error') });
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
  });

  test('supabase membership lookup error returns 503', async () => {
    const mockClient = createMockClient({
      shopResult: { data: { owner_id: 'other' }, error: null },
      membershipError: new Error('db error'),
    });
    const { err } = await runMiddleware({
      req: { method: 'GET', auth: { userId }, query: { shop_id: shopId } },
      mockClient,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
  });
});
