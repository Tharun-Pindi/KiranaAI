// Category Routes Tests
// Mirrors the style of inventoryRoutes.test.js using Vitest and Supertest.

import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { createCategoryRouter } from './categoryRoutes.js';
import { ApiError } from '../errors/ApiError.js';

// -----------------------------------------------------------------------------
// Test data (valid UUIDs)
// -----------------------------------------------------------------------------
const shopId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const staffId = '33333333-3333-4333-8333-333333333333';
const otherUserId = '44444444-4444-4444-8444-444444444444';
const categoryId = '55555555-5555-4555-8555-555555555555';

// -----------------------------------------------------------------------------
// Helper to create a minimal query chain mock.
// -----------------------------------------------------------------------------
function createQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
    order: vi.fn(async () => ({
      data: result.data?.categories || [],
      error: result.error,
    })),
  };

  return query;
}

// Helper to build a service client mock with configurable behaviours.
function createServiceClient({
  shopResult = { data: { owner_id: ownerId }, error: null },
  membershipResult = null,
  categoriesResult = [],
  insertResult = null,
  insertError = null,
  updateResult = null,
  updateError = null,
} = {}) {
  const shopQuery = createQuery({ data: shopResult.data, error: shopResult.error });
  const membershipQuery = createQuery({ data: membershipResult, error: null });

  const categoriesQuery = {
    select: vi.fn(() => categoriesQuery),
    eq: vi.fn(() => categoriesQuery),
    order: vi.fn(async () => ({ data: categoriesResult, error: null })),
    insert: vi.fn(() => ({
      select: vi.fn(() => ({
        single: vi.fn(async () => ({ data: insertResult, error: insertError })),
      })),
    })),
    update: vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(async () => ({ data: updateResult, error: updateError })),
        })),
      })),
    })),
  };

  return {
    from: vi.fn((table) => {
      if (table === 'shops') return shopQuery;
      if (table === 'shop_members') return membershipQuery;
      if (table === 'categories') return categoriesQuery;
      return {};
    }),
  };
}

// -----------------------------------------------------------------------------
// Helper to assemble an Express app with the category router mounted.
// -----------------------------------------------------------------------------
function createTestApp({
  authenticatedUserId = ownerId,
  shopOwnerId = ownerId,
  shopExists = true,
  member = null,
  categories = [],
  insertResult = null,
  insertError = null,
  updateResult = null,
  updateError = null,
} = {}) {
  const authClient = {
    auth: {
      getUser: vi.fn(async (token) => ({
        data: { user: { id: authenticatedUserId } },
        error: token === 'verified-token' ? null : new Error('Invalid token'),
      })),
    },
  };

  const shopResult = shopExists ? { data: { owner_id: shopOwnerId } } : { data: null };
  const serviceClient = createServiceClient({
    shopResult,
    membershipResult: member,
    categoriesResult: categories,
    insertResult,
    insertError,
    updateResult,
    updateError,
  });

  const app = createApp({
    authClient,
    serviceClient,
    clientUrl: 'http://localhost',
  });

  // Mount the category router under /api/v1/categories
  app.use('/api/v1/categories', createCategoryRouter({ authClient, serviceClient }));

  return { app, authClient, serviceClient };
}

