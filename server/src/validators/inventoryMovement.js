import { z } from 'zod';

const movementTypes = [
  'stock_received',
  'sale_deduction',
  'manual_adjustment',
  'damaged_stock',
  'customer_return',
  'supplier_return',
  'stock_reconciliation',
];

const uuidSchema = z.string().uuid();

function hasPrecision(value, scale) {
  const [coefficient, exponentText] = Math.abs(value)
    .toString()
    .toLowerCase()
    .split('e');
  const exponent = exponentText ? Number(exponentText) : 0;
  const decimalPlaces = (coefficient.split('.')[1]?.length ?? 0) - exponent;
  return decimalPlaces <= scale;
}

const quantitySchema = z
  .number()
  .finite()
  .refine((value) => value !== 0, 'Quantity change must not be zero')
  .refine(
    (value) => Math.abs(value) < 100000000000,
    'Quantity change is out of range',
  )
  .refine(
    (value) => hasPrecision(value, 3),
    'Quantity change supports at most three decimal places',
  );

const unitCostSchema = z
  .number()
  .finite()
  .nonnegative()
  .refine((value) => value < 10000000000, 'Unit cost is out of range')
  .refine(
    (value) => hasPrecision(value, 2),
    'Unit cost supports at most two decimal places',
  );

const dateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}, 'Date must be a valid YYYY-MM-DD date');

export const inventoryMovementSchema = z
  .object({
    shop_id: uuidSchema,
    product_id: uuidSchema,
    movement_type: z.enum(movementTypes),
    quantity_change: quantitySchema,
    product_batch_id: uuidSchema.nullable().optional(),
    batch_reference: z
      .string()
      .min(1)
      .max(120)
      .refine((value) => value === value.trim())
      .nullable()
      .optional(),
    manufactured_on: dateSchema.nullable().optional(),
    expires_on: dateSchema.nullable().optional(),
    unit_cost: unitCostSchema.nullable().optional(),
    reference_type: z
      .string()
      .min(1)
      .max(120)
      .refine((value) => value.trim().length > 0)
      .nullable()
      .optional(),
    reference_id: uuidSchema.nullable().optional(),
    reason: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .superRefine((movement, context) => {
    const positiveOnly = ['stock_received', 'customer_return'];
    const negativeOnly = [
      'sale_deduction',
      'damaged_stock',
      'supplier_return',
    ];

    if (
      positiveOnly.includes(movement.movement_type) &&
      movement.quantity_change <= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['quantity_change'],
        message: 'This movement type requires a positive quantity',
      });
    }

    if (
      negativeOnly.includes(movement.movement_type) &&
      movement.quantity_change >= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['quantity_change'],
        message: 'This movement type requires a negative quantity',
      });
    }

    if (
      movement.movement_type === 'sale_deduction' &&
      movement.product_batch_id
    ) {
      context.addIssue({
        code: 'custom',
        path: ['product_batch_id'],
        message: 'Sale deductions are allocated automatically',
      });
    }

    if ((movement.reference_type == null) !== (movement.reference_id == null)) {
      context.addIssue({
        code: 'custom',
        path: ['reference_id'],
        message: 'Reference type and ID must be provided together',
      });
    }

    if (
      movement.manufactured_on &&
      movement.expires_on &&
      movement.manufactured_on > movement.expires_on
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expires_on'],
        message: 'Expiry date cannot precede the manufacturing date',
      });
    }

    const hasBatchMetadata =
      movement.batch_reference != null ||
      movement.manufactured_on != null ||
      movement.expires_on != null;

    if (movement.quantity_change <= 0 && hasBatchMetadata) {
      context.addIssue({
        code: 'custom',
        path: ['batch_reference'],
        message: 'Batch metadata is only valid when receiving stock',
      });
    }

    if (movement.quantity_change < 0 && movement.unit_cost != null) {
      context.addIssue({
        code: 'custom',
        path: ['unit_cost'],
        message: 'Deduction cost is derived from the affected batch',
      });
    }

    if (
      movement.quantity_change > 0 &&
      movement.product_batch_id &&
      hasBatchMetadata
    ) {
      context.addIssue({
        code: 'custom',
        path: ['batch_reference'],
        message: 'Batch metadata cannot be changed on an existing batch',
      });
    }

    if (
      movement.quantity_change > 0 &&
      !movement.product_batch_id &&
      !movement.batch_reference
    ) {
      context.addIssue({
        code: 'custom',
        path: ['batch_reference'],
        message: 'A batch reference is required for a new batch',
      });
    }
  });
