import { z } from 'zod';

export const createShopSchema = z
  .object({
    name: z
      .string({
        required_error: 'Shop name is required',
        invalid_type_error: 'Shop name must be a string',
      })
      .trim()
      .min(1, 'Shop name must not be empty')
      .max(120, 'Shop name cannot exceed 120 characters'),
  })
  .strict();

export const permissionsSchema = z
  .object({
    products: z
      .object({
        manage: z.boolean().optional(),
      })
      .strict()
      .optional(),
    inventory: z
      .object({
        view: z.boolean().optional(),
        receive: z.boolean().optional(),
        adjust: z.boolean().optional(),
        damage: z.boolean().optional(),
        reconcile: z.boolean().optional(),
      })
      .strict()
      .optional(),
    sales: z
      .object({
        view: z.boolean().optional(),
        create: z.boolean().optional(),
        return: z.boolean().optional(),
      })
      .strict()
      .optional(),
    purchases: z
      .object({
        view: z.boolean().optional(),
        create: z.boolean().optional(),
        return: z.boolean().optional(),
      })
      .strict()
      .optional(),
    suppliers: z
      .object({
        manage: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const addStaffSchema = z
  .object({
    email: z
      .string({
        required_error: 'Staff email is required',
        invalid_type_error: 'Staff email must be a string',
      })
      .trim()
      .email('A valid email address is required')
      .toLowerCase(),
    permissions: permissionsSchema.default({}),
  })
  .strict();

export const updateStaffSchema = z
  .object({
    permissions: permissionsSchema,
  })
  .strict();

export const staffParamsSchema = z.object({
  shopId: z.string().uuid({ message: 'shopId must be a valid UUID' }),
  userId: z.string().uuid({ message: 'userId must be a valid UUID' }).optional(),
});
