import { z } from 'zod';

export const purchaseCreateSchema = z
  .object({
    shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
    supplier_id: z.string().uuid({ message: 'supplier_id must be a valid UUID' }),
    purchase_order_number: z
      .string()
      .trim()
      .min(1, { message: 'purchase_order_number is required' })
      .max(60, { message: 'purchase_order_number cannot exceed 60 characters' }),
    items: z
      .array(
        z
          .object({
            product_id: z.string().uuid({ message: 'product_id must be a valid UUID' }),
            ordered_quantity: z
              .number({ invalid_type_error: 'ordered_quantity must be a number' })
              .positive({ message: 'ordered_quantity must be positive' })
              .refine(
                (val) => Number.isFinite(val) && Number(val.toFixed(3)) === val,
                { message: 'ordered_quantity supports at most 3 decimal places' },
              ),
            unit_cost: z
              .number({ invalid_type_error: 'unit_cost must be a number' })
              .min(0, { message: 'unit_cost must be nonnegative' })
              .refine(
                (val) => Number.isFinite(val) && Number(val.toFixed(2)) === val,
                { message: 'unit_cost supports at most 2 decimal places' },
              )
              .nullable()
              .optional(),
            line_total: z.any().optional(),
          })
          .strict(),
      )
      .min(1, { message: 'items must contain at least one item' }),
    notes: z
      .string()
      .max(1000, { message: 'notes cannot exceed 1000 characters' })
      .optional()
      .nullable(),
  })
  .strict();

export const purchaseReceiveSchema = z
  .object({
    shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
    idempotency_key: z
      .string()
      .trim()
      .min(1, { message: 'idempotency_key is required' })
      .max(120, { message: 'idempotency_key cannot exceed 120 characters' }),
    items: z
      .array(
        z
          .object({
            purchase_item_id: z
              .string()
              .uuid({ message: 'purchase_item_id must be a valid UUID' }),
            quantity_received: z
              .number({ invalid_type_error: 'quantity_received must be a number' })
              .positive({ message: 'quantity_received must be positive' })
              .refine(
                (val) => Number.isFinite(val) && Number(val.toFixed(3)) === val,
                { message: 'quantity_received supports at most 3 decimal places' },
              ),
            product_batch_id: z.string().uuid().optional().nullable(),
            batch_reference: z
              .string()
              .trim()
              .min(1)
              .max(120)
              .optional()
              .nullable(),
            manufactured_on: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'manufactured_on must be YYYY-MM-DD' })
              .optional()
              .nullable(),
            expires_on: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'expires_on must be YYYY-MM-DD' })
              .optional()
              .nullable(),
          })
          .strict()
          .refine(
            (item) => {
              if (item.manufactured_on && item.expires_on) {
                return new Date(item.manufactured_on) <= new Date(item.expires_on);
              }
              return true;
            },
            {
              message: 'manufactured_on cannot be later than expires_on',
              path: ['manufactured_on'],
            },
          ),
      )
      .min(1, { message: 'items must contain at least one item' })
      .refine(
        (items) => {
          const ids = items.map((i) => i.purchase_item_id);
          return new Set(ids).size === ids.length;
        },
        {
          message: 'Duplicate purchase_item_id in receive items',
          path: ['items'],
        },
      ),
    notes: z
      .string()
      .max(1000, { message: 'notes cannot exceed 1000 characters' })
      .optional()
      .nullable(),
  })
  .strict();
