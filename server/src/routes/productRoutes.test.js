// Product Routes Tests
// Mirrors the style of categoryRoutes.test.js using Vitest and Supertest.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createProductRouter } from './productRoutes.js';
import * as productService from '../services/productService.js';
import { ApiError } from '../errors/ApiError.js';
import express from 'express';
import { errorHandler } from '../middleware/errorHandler.js';

const shopId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const staffId = '33333333-3333-4333-8333-333333333333';
const otherUserId = '44444444-4444-4444-8444-444444444444';
const productId = '55555555-5555-4555-8555-555555555555';

// -----------------------------------------------------------------------------
// Helper to build a test app with the product router mounted
// -----------------------------------------------------------------------------
function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member = null,
} = {}) {
  const authClient = {
    auth: {
      getUser: vi.fn(async (token) => ({
        data: { user: { id: authenticatedUserId } },
        error: token === 'verified-token' ? null : new Error('Invalid token'),
      })),
    },
  };

  // Mock Supabase client used by authorizeCatalogPermission middleware
  const shopResult = shopExists ? { data: { owner_id: shopOwnerId }, error: null } : { data: null };
  const membershipResult = member;

  const mockClient = {
    from: vi.fn((table) => {
      if (table === 'shops') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => shopResult) })),
          })),
        };
      }
      if (table === 'shop_members') {
        const query = {
          select: vi.fn(() => query),
          eq: vi.fn(() => query),
          maybeSingle: vi.fn(async () => ({ data: membershipResult, error: null })),
        };
        return query;
      }
      // For product routes we don't use the client directly; service functions are spied.
      return {};
    }),
  };

  // Build isolated Express app for testing
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  // Mount product router
  app.use('/api/v1/products', createProductRouter({ authClient, serviceClient: mockClient }));
  // Catch‑all 404 handler
  app.use((req, res, next) => next(new ApiError(404, 'not_found', 'Route was not found')));
  // Global error handler
  app.use(errorHandler);

  return { app, authClient, mockClient };
}

