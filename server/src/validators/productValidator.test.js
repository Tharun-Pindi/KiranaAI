import { describe, expect, test } from 'vitest';


import { productSchema, productUpdateSchema } from './productValidator.js';

// ---------- Creation schema tests ----------
describe('productSchema (creation)', () => {
  // 1. Minimal valid payload – purchase_cost is optional and should be undefined when omitted
  test('accepts minimal valid payload with defaults', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Test Product',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data;
      expect(data.unit).toBe('piece');
      expect(data.selling_price).toBe(0);
      // purchase_cost is optional and should be undefined when omitted
      expect(data.purchase_cost).toBeUndefined();
      expect(data.min_stock_level).toBe(0);
    }
  });

  // 2. When a valid purchase_cost is supplied it must be preserved
  test('preserves supplied purchase_cost', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Test Product',
      purchase_cost: 12.34,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data;
      expect(data.purchase_cost).toBe(12.34);
    }
  });

  // 3. Validation failures – price decimal places
  test('rejects price with too many decimals', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Prod',
      selling_price: 1.123,
    });
    expect(result.success).toBe(false);
  });

  // 4. Validation failures – price exceeds max
  test('rejects price exceeding max value', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Prod',
      selling_price: 10000000000,
    });
    expect(result.success).toBe(false);
  });

  // 5. Validation failures – stock level too many decimals
  test('rejects stock level with too many decimals', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Prod',
      min_stock_level: 1.1234,
    });
    expect(result.success).toBe(false);
  });

  // 6. Validation failures – stock level exceeds max
  test('rejects stock level exceeding max', () => {
    const result = productSchema.safeParse({
      shop_id: '11111111-1111-4111-8111-111111111111',
      name: 'Prod',
      min_stock_level: 100000000000,
    });
    expect(result.success).toBe(false);
  });
});

// ---------- Update schema tests ----------
describe('productUpdateSchema', () => {
  test('rejects empty object', () => {
    const result = productUpdateSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  test('does not allow is_active field', () => {
    const result = productUpdateSchema.safeParse({
      is_active: true,
    });
    expect(result.success).toBe(false);
  });

  test('accepts valid partial update', () => {
    const result = productUpdateSchema.safeParse({
      name: 'New Name',
    });
    expect(result.success).toBe(true);
  });
});
