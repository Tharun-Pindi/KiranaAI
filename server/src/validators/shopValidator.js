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
