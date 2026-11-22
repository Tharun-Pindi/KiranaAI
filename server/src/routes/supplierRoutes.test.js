
// Supplier Routes Tests
// Uses Vitest, Supertest, and mocked Supabase client.

import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createSupplierRouter } from './supplierRoutes.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { ApiError } from '../errors/ApiError.js';

// Mock authentication client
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

// Helper to create a mock Supabase client
function createMockClient({
  // Shop lookups
  shopResult,
  shopError,
  membershipResult,
  membershipError,

  // Supplier service behaviours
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

  // Association service behaviours
  associationListResult,
  associationListError,
  associationCreateResult,
  associationCreateError,
  associationUpdateResult,
  associationUpdateError,
  associationDeleteResult,
  associationDeleteError,
} = {}) {
  const client = {
    associationFilters: [],
    associationInsertPayload: null,
    associationMutationFilters: [],
    associationUpdatePayload: null,
    associationUpdateCalled: false,
    associationDeleteCalled: false,

    from: vi.fn((table) => {
      // Shops table – ownership lookup
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => {
                if (shopError) throw shopError;

                return shopResult
                  ? { data: shopResult }
                  : { error: { message: 'not found' } };
              }),
            })),
          })),
        };
      }

      // Shop members table – staff membership lookup
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => {
                  if (membershipError) throw membershipError;

                  return membershipResult
                    ? { data: membershipResult }
                    : { error: { message: 'not found' } };
                }),
              })),
            })),
          })),
        };
      }

      // Product-supplier association operations
      if (table === 'product_suppliers') {
        return {
          // LIST
          select: vi.fn(() => {
            const query = {
              eq: vi.fn((column, value) => {
                client.associationFilters.push([column, value]);
                return query;
              }),

              then: (resolve, reject) =>
                Promise.resolve({
                  data: associationListResult,
                  error: associationListError,
                }).then(resolve, reject),
            };

            return query;
          }),

          // CREATE
          insert: vi.fn((payload) => {
            client.associationInsertPayload = payload;

            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: associationCreateResult,
                  error: associationCreateError,
                })),
              })),
            };
          }),

          // UPDATE
          update: vi.fn((payload) => {
            client.associationUpdatePayload = payload;
            client.associationUpdateCalled = true;

            const query = {
              eq: vi.fn((column, value) => {
                client.associationMutationFilters.push([column, value]);
                return query;
              }),

              select: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: associationUpdateResult,
                  error: associationUpdateError,
                })),
              })),
            };

            return query;
          }),

          // DELETE
          delete: vi.fn(() => {
            client.associationDeleteCalled = true;

            const query = {
              eq: vi.fn((column, value) => {
                client.associationMutationFilters.push([column, value]);
                return query;
              }),

              select: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: associationDeleteResult,
                  error: associationDeleteError,
                })),
              })),
            };

            return query;
          }),
        };
      }

      // Suppliers table – CRUD operations
      if (table === 'suppliers') {
        return {
          // LIST and GET SINGLE
          select: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),

              order: vi.fn(() => query),

              single: vi.fn(async () => ({
                data: getResult,
                error: getError,
              })),

              maybeSingle: vi.fn(async () => ({
                data: getResult,
                error: getError,
              })),

              then: (resolve, reject) =>
                Promise.resolve({
                  data: listResult,
                  error: listError,
                }).then(resolve, reject),
            };

            return query;
          }),

          // CREATE
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => ({
                data: createResult,
                error: createError,
              })),
            })),
          })),

          // UPDATE supplier and ARCHIVE supplier
          update: vi.fn((payload) => {
            const isArchive = payload && payload.is_active === false;

            return {
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () =>
                      isArchive
                        ? { data: archiveResult, error: archiveError }
                        : { data: updateResult, error: updateError }
                    ),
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

  return client;
}

// Helper to create an Express app
function createApp({ authClient, serviceClient }) {
  const app = express();

  app.use(express.json());
  app.use(authenticateUser(authClient));

  app.use(
    '/api/v1/suppliers',
    createSupplierRouter({ authClient, serviceClient })
  );

  // 404 handler
  app.use((req, res, next) => {
    next(new ApiError(404, 'not_found', 'Route was not found'));
  });

  // Generic error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({
      success: false,
      error: err.code ? { code: err.code, message: err.message } : err.message,
    });
  });

  return app;
}

