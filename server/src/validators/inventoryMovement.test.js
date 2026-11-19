import { describe, expect, it } from 'vitest';
import { inventoryMovementSchema } from './inventoryMovement.js';

const validReceivingMovement = {
  shop_id: 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4',
  product_id: 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f',
  movement_type: 'stock_received',
  quantity_change: 12.5,
  batch_reference: 'batch-001',
};

describe('inventoryMovementSchema', () => {
  it('rejects actor identity and other unrecognized request fields', () => {
    const result = inventoryMovementSchema.safeParse({
      ...validReceivingMovement,
      actor_user_id: 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4',
    });

    expect(result.success).toBe(false);
  });

  it('rejects quantity precision beyond three decimal places', () => {
    const result = inventoryMovementSchema.safeParse({
      ...validReceivingMovement,
      quantity_change: 1.2345,
    });

    expect(result.success).toBe(false);
  });

  it('rejects non-positive receiving movements', () => {
    const result = inventoryMovementSchema.safeParse({
      ...validReceivingMovement,
      quantity_change: -1,
    });

    expect(result.success).toBe(false);
  });

  it('accepts a valid stock receipt without a client actor ID', () => {
    const result = inventoryMovementSchema.safeParse(validReceivingMovement);

    expect(result.success).toBe(true);
  });
});