// -----------------------------------------------------------------------------
// Test suite for product routes
// -----------------------------------------------------------------------------
describe('product API integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Spy on service functions for call tracking
    vi.spyOn(productService, 'createProduct');
    vi.spyOn(productService, 'updateProduct');
    vi.spyOn(productService, 'archiveProduct');
    vi.spyOn(productService, 'getProducts');
  });

  // 1. Missing bearer token returns 401.
  it('rejects request without Authorization header', async () => {
    const { app } = createTestApp();
    const response = await request(app).get('/api/v1/products');
    expect(response.status).toBe(401);
  });

  // 2. Invalid bearer token returns 401.
  it('rejects request with invalid token', async () => {
    const { app, authClient } = createTestApp();
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer bad-token');
    expect(response.status).toBe(401);
    expect(authClient.auth.getUser).toHaveBeenCalledWith('bad-token');
  });

  // 3. GET without shop_id returns 400.
  it('GET without shop_id returns 400', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer verified-token');
    expect(response.status).toBe(400);
  });

  // 4. GET with invalid shop_id returns 400.
  it('GET with malformed shop_id returns 400', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: 'not-a-uuid' });
    expect(response.status).toBe(400);
  });

  // 5. Owner can list products successfully.
  it('owner can list products', async () => {
    const sampleProducts = [{ id: 'p1', name: 'Alpha' }];
    vi.spyOn(productService, 'getProducts').mockResolvedValue(sampleProducts);
    const { app } = createTestApp();
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: sampleProducts });
    expect(productService.getProducts).toHaveBeenCalledWith(expect.any(Object), shopId, {}, 'owner');
  });

  // 6. Owner can create a product.
  it('owner can create product', async () => {
    const newProd = { shop_id: shopId, name: 'Banana' };
    const created = { id: productId, ...newProd };
    vi.spyOn(productService, 'createProduct').mockResolvedValue(created);
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send(newProd);
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ success: true, data: created });
    expect(productService.createProduct).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining(newProd), 'owner');
  });

  // New test: Owner can create product with purchase_cost
  it('owner can create product with purchase_cost', async () => {
    const newProd = { shop_id: shopId, name: 'Apple', purchase_cost: 5.67 };
    const created = { id: productId, ...newProd };
    vi.spyOn(productService, 'createProduct').mockResolvedValue(created);
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send(newProd);
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ success: true, data: created });
    expect(productService.createProduct).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining(newProd), 'owner');
  });

  // 7. Invalid product creation body returns 400.
  it('rejects invalid product creation body', async () => {
    const badBody = { shop_id: shopId, name: '' }; // name empty fails validator
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send(badBody);
    expect(response.status).toBe(400);
    expect(productService.createProduct).not.toHaveBeenCalled();
  });

  // New test: Staff POST with purchase_cost forbidden
  it('staff POST with purchase_cost receives 403 and service not called', async () => {
    const staffMember = { role: 'staff', permissions: { products: { manage: true } } };
    const { app } = createTestApp({ authenticatedUserId: staffId, member: staffMember });
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'X', purchase_cost: 9.99 });
    expect(response.status).toBe(403);
    expect(productService.createProduct).not.toHaveBeenCalled();
  });

  // 8. Owner can update a product.
  it('owner can update product', async () => {
    const updates = { name: 'Updated' };
    const updated = { id: productId, shop_id: shopId, ...updates };
    vi.spyOn(productService, 'updateProduct').mockResolvedValue(updated);
    const { app } = createTestApp();
    const response = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send(updates);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: updated });
    expect(productService.updateProduct).toHaveBeenCalledWith(expect.any(Object), shopId, productId, updates, 'owner');
  });

  // New test: Owner can update purchase_cost
  it('owner can update purchase_cost', async () => {
    const updates = { purchase_cost: 8.88 };
    const updated = { id: productId, shop_id: shopId, ...updates };
    vi.spyOn(productService, 'updateProduct').mockResolvedValue(updated);
    const { app } = createTestApp();
    const response = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send(updates);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: updated });
    expect(productService.updateProduct).toHaveBeenCalledWith(expect.any(Object), shopId, productId, { ...updates, purchase_cost_configured: true }, 'owner');
  });

  // New test: Staff PATCH with purchase_cost forbidden
  it('staff PATCH with purchase_cost receives 403 and service not called', async () => {
    const staffMember = { role: 'staff', permissions: { products: { manage: true } } };
    const { app } = createTestApp({ authenticatedUserId: staffId, member: staffMember });
    const response = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send({ purchase_cost: 12.34 });
    expect(response.status).toBe(403);
    expect(productService.updateProduct).not.toHaveBeenCalled();
  });

  // 9. Invalid productId on PATCH returns 400.
  it('rejects patch with malformed productId', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .patch('/api/v1/products/not-a-uuid')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send({ name: 'X' });
    expect(response.status).toBe(400);
    expect(productService.updateProduct).not.toHaveBeenCalled();
  });

  // 10. Owner can archive a product.
  it('owner can archive product', async () => {
    const archived = { id: productId, is_archived: true, archived_at: '2024-01-01T00:00:00.000Z' };
    vi.spyOn(productService, 'archiveProduct').mockResolvedValue(archived);
    const { app } = createTestApp();
    const response = await request(app)
      .patch(`/api/v1/products/${productId}/archive`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: archived });
    expect(productService.archiveProduct).toHaveBeenCalledWith(expect.any(Object), shopId, productId, 'owner');
  });

  // 11. Staff without products.manage cannot create.
  it('staff without manage permission cannot create', async () => {
    const staffMember = { role: 'staff', permissions: {} };
    const { app } = createTestApp({ authenticatedUserId: staffId, member: staffMember });
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'X' });
    expect(response.status).toBe(403);
    expect(productService.createProduct).not.toHaveBeenCalled();
  });

  // 12. Staff with products.manage can create.
  it('staff with manage permission can create', async () => {
    const staffMember = { role: 'staff', permissions: { products: { manage: true } } };
    const created = { id: productId, shop_id: shopId, name: 'X' };
    vi.spyOn(productService, 'createProduct').mockResolvedValue(created);
    const { app } = createTestApp({ authenticatedUserId: staffId, member: staffMember });
    const response = await request(app)
      .post('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'X' });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ success: true, data: created });
    expect(productService.createProduct).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ shop_id: shopId, name: 'X' }), 'staff');
  });

  // 13. Cross‑shop access denied.
  it('cannot access products of another shop', async () => {
    const otherShopId = '99999999-9999-4999-8499-999999999999';
    const { app } = createTestApp({ shopOwnerId: otherUserId }); // owner is different
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: otherShopId });
    expect(response.status).toBe(403);
    expect(productService.getProducts).not.toHaveBeenCalled();
  });

  // 14. Service error returns 500.
  it('service error returns 500', async () => {
    vi.spyOn(productService, 'getProducts').mockRejectedValue(new ApiError(500, 'internal', 'boom'));
    const { app } = createTestApp();
    const response = await request(app)
      .get('/api/v1/products')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(response.status).toBe(500);
  });
});
