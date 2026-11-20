import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyStockMovement,
  applyStockMovementIdempotent,
} from './inventoryService.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const productId = 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f';
const actorUserId = 'c3333333-3333-4333-8333-333333333333';
const batchId = 'b2222222-2222-4222-8222-222222222222';
const referenceId = 'a2222222-2222-4222-8222-222222222222';
const idempotencyKey = 'e573e04e-e17f-4ca2-8db8-4f815f9b4a11';

function makeMovement(overrides = {}) {
  return {
    shop_id: shopId,
    product_id: productId,
    movement_type: 'stock_received',
    quantity_change: 12.5,
    batch_reference: 'batch-001',
    ...overrides,
  };
}

function makeServiceClient({ data = null, error = null } = {}) {
  return {
    rpc: vi.fn().mockResolvedValue({ data, error }),
  };
}

async function expectInventoryError(error, expectedStatus, expectedCode) {
  const serviceClient = makeServiceClient({ error });

  await expect(
    applyStockMovement(serviceClient, makeMovement(), actorUserId),
  ).rejects.toMatchObject({
    name: 'ApiError',
    status: expectedStatus,
    code: expectedCode,
  });
}

async function expectIdempotentInventoryError(
  error,
  expectedStatus,
  expectedCode,
) {
  const serviceClient = makeServiceClient({ error });

  await expect(
    applyStockMovementIdempotent(
      serviceClient,
      makeMovement(),
      actorUserId,
      idempotencyKey,
    ),
  ).rejects.toMatchObject({
    name: 'ApiError',
    status: expectedStatus,
    code: expectedCode,
  });
}

