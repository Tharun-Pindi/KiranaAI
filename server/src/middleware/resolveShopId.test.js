import { describe, expect, it } from 'vitest';
import { resolveShopId } from './resolveShopId.js';
import { ApiError } from '../errors/ApiError.js';

describe('resolveShopId middleware helper', () => {
  const shopA = '11111111-1111-4111-8111-111111111111';
  const shopB = '22222222-2222-4222-8222-222222222222';

  it('rejects requests when shop_id is completely missing', () => {
    const req = { method: 'GET', query: {}, body: {} };
    const { error, shopId } = resolveShopId(req);
    expect(shopId).toBeUndefined();
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.message).toBe('shop_id is required');
  });

  it('accepts shop_id from query for GET requests', () => {
    const req = { method: 'GET', query: { shop_id: shopA } };
    const { error, shopId } = resolveShopId(req);
    expect(error).toBeUndefined();
    expect(shopId).toBe(shopA);
  });

  it('accepts shop_id from body for POST requests', () => {
    const req = { method: 'POST', body: { shop_id: shopA } };
    const { error, shopId } = resolveShopId(req);
    expect(error).toBeUndefined();
    expect(shopId).toBe(shopA);
  });

  it('accepts matching shop_id from both body and query', () => {
    const req = { method: 'POST', query: { shop_id: shopA }, body: { shop_id: shopA } };
    const { error, shopId } = resolveShopId(req);
    expect(error).toBeUndefined();
    expect(shopId).toBe(shopA);
  });

  it('rejects conflicting shop_id in body and query', () => {
    const req = { method: 'GET', query: { shop_id: shopA }, body: { shop_id: shopB } };
    const { error, shopId } = resolveShopId(req);
    expect(shopId).toBeUndefined();
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.message).toBe('Conflicting shop_id provided in request');
  });

  it('rejects conflicting shop_id in body and params', () => {
    const req = { method: 'PATCH', params: { shop_id: shopA }, body: { shop_id: shopB } };
    const { error, shopId } = resolveShopId(req);
    expect(shopId).toBeUndefined();
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.message).toBe('Conflicting shop_id provided in request');
  });

  it('rejects GET request with only body shop_id (no query or params)', () => {
    const req = { method: 'GET', body: { shop_id: shopA } };
    const { error, shopId } = resolveShopId(req);
    expect(shopId).toBeUndefined();
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.message).toBe('shop_id is required in query parameters');
  });

  it('rejects DELETE request with only body shop_id (no query or params)', () => {
    const req = { method: 'DELETE', body: { shop_id: shopA } };
    const { error, shopId } = resolveShopId(req);
    expect(shopId).toBeUndefined();
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.message).toBe('shop_id is required in query parameters');
  });
});
