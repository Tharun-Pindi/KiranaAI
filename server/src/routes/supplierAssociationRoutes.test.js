// Supplier Association Routes Tests
import { createSupplierRouter } from './supplierRoutes.js';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authenticateUser } from '../middleware/authenticateUser.js';



import express from 'express';
import request from 'supertest';
import { ApiError } from '../errors/ApiError.js';











vi.mock('../services/supplierAssociationService.js', () => ({
  listSupplierProducts: vi.fn(),
  createSupplierProduct: vi.fn(),
  updateSupplierProduct: vi.fn(),
  deleteSupplierProduct: vi.fn(),
}));

import {
  listSupplierProducts,
  createSupplierProduct,
  updateSupplierProduct,
  deleteSupplierProduct,
} from '../services/supplierAssociationService.js';

// Mock authentication client similar to supplierRoutes tests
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

function createApp({ authClient, serviceClient }) {
  const app = express();
  app.use(express.json());
  // router applies authenticateUser per route
  app.use('/api/v1/suppliers', createSupplierRouter({ authClient, serviceClient }));
  // 404 & error handlers mimic server/app.js
  app.use((req, res, next) => {
    next(new ApiError(404, 'not_found', 'Route was not found'));
  });
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({ success: false, error: err.message });
  });
  return app;
}

const ownerId = '550e8400-e29b-41d4-a716-446655440000';
const shopId = '123e4567-e89b-12d3-a456-426614174000';
const supplierId = 'de305d54-75b4-431b-adb2-eb6b9e546014';
const productId = '9c858901-8a57-4791-81fe-4c455b099bc9';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Supplier Association Routes integration', () => {
  it('GET /:supplierId/products – requires authentication', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } }); // serviceClient not used directly in this test
    const auth = mockAuthClient();
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app).get(`/api/v1/suppliers/${supplierId}/products`);
    expect(res.status).toBe(401);
  });

  it('GET /:supplierId/products – validates shop_id UUID', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const res = await request(app)
      .get(`/api/v1/suppliers/${supplierId}/products`)
      .query({ shop_id: 'invalid-uuid' })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(400);
  });

  it('GET /:supplierId/products – successful list', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const listData = [{ id: productId }];
    listSupplierProducts.mockResolvedValueOnce(listData);
    const res = await request(app)
      .get(`/api/v1/suppliers/${supplierId}/products`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(listData);
    expect(listSupplierProducts).toHaveBeenCalledWith(expect.any(Object), shopId, supplierId, 'owner');
  });

  it('POST /:supplierId/products – creates association (201)', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const payload = { shop_id: shopId, product_id: productId, supplier_sku: 'SKU1' };
    const created = { id: 'assoc-id' };
    createSupplierProduct.mockResolvedValueOnce(created);
    const res = await request(app)
      .post(`/api/v1/suppliers/${supplierId}/products`)
      .set('Authorization', 'Bearer owner-token')
      .send(payload);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(created);
    expect(createSupplierProduct).toHaveBeenCalledWith(expect.any(Object), payload, supplierId, 'owner');
  });

  it('PATCH /:supplierId/products/:productId – updates association', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const updates = { supplier_sku: 'NEWSKU' };
    const updated = { id: 'assoc-id' };
    updateSupplierProduct.mockResolvedValueOnce(updated);
    const res = await request(app)
      .patch(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token')
      .send(updates);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(updated);
    expect(updateSupplierProduct).toHaveBeenCalledWith(
      expect.any(Object),
      shopId,
      supplierId,
      productId,
      updates,
      'owner',
    );
  });

  it('DELETE /:supplierId/products/:productId – deletes association', async () => {
    // Mock service client for authorizeSupplierPermission (shop and membership lookups)
function mockServiceClient({ shopResult = { owner_id: 'owner-id' }, membershipResult = null } = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({ data: shopResult, error: null })),
            })),
          })),
        };
      }
      if (table === 'shop_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
              })),
            })),
          })),
        };
      }
      // other tables not needed for these tests
      return {};
    }),
  };
}

const client = mockServiceClient({ shopResult: { owner_id: ownerId } });
    const auth = mockAuthClient({ ownerId });
    const app = createApp({ authClient: auth, serviceClient: client });
    const deleted = { id: productId };
    deleteSupplierProduct.mockResolvedValueOnce(deleted);
    const res = await request(app)
      .delete(`/api/v1/suppliers/${supplierId}/products/${productId}`)
      .query({ shop_id: shopId })
      .set('Authorization', 'Bearer owner-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(deleted);
    expect(deleteSupplierProduct).toHaveBeenCalledWith(
      expect.any(Object),
      shopId,
      supplierId,
      productId,
      'owner',
    );
  });
});
