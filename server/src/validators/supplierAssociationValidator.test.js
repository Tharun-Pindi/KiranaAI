// Supplier Association Validator Tests
import { describe, it, expect } from 'vitest';
import { supplierAssociationCreateSchema, supplierAssociationUpdateSchema } from './supplierAssociationValidator.js';

const validUuid = '11111111-1111-4111-8111-111111111111';

describe('supplierAssociationCreateSchema', () => {
  it('accepts valid payload', () => {
    const result = supplierAssociationCreateSchema.safeParse({
      shop_id: validUuid,
      product_id: validUuid,
      supplier_sku: 'SKU123',
      last_purchase_cost: 10.5,
      lead_time_days: 5,
      is_preferred: true,
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing shop_id', () => {
    const result = supplierAssociationCreateSchema.safeParse({
      product_id: validUuid,
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid UUIDs', () => {
    const result = supplierAssociationCreateSchema.safeParse({
      shop_id: 'not-a-uuid',
      product_id: validUuid,
    });
    expect(result.success).toBe(false);
  });

  it('rejects negative cost and lead time', () => {
    const result = supplierAssociationCreateSchema.safeParse({
      shop_id: validUuid,
      product_id: validUuid,
      last_purchase_cost: -5,
      lead_time_days: -1,
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown properties', () => {
    const result = supplierAssociationCreateSchema.safeParse({
      shop_id: validUuid,
      product_id: validUuid,
      extra: 'nope',
    });
    expect(result.success).toBe(false);
  });
});

describe('supplierAssociationUpdateSchema', () => {
  it('accepts any subset of mutable fields', () => {
    const result = supplierAssociationUpdateSchema.safeParse({ supplier_sku: 'newsku' });
    expect(result.success).toBe(true);
  });

  it('rejects empty payload', () => {
    const result = supplierAssociationUpdateSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it('rejects negative cost or lead time', () => {
    const result = supplierAssociationUpdateSchema.safeParse({ last_purchase_cost: -1 });
    expect(result.success).toBe(false);
  });

  it('rejects unknown properties', () => {
    const result = supplierAssociationUpdateSchema.safeParse({ unknown: true });
    expect(result.success).toBe(false);
  });
});
