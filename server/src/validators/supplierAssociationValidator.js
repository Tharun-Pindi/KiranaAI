// Supplier‑Product Association Validators
// Uses Zod with strict schemas to enforce request shapes.

import { z } from 'zod';

// Helper for UUID validation – reused in body schemas.
const uuidSchema = z.string().uuid();

/**
 * Schema for creating a product‑supplier association.
 * Required fields: shop_id, product_id (both UUIDs).
 * Optional fields: supplier_sku (string), last_purchase_cost (non‑negative number),
 * lead_time_days (non‑negative integer), is_preferred (boolean).
 */
export const supplierAssociationCreateSchema = z
  .object({
    shop_id: uuidSchema,
    product_id: uuidSchema,
    supplier_sku: z.string().trim().optional(),
    last_purchase_cost: z.number().nonnegative().nullable().optional(),
    lead_time_days: z.number().int().nonnegative().optional(),
    is_preferred: z.boolean().optional(),
  })
  .strict();

/**
 * Schema for updating a product‑supplier association.
 * All fields are optional but at least one must be present.
 * No UUIDs here – those are supplied via route parameters / query.
 */
export const supplierAssociationUpdateSchema = z
  .object({
    supplier_sku: z.string().trim().optional(),
    last_purchase_cost: z.number().nonnegative().nullable().optional(),
    lead_time_days: z.number().int().nonnegative().optional(),
    is_preferred: z.boolean().optional(),
  })
  .strict()
  .refine(
    (obj) => Object.keys(obj).length > 0,
    { message: 'At least one field must be provided for update' },
  );
