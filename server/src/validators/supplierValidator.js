// Supplier Validator
// Validates supplier creation and update payloads based on migration 002 schema.

import { z } from 'zod';

// Helper for trimmed strings (allows empty if min=0)
const trimmedString = (min = 1, max = 200) =>
  z
    .string()
    .min(min, { message: `must be at least ${min} characters` })
    .max(max, { message: `must be at most ${max} characters` })
    .refine((v) => v.trim().length === v.length, { message: 'must not have leading or trailing whitespace' });

export const supplierCreateSchema = z
  .object({
    shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
    name: trimmedString(1, 200),
    contact_person: trimmedString(0, 120).optional().nullable(),
    email: z.string().email({ message: 'invalid email' }).optional().nullable(),
    phone: trimmedString(0, 30).optional().nullable(),
    address: trimmedString(0, 300).optional().nullable(),
    tax_identifier: trimmedString(0, 120).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .strict();

export const supplierUpdateSchema = supplierCreateSchema
  .omit({ shop_id: true })
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, { message: 'At least one field must be provided for update' });
