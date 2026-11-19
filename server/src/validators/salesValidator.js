import { z } from 'zod';

const quantitySchema = z
  .number({ invalid_type_error: 'quantity must be a number' })
  .positive({ message: 'quantity must be positive' })
  .lt(100000000000, { message: 'quantity is too large' })
  .refine(
    (value) => Number.isFinite(value) && Number(value.toFixed(3)) === value,
    { message: 'quantity supports at most 3 decimal places' },
  );

const discountSchema = z
  .number({ invalid_type_error: 'line_discount must be a number' })
  .min(0, { message: 'line_discount must be nonnegative' })
  .lt(1000000000000, { message: 'line_discount is too large' })
  .refine(
    (value) => Number.isFinite(value) && Number(value.toFixed(2)) === value,
    { message: 'line_discount supports at most 2 decimal places' },
  );

const saleItemSchema = z
  .object({
    product_id: z.string().uuid({
      message: 'product_id must be a valid UUID',
    }),
    quantity: quantitySchema,
    line_discount: discountSchema.optional().default(0),
  })
  .strict();

export const saleCreateSchema = z
  .object({
    shop_id: z.string().uuid({
      message: 'shop_id must be a valid UUID',
    }),

    invoice_number: z
      .string()
      .trim()
      .min(1, { message: 'invoice_number is required' })
      .max(120, { message: 'invoice_number cannot exceed 120 characters' }),

    items: z
      .array(saleItemSchema)
      .min(1, { message: 'items must contain at least one item' })
      .refine(
        (items) => {
          const productIds = items.map((item) => item.product_id);
          return new Set(productIds).size === productIds.length;
        },
        {
          message: 'Duplicate product_id in sale items',
          path: ['items'],
        },
      ),

    payment_method: z.enum([
      'cash',
      'upi',
      'card',
      'bank_transfer',
      'other',
    ]),

    payment_status: z.enum(['paid', 'pending']),

    notes: z
      .string()
      .max(1000, {
        message: 'notes cannot exceed 1000 characters',
      })
      .optional()
      .nullable(),

    idempotency_key: z
      .string()
      .trim()
      .min(1, { message: 'idempotency_key is required' })
      .max(120, {
        message: 'idempotency_key cannot exceed 120 characters',
      }),
  })
  .strict();