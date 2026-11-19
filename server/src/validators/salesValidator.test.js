import { describe, expect, it } from 'vitest';
import { saleCreateSchema } from './salesValidator.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const productId = 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f';
const secondProductId = 'a1111111-1111-4111-8111-111111111111';

const validPayload = {
  shop_id: shopId,
  invoice_number: 'INV-2026-001',
  items: [
    {
      product_id: productId,
      quantity: 2,
      line_discount: 5,
    },
  ],
  payment_method: 'cash',
  payment_status: 'paid',
  idempotency_key: 'sale-key-001',
};

describe('Sales validator', () => {
  it('accepts a valid sale payload', () => {
    const result = saleCreateSchema.safeParse(validPayload);

    expect(result.success).toBe(true);
  });

  it('defaults an omitted line discount to zero', () => {
    const payload = {
      ...validPayload,
      items: [{ product_id: productId, quantity: 2 }],
    };

    const result = saleCreateSchema.safeParse(payload);

    expect(result.success).toBe(true);
    expect(result.data.items[0].line_discount).toBe(0);
  });

  it('accepts multiple distinct products', () => {
    const payload = {
      ...validPayload,
      items: [
        { product_id: productId, quantity: 2 },
        { product_id: secondProductId, quantity: 3 },
      ],
    };

    expect(saleCreateSchema.safeParse(payload).success).toBe(true);
  });

  it('rejects an empty items array', () => {
    expect(
      saleCreateSchema.safeParse({
        ...validPayload,
        items: [],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate product IDs', () => {
    const payload = {
      ...validPayload,
      items: [
        { product_id: productId, quantity: 2 },
        { product_id: productId, quantity: 3 },
      ],
    };

    expect(saleCreateSchema.safeParse(payload).success).toBe(false);
  });

  it('rejects zero and negative quantities', () => {
    for (const quantity of [0, -1]) {
      const result = saleCreateSchema.safeParse({
        ...validPayload,
        items: [{ product_id: productId, quantity }],
      });

      expect(result.success).toBe(false);
    }
  });

  it('rejects quantities with more than three decimal places', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      items: [{ product_id: productId, quantity: 1.2345 }],
    });

    expect(result.success).toBe(false);
  });

  it('rejects negative discounts', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      items: [
        {
          product_id: productId,
          quantity: 2,
          line_discount: -1,
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('rejects discounts with more than two decimal places', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      items: [
        {
          product_id: productId,
          quantity: 2,
          line_discount: 1.234,
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('rejects unsupported payment methods', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      payment_method: 'cheque',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unsupported payment statuses', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      payment_status: 'partially_paid',
    });

    expect(result.success).toBe(false);
  });

  it('rejects tax and other unexpected fields', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      tax: 18,
    });

    expect(result.success).toBe(false);
  });

  it('rejects invalid shop and product UUIDs', () => {
    expect(
      saleCreateSchema.safeParse({
        ...validPayload,
        shop_id: 'invalid',
      }).success,
    ).toBe(false);

    expect(
      saleCreateSchema.safeParse({
        ...validPayload,
        items: [{ product_id: 'invalid', quantity: 1 }],
      }).success,
    ).toBe(false);
  });

  it('rejects a missing idempotency key', () => {
    const { idempotency_key, ...payload } = validPayload;

    expect(saleCreateSchema.safeParse(payload).success).toBe(false);
  });

  it('trims invoice number and idempotency key', () => {
    const result = saleCreateSchema.safeParse({
      ...validPayload,
      invoice_number: '  INV-2026-002  ',
      idempotency_key: '  sale-key-002  ',
    });

    expect(result.success).toBe(true);
    expect(result.data.invoice_number).toBe('INV-2026-002');
    expect(result.data.idempotency_key).toBe('sale-key-002');
  });
});