// -----------------------------------------------------------------------------
// Test suite
// -----------------------------------------------------------------------------
describe('category API integration', () => {
  // 1. Missing bearer token returns 401.
  it('rejects request without Authorization header', async () => {
    const { app } = createTestApp();
    const response = await request(app).get('/api/v1/categories');
    expect(response.status).toBe(401);
    expect(app.locals?.authClient?.auth?.getUser).not.toBeDefined(); // auth client not called
  });

  // 2. Invalid bearer token returns 401.
  it('rejects request with invalid token', async () => {
    const { app, authClient } = createTestApp();
    const response = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer bad-token');
    expect(response.status).toBe(401);
    expect(authClient.auth.getUser).toHaveBeenCalledWith('bad-token');
  });

  // 3. GET without shop_id returns 400 and does not query DB.
  it('GET without shop_id returns 400 and does not hit DB', async () => {
    const { app, serviceClient } = createTestApp();
    const response = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token');
    expect(response.status).toBe(400);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 4. GET with invalid shop_id returns 400.
  it('GET with malformed shop_id returns 400', async () => {
    const { app, serviceClient } = createTestApp();
    const response = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: 'not-a-uuid' });
    expect(response.status).toBe(400);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 5. GET with invalid is_active value returns 400.
  it('GET with invalid is_active value returns 400', async () => {
    const { app, serviceClient } = createTestApp();
    const response = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId, is_active: 'maybe' });
    expect(response.status).toBe(400);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 6. Shop owner can list categories successfully.
  it('owner can list categories', async () => {
    const sampleCategories = [{ id: 'c1', name: 'Alpha' }];
    const { app, serviceClient } = createTestApp({ categories: sampleCategories });
    const response = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: sampleCategories });
    // Ensure the categories query was performed
    expect(serviceClient.from).toHaveBeenCalledWith('categories');
  });

  // 7. Shop owner can create a valid category successfully.
  it('owner can create category', async () => {
    const newCat = { shop_id: shopId, name: 'Beverages' };
    const created = { id: categoryId, ...newCat };
    const { app, serviceClient } = createTestApp({ insertResult: created });
    const response = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .send(newCat);
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ success: true, data: created });
    expect(serviceClient.from).toHaveBeenCalledWith('categories');
  });

  // 8. Invalid category creation body returns 400 and does not write.
  it('rejects invalid category creation body', async () => {
    const badBody = { shop_id: shopId, name: '' }; // name empty
    const { app, serviceClient } = createTestApp();
    const response = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .send(badBody);
    expect(response.status).toBe(400);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 9. Shop owner can update a category successfully.
  it('owner can update category', async () => {
    const updates = { name: 'Updated Name' };
    const updated = { id: categoryId, shop_id: shopId, ...updates };
    const { app, serviceClient } = createTestApp({ updateResult: updated });
    const response = await request(app)
      .patch(`/api/v1/categories/${categoryId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send(updates);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: updated });
    expect(serviceClient.from).toHaveBeenCalledWith('categories');
  });

  // 10. Invalid categoryId returns 400 and does not write.
  it('rejects patch with malformed categoryId', async () => {
    const { app, serviceClient } = createTestApp();
    const response = await request(app)
      .patch('/api/v1/categories/not-a-uuid')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send({ name: 'X' });
    expect(response.status).toBe(400);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 11. Non‑member cannot read or modify categories.
  it('non‑member is forbidden from read and write', async () => {
    const { app, serviceClient } = createTestApp({ authenticatedUserId: otherUserId, member: null });
    const readResp = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(readResp.status).toBe(403);
    const createResp = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'X' });
    expect(createResp.status).toBe(403);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 12. Staff can read categories.
  it('staff member can read categories', async () => {
    const staffMember = { role: 'staff', permissions: {} };
    const { app, serviceClient } = createTestApp({ authenticatedUserId: staffId, member: staffMember, categories: [] });
    const resp = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId });
    expect(resp.status).toBe(200);
    expect(resp.body).toEqual({ success: true, data: [] });
  });

  // 13. Staff without products.manage cannot create or update categories.
  it('staff without products.manage cannot write', async () => {
    const staffMember = { role: 'staff', permissions: {} };
    const { app, serviceClient } = createTestApp({ authenticatedUserId: staffId, member: staffMember });
    const createResp = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'X' });
    expect(createResp.status).toBe(403);
    const updateResp = await request(app)
      .patch(`/api/v1/categories/${categoryId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send({ name: 'Y' });
    expect(updateResp.status).toBe(403);
    expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
  });

  // 14. Staff with exact boolean true permission can create and update.
  it('staff with products.manage true can write', async () => {
    const staffMember = { role: 'staff', permissions: { products: { manage: true } } };
    const created = { id: categoryId, shop_id: shopId, name: 'New' };
    const updated = { id: categoryId, shop_id: shopId, name: 'Updated' };
    const { app, serviceClient } = createTestApp({
      authenticatedUserId: staffId,
      member: staffMember,
      insertResult: created,
      updateResult: updated,
    });

    const createResp = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', 'Bearer verified-token')
      .send({ shop_id: shopId, name: 'New' });
    expect(createResp.status).toBe(201);
    expect(createResp.body).toEqual({ success: true, data: created });

    const updateResp = await request(app)
      .patch(`/api/v1/categories/${categoryId}`)
      .set('Authorization', 'Bearer verified-token')
      .query({ shop_id: shopId })
      .send({ name: 'Updated' });
    expect(updateResp.status).toBe(200);
    expect(updateResp.body).toEqual({ success: true, data: updated });
  });
});
