// Supplier Routes Tests
// Uses Vitest, Supertest, and mocked Supabase client.

import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createSupplierRouter } from './supplierRoutes.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { ApiError } from '../errors/ApiError.js';

// Mock authentication client following the requested shape
function mockAuthClient({ ownerId = 'owner-id', staffId = 'staff-id' } = {}) {
  return {
    auth: {
      getUser: vi.fn(async (token) => {
        const userId = token === 'owner-token' ? ownerId : staffId;
        return { data: { user: { id: userId } }, error: null };
      }),
    },
  };
}

// Helper to create a mock Supabase client with configurable behaviours
function createMockClient({
  // shop lookups
  shopResult,
  shopError,
  membershipResult,
  membershipError,
  // supplier service behaviours
  listResult,
  listError,
  getResult,
  getError,
  createResult,
  createError,
  updateResult,
  updateError,
  archiveResult,
  archiveError,
} = {}) {
  const client = {
    from: vi.fn((table) => {
      // shops table – used for shop ownership lookup
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => {
                if (shopError) throw shopError;
                return shopResult ? { data: shopResult } : { error: { message: 'not found' } };
              }),
            })),
          })),
        };
      }
      // shop_members table – used for staff membership lookup
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => {
                  if (membershipError) throw membershipError;
                  return membershipResult ? { data: membershipResult } : { error: { message: 'not found' } };
                }),
              })),
            })),
          })),
        };
      }
      // suppliers table – CRUD operations
      if (table === 'suppliers') {
        return {
          // LIST suppliers (GET /) and GET SINGLE supplier chain
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              // For list: .maybeSingle()
              maybeSingle: vi.fn(async () => ({ data: listResult, error: listError })),
              // For single: .eq(...).single()
              eq: vi.fn(() => ({
                single: vi.fn(async () => ({ data: getResult, error: getError })),
              })),
            })),
          })),
          // CREATE supplier
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: createResult, error: createError })),
            })),
          })),
          // UPDATE supplier (PATCH) and ARCHIVE (DELETE)
          update: vi.fn((payload) => {
            const isArchive = payload && payload.is_active === false;
            return {
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => {
                      if (isArchive) {
                        return { data: archiveResult, error: archiveError };
                      }
                      return { data: updateResult, error: updateError };
                    }),
                  })),
                })),
              })),
            };
          }),
        };
      }
      return {};
    }),
  };
  // Archive (DELETE) uses the same update chain – payload will contain { is_active: false }
  return client;
}

// Helper to create an Express app with real authentication middleware and supplier router mounted
function createApp({ authClient, serviceClient }) {
  const app = express();
  app.use(express.json());
  // Real authentication middleware reads the authClient we provide
  app.use(authenticateUser(authClient));
  app.use('/api/v1/suppliers', createSupplierRouter({ authClient, serviceClient }));
  // 404 handler – mirrors server/app.js
  app.use((req, res, next) => {
    next(new ApiError(404, 'not_found', 'Route was not found'));
  });
  // Generic error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({ success: false, error: err.message });
  });
  return app;
}

describe('Supplier Routes integration', () => {
  // Valid UUID v4 values as requested
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const shopId = '33333333-3333-4333-8333-333333333333';
  const supplierId = '44444444-4444-4444-8444-444444444444';
  const newSupplierId = '55555555-5555-4555-8555-555555555555';

  const buildClient = (overrides = {}) => {
    const defaults = {
      shopResult: { owner_id: ownerId },
      membershipResult: null,
      listResult: [{ id: supplierId, name: 'Supplier A' }],
      getResult: { id: supplierId, name: 'Supplier A' },
      createResult: { id: newSupplierId, name: 'New Supplier' },
      updateResult: { id: supplierId, name: 'Updated Supplier' },
      archiveResult: { id: supplierId, is_active: false },
    };
    return createMockClient({ ...defaults, ...overrides });
  };

  // ---------------------------------------------------------------------
  // Authentication / Authorization tests
  // ---------------------------------------------------------------------
  it('GET / – requires authentication', async () => {
    const client = buildClient();
    const auth = mockAuthClient(); // no token supplied later
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app).get('/api/v1/suppliers/');
    expect(res.status).toBe(401);
  });

  it('GET / – successful list for owner', async () => {
    const client = buildClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .get('/api/v1/suppliers/')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(client.from).toHaveBeenCalledWith('suppliers');
  });

  it('GET / – invalid shop_id UUID returns 400', async () => {
    const client = buildClient();
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .get('/api/v1/suppliers/')
      .query({ shop_id: 'invalid-uuid' })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ---------------------------------------------------------------------
  // Get single supplier tests
  // ---------------------------------------------------------------------
  it('GET /:supplierId – successful fetch', async () => {
    const client = buildClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .get(`/api/v1/suppliers/${supplierId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(supplierId);
  });

  it('GET /:supplierId – invalid UUID returns 400', async () => {
    const client = buildClient();
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .get('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ---------------------------------------------------------------------
  // Create supplier tests
  // ---------------------------------------------------------------------
  it('POST / – owner can create supplier', async () => {
    const client = buildClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const body = { shop_id: shopId, name: 'New Supplier' };
    const res = await request(app)
      .post('/api/v1/suppliers/')
      .set('Authorization', 'Bearer owner-token')
      .send(body);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('New Supplier');
    expect(res.body.data.id).toBe(newSupplierId);
  });

  it('POST / – staff without permission denied (403)', async () => {
    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: { role: 'staff', permissions: { suppliers: { manage: false } } },
    });
    const auth = mockAuthClient({ staffId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const body = { shop_id: shopId, name: 'New Supplier' };
    const res = await request(app)
      .post('/api/v1/suppliers/')
      .set('Authorization', 'Bearer staff-token')
      .send(body);
    expect(res.status).toBe(403);
    const supplierFrom = client.from('suppliers');
    expect(supplierFrom.insert).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------
  // Update supplier tests
  // ---------------------------------------------------------------------
  it('PATCH /:supplierId – successful update by owner', async () => {
    const client = buildClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const body = { name: 'Updated Supplier' };
    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Updated Supplier');
    expect(res.body.data.id).toBe(supplierId);
  });

  it('PATCH /:supplierId – invalid supplier UUID returns 400', async () => {
    const client = buildClient();
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const body = { name: 'Updated' };
    const res = await request(app)
      .patch('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send(body);
    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ---------------------------------------------------------------------
  // Delete (archive) supplier tests
  // ---------------------------------------------------------------------
  it('DELETE /:supplierId – successful archive by owner', async () => {
    const client = buildClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .delete(`/api/v1/suppliers/${supplierId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.is_active).toBe(false);
    expect(res.body.data.id).toBe(supplierId);
  });

  it('DELETE /:supplierId – invalid UUID returns 400', async () => {
    const client = buildClient();
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .delete('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });
});
