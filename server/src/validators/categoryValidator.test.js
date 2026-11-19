import { describe, expect, test } from 'vitest';
import { categorySchema, categoryUpdateSchema } from './categoryValidator.js';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('categorySchema (creation)', () => {
  test('accepts valid payload with only required fields', () => {
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: 'Beverages',
    });
    expect(result.success).toBe(true);
  });

  test('rejects invalid shop_id UUID', () => {
    const result = categorySchema.safeParse({
      shop_id: 'not-a-uuid',
      name: 'Snacks',
    });
    expect(result.success).toBe(false);
  });

  test('rejects empty category name', () => {
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: '',
    });
    expect(result.success).toBe(false);
  });

  test('rejects name longer than 120 characters', () => {
    const longName = 'a'.repeat(121);
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: longName,
    });
    expect(result.success).toBe(false);
  });

  test('accepts nullable description and color (omitted)', () => {
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: 'Produce',
      description: null,
      color: null,
    });
    expect(result.success).toBe(true);
  });

  test('accepts is_active boolean', () => {
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: 'Dairy',
      is_active: false,
    });
    expect(result.success).toBe(true);
  });

  test('rejects unknown extra fields', () => {
    const result = categorySchema.safeParse({
      shop_id: VALID_UUID,
      name: 'Meat',
      extra: 'field',
    });
    expect(result.success).toBe(false);
  });
});

describe('categoryUpdateSchema (partial update)', () => {
  test('accepts a valid partial update', () => {
    const result = categoryUpdateSchema.safeParse({
      name: 'Fresh Produce',
      description: null,
    });
    expect(result.success).toBe(true);
  });

  test('rejects empty update object', () => {
    const result = categoryUpdateSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  test('rejects shop_id in update', () => {
    const result = categoryUpdateSchema.safeParse({
      shop_id: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });

  test('rejects invalid is_active values', () => {
    const result = categoryUpdateSchema.safeParse({
      is_active: 'yes',
    });
    expect(result.success).toBe(false);
  });
});
