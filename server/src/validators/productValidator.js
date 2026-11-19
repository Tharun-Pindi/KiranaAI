import { z } from 'zod';

// Helper for numeric validation matching PostgreSQL numeric(12,2) constraints
const priceSchema = z
  .number({ invalid_type_error: 'must be a number' })
  .min(0, { message: 'must be non‑negative' })
  .max(9999999999.99, { message: 'must not exceed 9999999999.99' })
  .refine((val) => Number(val.toFixed(2)) === val, {
    message: 'must have at most 2 decimal places',
  });

// Helper for numeric validation matching numeric(14,3) constraints
const stockLevelSchema = z
  .number({ invalid_type_error: 'must be a number' })
  .min(0, { message: 'must be non‑negative' })
  .max(99999999999.999, { message: 'must not exceed 99999999999.999' })
  .refine((val) => Number(val.toFixed(3)) === val, {
    message: 'must have at most 3 decimal places',
  });

// Creation schema – matches migration 002 exactly (no is_active, use is_archived defaults via DB)
export const productSchema = z
  .object({
    shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
    category_id: z.string().uuid().nullable().optional(), // allow clearing
    name: z
      .string({ required_error: 'Product name is required' })
      .trim()
      .min(1, { message: 'Product name must not be empty' })
      .max(200, { message: 'Product name cannot exceed 200 characters' }),
    description: z.string().trim().max(1000).nullable().optional(),
    sku: z.string().trim().max(100).nullable().optional(),
    barcode: z.string().trim().max(100).nullable().optional(),
    unit: z
      .string()
      .trim()
      .min(1, { message: 'unit must not be empty' })
      .max(40, { message: 'unit cannot exceed 40 characters' })
      .default('piece'),
    selling_price: priceSchema.default(0),
    purchase_cost: priceSchema.default(0),
    min_stock_level: stockLevelSchema.default(0),
    image_url: z.string().url().nullable().optional(),
  })
  .strict();

// Update schema – cannot include shop_id, is_archived or archived_at; must contain at least one field
export const productUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    sku: z.string().trim().max(100).nullable().optional(),
    barcode: z.string().trim().max(100).nullable().optional(),
    category_id: z.string().uuid().nullable().optional(), // allow clearing
    unit: z.string().trim().min(1).max(40).optional(),
    selling_price: priceSchema.optional(),
    purchase_cost: priceSchema.optional(),
    min_stock_level: stockLevelSchema.optional(),
    image_url: z.string().url().nullable().optional(),

  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update',
  });
