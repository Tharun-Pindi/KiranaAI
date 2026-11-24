import { z } from 'zod';
import { permissionsSchema } from './shopValidator.js';

export const createInvitationSchema = z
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

export const invitationParamsSchema = z.object({
  shopId: z.string().uuid({ message: 'shopId must be a valid UUID' }),
  invitationId: z.string().uuid({ message: 'invitationId must be a valid UUID' }).optional(),
});

export const verifyInvitationSchema = z
  .object({
    token: z
      .string({
        required_error: 'Invitation token is required',
        invalid_type_error: 'Invitation token must be a string',
      })
      .trim()
      .regex(/^[a-f0-9]{64}$/, 'Invalid invitation token format'),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z
      .string({
        required_error: 'Invitation token is required',
        invalid_type_error: 'Invitation token must be a string',
      })
      .trim()
      .regex(/^[a-f0-9]{64}$/, 'Invalid invitation token format'),
  })
  .strict();
