import { z } from 'zod';

// Category creation schema – matches migration 002 exactly
export const categorySchema = z
  .object({
    shop_id: z.string().uuid({ message: 'shop_id must be a valid UUID' }),
    name: z
      .string({ required_error: 'Category name is required' })
      .trim()
      .min(1, { message: 'Category name must not be empty' })
      .max(120, { message: 'Category name cannot exceed 120 characters' }),
    description: z.string().trim().max(500).nullable().optional(),
    color: z.string().trim().max(30).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

// Category update – no shop_id, must contain at least one field, reject empty object
export const categoryUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional(),
    description: z.string().trim().max(500).nullable().optional(),
    color: z.string().trim().max(30).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update',
  });
