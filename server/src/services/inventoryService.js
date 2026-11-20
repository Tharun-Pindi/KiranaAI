import { ApiError } from '../errors/ApiError.js';

function mapInventoryError(error) {
  if (error.code === 'P1001') {
    throw new ApiError(
      409,
      'idempotency_conflict',
      'An inventory movement with this idempotency key already exists with different request parameters',
    );
  }

  if (error.code === 'P1002') {
    throw new ApiError(
      400,
      'invalid_idempotency_key',
      'The provided idempotency key is invalid',
    );
  }

  if (error.message === 'Insufficient inventory for the requested deduction') {
    throw new ApiError(
      409,
      'insufficient_inventory',
      'There is not enough eligible stock for this movement',
    );
  }

  if (
    error.message === 'Actor is neither the shop owner nor active staff' ||
    error.message === 'Staff member lacks permission for this stock movement'
  ) {
    throw new ApiError(403, 'forbidden', 'You are not authorized for this movement');
  }

  if (
    error.message === 'Shop does not exist' ||
    error.message === 'Product does not belong to the requested shop'
  ) {
    throw new ApiError(404, 'resource_not_found', 'Shop or product was not found');
  }

  throw new ApiError(
    500,
    'inventory_operation_failed',
    'The inventory movement could not be applied',
  );
}

export async function applyStockMovement(serviceClient, movement, actorUserId) {
  const { data, error } = await serviceClient.rpc('apply_stock_movement', {
    p_shop_id: movement.shop_id,
    p_product_id: movement.product_id,
    p_movement_type: movement.movement_type,
    p_quantity_change: movement.quantity_change,
    p_actor_user_id: actorUserId,
    p_product_batch_id: movement.product_batch_id ?? null,
    p_batch_reference: movement.batch_reference ?? null,
    p_manufactured_on: movement.manufactured_on ?? null,
    p_expires_on: movement.expires_on ?? null,
    p_unit_cost: movement.unit_cost ?? null,
    p_reference_type: movement.reference_type ?? null,
    p_reference_id: movement.reference_id ?? null,
    p_reason: movement.reason ?? null,
  });

  if (error) {
    mapInventoryError(error);
  }

  return data;
}

export async function applyStockMovementIdempotent(
  serviceClient,
  movement,
  actorUserId,
  idempotencyKey,
) {
  const { data, error } = await serviceClient.rpc(
    'apply_stock_movement_idempotent',
    {
      p_shop_id: movement.shop_id,
      p_product_id: movement.product_id,
      p_movement_type: movement.movement_type,
      p_quantity_change: movement.quantity_change,
      p_actor_user_id: actorUserId,
      p_product_batch_id: movement.product_batch_id ?? null,
      p_batch_reference: movement.batch_reference ?? null,
      p_manufactured_on: movement.manufactured_on ?? null,
      p_expires_on: movement.expires_on ?? null,
      p_unit_cost: movement.unit_cost ?? null,
      p_reference_type: movement.reference_type ?? null,
      p_reference_id: movement.reference_id ?? null,
      p_reason: movement.reason ?? null,
      p_idempotency_key: idempotencyKey,
    },
  );

  if (error) {
    mapInventoryError(error);
  }

  return data;
}
