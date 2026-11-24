import { authorizeSupplierPermission } from './authorizeSupplierPermission.js';
import { describe, test, expect, vi } from 'vitest';
import { ApiError } from '../errors/ApiError.js';

// Helper to run async middleware
const runMiddleware = async (mw, req) => {
  return new Promise((resolve) => {
    const res = {};
    const next = (err) => resolve(err || null);
    mw(req, res, next);
  });
};

// Mock Supabase client
const createMockClient = ({ shopResult, membershipResult, shopError, memError } = {}) => {
  return {
    from: (table) => {
      if (table === 'shops') {
        return {
          select: (cols) => ({ eq: () => ({ maybeSingle: async () => shopResult ? { data: shopResult } : { error: shopError || null } }) }),
        };
      }
      if (table === 'shop_members') {
        return {
          select: (cols) => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => membershipResult ? { data: membershipResult } : { error: memError || null } }) }) }),
        };
      }
      return {};
    },
  };
};

describe('authorizeSupplierPermission middleware', () => {
  const userId = '11111111-1111-1111-1111-111111111111';

  test('missing authentication -> 401', async () => {
    const req = { auth: {} };
    const mw = authorizeSupplierPermission({});
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
  });

  test('missing shop_id -> 400', async () => {
    const req = { auth: { userId }, body: {} };
    const mw = authorizeSupplierPermission({});
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
  });

  test('shop not found -> 404', async () => {
    const client = createMockClient({}); // no shopResult
    const req = { auth: { userId }, query: { shop_id: '22222222-2222-2222-2222-222222222222' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(404);
  });

  test('owner allowed', async () => {
    const client = createMockClient({ shopResult: { owner_id: userId } });
    const req = { auth: { userId }, query: { shop_id: '33333333-3333-3333-3333-333333333333' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeNull();
    expect(req.supplierAccess).toEqual({ role: 'owner', shopId: '33333333-3333-3333-3333-333333333333' });
  });

  test('staff read allowed, mutation denied without permission', async () => {
    const client = createMockClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: { role: 'staff', permissions: { suppliers: { manage: false } } },
    });
    const req = { auth: { userId }, method: 'GET', query: { shop_id: '44444444-4444-4444-4444-444444444444' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeNull();
    expect(req.supplierAccess).toEqual({ role: 'staff', shopId: '44444444-4444-4444-4444-444444444444' });
  });

  test('staff mutation allowed with manage true', async () => {
    const client = createMockClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: { role: 'staff', permissions: { suppliers: { manage: true } } },
    });
    const req = { auth: { userId }, method: 'PATCH', query: { shop_id: '55555555-5555-5555-5555-555555555555' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeNull();
    expect(req.supplierAccess).toEqual({ role: 'staff', shopId: '55555555-5555-5555-5555-555555555555' });
  });

  test('staff mutation denied without proper permission -> 403', async () => {
    const client = createMockClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: { role: 'staff', permissions: { suppliers: { manage: false } } },
    });
    const req = { auth: { userId }, method: 'POST', query: { shop_id: '66666666-6666-6666-6666-666666666666' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('non‑member -> 403', async () => {
    const client = createMockClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: null,
    });
    const req = { auth: { userId }, method: 'GET', query: { shop_id: '77777777-7777-7777-7777-777777777777' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
  });

  test('supabase lookup error -> 503', async () => {
    const client = createMockClient({ shopError: new Error('db error') });
    const req = { auth: { userId }, query: { shop_id: '88888888-8888-8888-8888-888888888888' } };
    const mw = authorizeSupplierPermission(client);
    const err = await runMiddleware(mw, req);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
  });
});