describe('Inventory service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('applyStockMovement', () => {
    it('calls apply_stock_movement with the expected RPC arguments', async () => {
      const movement = makeMovement({
        product_batch_id: batchId,
        manufactured_on: '2026-11-01',
        expires_on: '2027-11-01',
        unit_cost: 75,
        reference_type: 'purchase',
        reference_id: referenceId,
        reason: 'Initial stock receipt',
      });

      const movementResult = { id: 'movement-001' };
      const serviceClient = makeServiceClient({
        data: movementResult,
      });

      const result = await applyStockMovement(
        serviceClient,
        movement,
        actorUserId,
      );

      expect(result).toEqual(movementResult);
      expect(serviceClient.rpc).toHaveBeenCalledOnce();
      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement',
        {
          p_shop_id: shopId,
          p_product_id: productId,
          p_movement_type: 'stock_received',
          p_quantity_change: 12.5,
          p_actor_user_id: actorUserId,
          p_product_batch_id: batchId,
          p_batch_reference: 'batch-001',
          p_manufactured_on: '2026-11-01',
          p_expires_on: '2027-11-01',
          p_unit_cost: 75,
          p_reference_type: 'purchase',
          p_reference_id: referenceId,
          p_reason: 'Initial stock receipt',
        },
      );
    });

    it('uses the supplied authenticated actor ID instead of movement data', async () => {
      const serviceClient = makeServiceClient({
        data: { id: 'movement-001' },
      });

      const movement = makeMovement({
        actor_user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      });

      await applyStockMovement(serviceClient, movement, actorUserId);

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement',
        expect.objectContaining({
          p_actor_user_id: actorUserId,
        }),
      );
    });

    it('passes null for omitted optional RPC arguments', async () => {
      const serviceClient = makeServiceClient({
        data: { id: 'movement-001' },
      });

      await applyStockMovement(
        serviceClient,
        makeMovement({
          batch_reference: undefined,
        }),
        actorUserId,
      );

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement',
        expect.objectContaining({
          p_product_batch_id: null,
          p_batch_reference: null,
          p_manufactured_on: null,
          p_expires_on: null,
          p_unit_cost: null,
          p_reference_type: null,
          p_reference_id: null,
          p_reason: null,
        }),
      );
    });

    it('returns the RPC data when the movement succeeds', async () => {
      const movementResult = {
        id: 'movement-001',
        shop_id: shopId,
        product_id: productId,
        quantity_change: 12.5,
      };

      const serviceClient = makeServiceClient({
        data: movementResult,
      });

      await expect(
        applyStockMovement(serviceClient, makeMovement(), actorUserId),
      ).resolves.toEqual(movementResult);
    });

    it('maps insufficient inventory to HTTP 409', async () => {
      await expectInventoryError(
        {
          message: 'Insufficient inventory for the requested deduction',
        },
        409,
        'insufficient_inventory',
      );
    });

    it.each([
      'Actor is neither the shop owner nor active staff',
      'Staff member lacks permission for this stock movement',
    ])('maps authorization error "%s" to HTTP 403', async (message) => {
      await expectInventoryError(
        { message },
        403,
        'forbidden',
      );
    });

    it.each([
      'Shop does not exist',
      'Product does not belong to the requested shop',
    ])('maps missing resource error "%s" to HTTP 404', async (message) => {
      await expectInventoryError(
        { message },
        404,
        'resource_not_found',
      );
    });

    it('maps unexpected database errors to a generic HTTP 500', async () => {
      const serviceClient = makeServiceClient({
        error: {
          message: 'internal database connection details',
          code: 'XX000',
        },
      });

      await expect(
        applyStockMovement(serviceClient, makeMovement(), actorUserId),
      ).rejects.toMatchObject({
        name: 'ApiError',
        status: 500,
        code: 'inventory_operation_failed',
        message: 'The inventory movement could not be applied',
      });
    });

    it('does not expose unexpected database error details', async () => {
      const serviceClient = makeServiceClient({
        error: {
          message: 'sensitive internal database details',
        },
      });

      try {
        await applyStockMovement(
          serviceClient,
          makeMovement(),
          actorUserId,
        );
        throw new Error('Expected applyStockMovement to reject');
      } catch (error) {
        expect(error.message).not.toContain(
          'sensitive internal database details',
        );
        expect(error.code).toBe('inventory_operation_failed');
      }
    });
  });

  describe('applyStockMovementIdempotent', () => {
    it('calls apply_stock_movement_idempotent with all 14 arguments in exact order and mapping', async () => {
      const movement = makeMovement({
        product_batch_id: batchId,
        manufactured_on: '2026-11-01',
        expires_on: '2027-11-01',
        unit_cost: 75,
        reference_type: 'purchase',
        reference_id: referenceId,
        reason: 'Initial stock receipt',
      });

      const movementResult = [{ id: 'movement-001' }];
      const serviceClient = makeServiceClient({
        data: movementResult,
      });

      const result = await applyStockMovementIdempotent(
        serviceClient,
        movement,
        actorUserId,
        idempotencyKey,
      );

      expect(result).toEqual(movementResult);
      expect(serviceClient.rpc).toHaveBeenCalledOnce();

      const expectedArgKeys = [
        'p_shop_id',
        'p_product_id',
        'p_movement_type',
        'p_quantity_change',
        'p_actor_user_id',
        'p_product_batch_id',
        'p_batch_reference',
        'p_manufactured_on',
        'p_expires_on',
        'p_unit_cost',
        'p_reference_type',
        'p_reference_id',
        'p_reason',
        'p_idempotency_key',
      ];

      const [rpcName, rpcArgs] = serviceClient.rpc.mock.calls[0];
      expect(rpcName).toBe('apply_stock_movement_idempotent');
      expect(Object.keys(rpcArgs)).toEqual(expectedArgKeys);
      expect(rpcArgs).toEqual({
        p_shop_id: shopId,
        p_product_id: productId,
        p_movement_type: 'stock_received',
        p_quantity_change: 12.5,
        p_actor_user_id: actorUserId,
        p_product_batch_id: batchId,
        p_batch_reference: 'batch-001',
        p_manufactured_on: '2026-11-01',
        p_expires_on: '2027-11-01',
        p_unit_cost: 75,
        p_reference_type: 'purchase',
        p_reference_id: referenceId,
        p_reason: 'Initial stock receipt',
        p_idempotency_key: idempotencyKey,
      });
    });

    it('uses the authenticated actor ID instead of any client-supplied movement data', async () => {
      const serviceClient = makeServiceClient({
        data: [{ id: 'movement-001' }],
      });

      const movement = makeMovement({
        actor_user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      });

      await applyStockMovementIdempotent(
        serviceClient,
        movement,
        actorUserId,
        idempotencyKey,
      );

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement_idempotent',
        expect.objectContaining({
          p_actor_user_id: actorUserId,
        }),
      );
    });

    it('passes the validated idempotency key unchanged', async () => {
      const serviceClient = makeServiceClient({
        data: [{ id: 'movement-001' }],
      });

      await applyStockMovementIdempotent(
        serviceClient,
        makeMovement(),
        actorUserId,
        idempotencyKey,
      );

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement_idempotent',
        expect.objectContaining({
          p_idempotency_key: idempotencyKey,
        }),
      );
    });

    it('passes explicit null for omitted optional arguments', async () => {
      const serviceClient = makeServiceClient({
        data: [{ id: 'movement-001' }],
      });

      await applyStockMovementIdempotent(
        serviceClient,
        makeMovement({
          batch_reference: undefined,
        }),
        actorUserId,
        idempotencyKey,
      );

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'apply_stock_movement_idempotent',
        expect.objectContaining({
          p_product_batch_id: null,
          p_batch_reference: null,
          p_manufactured_on: null,
          p_expires_on: null,
          p_unit_cost: null,
          p_reference_type: null,
          p_reference_id: null,
          p_reason: null,
        }),
      );
    });

    it('returns the RPC data on identical successful replay or initial execution', async () => {
      const movementResult = [
        {
          id: 'movement-001',
          shop_id: shopId,
          product_id: productId,
          quantity_change: 12.5,
        },
      ];

      const serviceClient = makeServiceClient({
        data: movementResult,
      });

      const result = await applyStockMovementIdempotent(
        serviceClient,
        makeMovement(),
        actorUserId,
        idempotencyKey,
      );

      expect(result).toEqual(movementResult);
    });

    it('maps PostgreSQL error code P1001 to HTTP 409 idempotency_conflict', async () => {
      await expectIdempotentInventoryError(
        {
          code: 'P1001',
          message:
            'Idempotency conflict: key already used with different parameters',
        },
        409,
        'idempotency_conflict',
      );
    });

    it('maps PostgreSQL error code P1002 to HTTP 400 invalid_idempotency_key', async () => {
      await expectIdempotentInventoryError(
        {
          code: 'P1002',
          message: 'idempotency_key must be a lowercase UUID v4',
        },
        400,
        'invalid_idempotency_key',
      );
    });

    it('maps insufficient inventory to HTTP 409', async () => {
      await expectIdempotentInventoryError(
        {
          message: 'Insufficient inventory for the requested deduction',
        },
        409,
        'insufficient_inventory',
      );
    });

    it.each([
      'Actor is neither the shop owner nor active staff',
      'Staff member lacks permission for this stock movement',
    ])('maps authorization error "%s" to HTTP 403', async (message) => {
      await expectIdempotentInventoryError(
        { message },
        403,
        'forbidden',
      );
    });

    it.each([
      'Shop does not exist',
      'Product does not belong to the requested shop',
    ])('maps missing resource error "%s" to HTTP 404', async (message) => {
      await expectIdempotentInventoryError(
        { message },
        404,
        'resource_not_found',
      );
    });

    it('maps unexpected database errors to generic HTTP 500 without exposing details', async () => {
      const serviceClient = makeServiceClient({
        error: {
          message: 'sensitive internal database details',
          code: 'XX000',
        },
      });

      try {
        await applyStockMovementIdempotent(
          serviceClient,
          makeMovement(),
          actorUserId,
          idempotencyKey,
        );
        throw new Error('Expected applyStockMovementIdempotent to reject');
      } catch (error) {
        expect(error.message).not.toContain(
          'sensitive internal database details',
        );
        expect(error.code).toBe('inventory_operation_failed');
        expect(error.status).toBe(500);
      }
    });
  });
});