describe('Supplier Routes integration', () => {
  // Valid UUID v4 values
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const staffId = '22222222-2222-4222-8222-222222222222';
  const shopId = '33333333-3333-4333-8333-333333333333';
  const supplierId = '44444444-4444-4444-8444-444444444444';
  const newSupplierId = '55555555-5555-4555-8555-555555555555';

  const buildClient = (overrides = {}) => {
    const defaults = {
      shopResult: { owner_id: ownerId },
      membershipResult: null,

      listResult: [
        { id: supplierId, name: 'Supplier A' },
      ],

      getResult: {
        id: supplierId,
        name: 'Supplier A',
      },

      createResult: {
        id: newSupplierId,
        name: 'New Supplier',
      },

      updateResult: {
        id: supplierId,
        name: 'Updated Supplier',
      },

      archiveResult: {
        id: supplierId,
        is_active: false,
      },
    };

    return createMockClient({ ...defaults, ...overrides });
  };

  // ------------------------------------------------------------
  // Authentication / Authorization tests
  // ------------------------------------------------------------

  it('GET / – requires authentication', async () => {
    const client = buildClient();
    const auth = mockAuthClient();
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app).get('/api/v1/suppliers/');

    expect(res.status).toBe(401);
  });

  it('GET / – successful list for owner', async () => {
    const client = buildClient({
      shopResult: { owner_id: ownerId },
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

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

    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app)
      .get('/api/v1/suppliers/')
      .query({ shop_id: 'invalid-uuid' })
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(400);
  });

  // ------------------------------------------------------------
  // Get single supplier tests
  // ------------------------------------------------------------

  it('GET /:supplierId – successful fetch', async () => {
    const client = buildClient({
      shopResult: { owner_id: ownerId },
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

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

    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app)
      .get('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ------------------------------------------------------------
  // Create supplier tests
  // ------------------------------------------------------------

  it('POST / – owner can create supplier', async () => {
    const client = buildClient({
      shopResult: { owner_id: ownerId },
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const body = {
      shop_id: shopId,
      name: 'New Supplier',
    };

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
      membershipResult: {
        role: 'staff',
        permissions: {
          suppliers: { manage: false },
        },
      },
    });

    const auth = mockAuthClient({ staffId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const body = {
      shop_id: shopId,
      name: 'New Supplier',
    };

    const res = await request(app)
      .post('/api/v1/suppliers/')
      .set('Authorization', 'Bearer staff-token')
      .send(body);

    expect(res.status).toBe(403);

    // Authorization must prevent the supplier insert.
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ------------------------------------------------------------
  // Update supplier tests
  // ------------------------------------------------------------

  it('PATCH /:supplierId – successful update by owner', async () => {
    const client = buildClient({
      shopResult: { owner_id: ownerId },
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const body = {
      name: 'Updated Supplier',
    };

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

    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const body = {
      name: 'Updated',
    };

    const res = await request(app)
      .patch('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send(body);

    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ------------------------------------------------------------
  // Delete (archive) supplier tests
  // ------------------------------------------------------------

  it('DELETE /:supplierId – successful archive by owner', async () => {
    const client = buildClient({
      shopResult: { owner_id: ownerId },
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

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

    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app)
      .delete('/api/v1/suppliers/invalid-uuid')
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalledWith('suppliers');
  });

  // ------------------------------------------------------------
  // Supplier-Product Association tests
  // ------------------------------------------------------------

  it('GET /:supplierId/products – owner can list associated products', async () => {
    const associationId = '77777777-7777-4777-8777-777777777777';
    const productId = '66666666-6666-4666-8666-666666666666';

    const association = {
      id: associationId,
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
      is_preferred: false,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationListResult: [association],
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app)
      .get(`/api/v1/suppliers/${supplierId}/products`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([association]);
    expect(client.from).toHaveBeenCalledWith('product_suppliers');

    // Verify tenant and supplier filters are both applied.
    expect(client.associationFilters).toEqual([
      ['shop_id', shopId],
      ['supplier_id', supplierId],
    ]);
  });

  it('POST /:supplierId/products – owner can create association', async () => {
    const associationId = '77777777-7777-4777-8777-777777777777';
    const productId = '66666666-6666-4666-8666-666666666666';

    const association = {
      id: associationId,
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
      is_preferred: false,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationCreateResult: association,
    });

    const auth = mockAuthClient({ ownerId });
    const app = createApp({
      authClient: auth,
      serviceClient: client,
    });

    const res = await request(app)
      .post(`/api/v1/suppliers/${supplierId}/products`)
      .set('Authorization', 'Bearer owner-token')
      .send({
        shop_id: shopId,
        product_id: productId,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(association);
    expect(client.from).toHaveBeenCalledWith('product_suppliers');

    // Verify the association is inserted with the correct tenant and IDs.
    expect(client.associationInsertPayload).toEqual(
      expect.objectContaining({
        shop_id: shopId,
        supplier_id: supplierId,
        product_id: productId,
      })
    );
  });

  it('PATCH /:supplierId/products/:productId – owner can update association with all tenant filters', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const association = {
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
      is_preferred: true,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationUpdateResult: association,
    });

    const app = createApp({
      authClient: mockAuthClient({ ownerId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send({ is_preferred: true });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(association);
    expect(client.associationUpdateCalled).toBe(true);
    expect(client.associationUpdatePayload).toEqual({ is_preferred: true });
    expect(client.associationMutationFilters).toEqual([
      ['shop_id', shopId],
      ['supplier_id', supplierId],
      ['product_id', productId],
    ]);
  });

  it('DELETE /:supplierId/products/:productId – owner can delete association with all tenant filters', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const association = {
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationDeleteResult: association,
    });

    const app = createApp({
      authClient: mockAuthClient({ ownerId }),
      serviceClient: client,
    });

    const res = await request(app)
      .delete(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(association);
    expect(client.associationDeleteCalled).toBe(true);
    expect(client.associationMutationFilters).toEqual([
      ['shop_id', shopId],
      ['supplier_id', supplierId],
      ['product_id', productId],
    ]);
  });

  it('PATCH association – staff with suppliers.manage permission can update', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
      associationUpdateResult: {
        shop_id: shopId,
        supplier_id: supplierId,
        product_id: productId,
        is_preferred: true,
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token')
      .send({ is_preferred: true });

    expect(res.status).toBe(200);
    expect(client.associationUpdateCalled).toBe(true);
  });

  it('DELETE association – staff with suppliers.manage permission can delete', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
      associationDeleteResult: {
        shop_id: shopId,
        supplier_id: supplierId,
        product_id: productId,
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .delete(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token');

    expect(res.status).toBe(200);
    expect(client.associationDeleteCalled).toBe(true);
  });

  it('PATCH association – staff without suppliers.manage permission is denied', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: false } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token')
      .send({ is_preferred: true });

    expect(res.status).toBe(403);
    expect(client.associationUpdateCalled).toBe(false);
    expect(client.from).not.toHaveBeenCalledWith('product_suppliers');
  });

  it('DELETE association – staff without suppliers.manage permission is denied', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: false } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .delete(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token');

    expect(res.status).toBe(403);
    expect(client.associationDeleteCalled).toBe(false);
    expect(client.from).not.toHaveBeenCalledWith('product_suppliers');
  });

  it('POST association – staff cannot set last_purchase_cost during creation', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .post(`/api/v1/suppliers/${supplierId}/products`)
      .set('Authorization', 'Bearer staff-token')
      .send({
        shop_id: shopId,
        product_id: productId,
        last_purchase_cost: 125.5,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    expect(client.associationInsertPayload).toBeNull();
  });

  it('PATCH association – staff cannot set last_purchase_cost during update', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token')
      .send({
        last_purchase_cost: 99.99,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    expect(client.associationUpdateCalled).toBe(false);
  });

  it('PATCH association – staff cannot overwrite existing last_purchase_cost along with other fields', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token')
      .send({
        supplier_sku: 'NEW-SKU-99',
        last_purchase_cost: 45.0,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    expect(client.associationUpdateCalled).toBe(false);
  });

  it('PATCH association – staff cannot clear last_purchase_cost by sending null', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';

    const client = buildClient({
      shopResult: { owner_id: 'other-owner' },
      membershipResult: {
        role: 'staff',
        permissions: { suppliers: { manage: true } },
      },
    });

    const app = createApp({
      authClient: mockAuthClient({ staffId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer staff-token')
      .send({
        last_purchase_cost: null,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    expect(client.associationUpdateCalled).toBe(false);
  });

  it('POST association – owner can set last_purchase_cost during creation', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';
    const association = {
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
      last_purchase_cost: 88.5,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationCreateResult: association,
    });

    const app = createApp({
      authClient: mockAuthClient({ ownerId }),
      serviceClient: client,
    });

    const res = await request(app)
      .post(`/api/v1/suppliers/${supplierId}/products`)
      .set('Authorization', 'Bearer owner-token')
      .send({
        shop_id: shopId,
        product_id: productId,
        last_purchase_cost: 88.5,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(association);
    expect(client.associationInsertPayload).toEqual(
      expect.objectContaining({
        shop_id: shopId,
        supplier_id: supplierId,
        product_id: productId,
        last_purchase_cost: 88.5,
      }),
    );
  });

  it('PATCH association – owner can update last_purchase_cost', async () => {
    const productId = '66666666-6666-4666-8666-666666666666';
    const association = {
      supplier_id: supplierId,
      product_id: productId,
      shop_id: shopId,
      last_purchase_cost: 95.0,
    };

    const client = buildClient({
      shopResult: { owner_id: ownerId },
      associationUpdateResult: association,
    });

    const app = createApp({
      authClient: mockAuthClient({ ownerId }),
      serviceClient: client,
    });

    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send({
        last_purchase_cost: 95.0,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(association);
    expect(client.associationUpdateCalled).toBe(true);
    expect(client.associationUpdatePayload).toEqual({ last_purchase_cost: 95.0 });
  });
});
