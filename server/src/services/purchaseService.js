import { ApiError } from '../errors/ApiError.js';

/**
 * List purchase orders for a shop.
 */
export async function getPurchases(client, shopId, role = 'staff') {
  const isOwner = role === 'owner';
  const { data, error } = await client
    .from('purchases')
    .select(`
      id,
      shop_id,
      supplier_id,
      purchase_order_number,
      status,
      ${isOwner ? 'total_amount,' : ''}
      notes,
      ordered_at,
      created_by,
      created_at,
      updated_at,
      supplier:suppliers(id, name)
    `)
    .eq('shop_id', shopId)
    .order('ordered_at', { ascending: false });

  if (error) {
    throw new ApiError(500, 'database_error', 'Failed to retrieve purchases');
  }

  return data || [];
}

/**
 * Get purchase order details, line items, and receipt history.
 */
export async function getPurchase(client, shopId, purchaseId, role = 'staff') {
  const isOwner = role === 'owner';
  const { data: purchase, error: purchaseError } = await client
    .from('purchases')
    .select(`
      id,
      shop_id,
      supplier_id,
      purchase_order_number,
      status,
      ${isOwner ? 'total_amount,' : ''}
      notes,
      ordered_at,
      created_by,
      created_at,
      updated_at,
      supplier:suppliers(id, name)
    `)
    .eq('shop_id', shopId)
    .eq('id', purchaseId)
    .maybeSingle();

  if (purchaseError) {
    throw new ApiError(500, 'database_error', 'Failed to retrieve purchase');
  }

  if (!purchase) {
    throw new ApiError(404, 'purchase_not_found', 'Purchase order not found');
  }

  // Fetch items
  const { data: items, error: itemsError } = await client
    .from('purchase_items')
    .select(`
      id,
      purchase_id,
      shop_id,
      product_id,
      ordered_quantity,
      received_quantity,
      ${isOwner ? 'unit_cost, line_total,' : ''}
      created_at,
      updated_at,
      product:products(id, name, sku, unit)
    `)
    .eq('shop_id', shopId)
    .eq('purchase_id', purchaseId);

  if (itemsError) {
    throw new ApiError(500, 'database_error', 'Failed to retrieve purchase items');
  }

  // Fetch receipts and receipt items
  const { data: receipts, error: receiptsError } = await client
    .from('purchase_receipts')
    .select(`
      id,
      purchase_id,
      shop_id,
      idempotency_key,
      notes,
      received_by,
      received_at,
      created_at,
      receipt_items:purchase_receipt_items(
        id,
        purchase_receipt_id,
        purchase_item_id,
        purchase_id,
        shop_id,
        product_id,
        product_batch_id,
        quantity_received,
        ${isOwner ? 'unit_cost,' : ''}
        created_at
      )
    `)
    .eq('shop_id', shopId)
    .eq('purchase_id', purchaseId)
    .order('received_at', { ascending: false });

  if (receiptsError) {
    throw new ApiError(500, 'database_error', 'Failed to retrieve purchase receipts');
  }

  return {
    ...purchase,
    items: items || [],
    receipts: receipts || [],
  };
}

/**
 * Create a new purchase order using PostgreSQL RPC function.
 */
export async function createPurchaseOrder(
  serviceClient,
  { shop_id, supplier_id, purchase_order_number, items, notes },
  actorUserId,
) {
  const { data, error } = await serviceClient.rpc('create_purchase_order', {
    p_shop_id: shop_id,
    p_supplier_id: supplier_id,
    p_purchase_order_number: purchase_order_number,
    p_items: items,
    p_notes: notes ?? null,
    p_actor_user_id: actorUserId,
  });

  if (error) {
    mapRpcError(error);
  }

  return data;
}

/**
 * Receive items for a purchase order using PostgreSQL RPC function.
 */
export async function receivePurchaseOrder(
  serviceClient,
  purchaseId,
  { shop_id, items, idempotency_key, notes },
  actorUserId,
) {
  const { data, error } = await serviceClient.rpc('receive_purchase_order', {
    p_shop_id: shop_id,
    p_purchase_id: purchaseId,
    p_items: items,
    p_idempotency_key: idempotency_key,
    p_notes: notes ?? null,
    p_actor_user_id: actorUserId,
  });

  if (error) {
    mapRpcError(error);
  }

  return data;
}

/**
 * Map PostgreSQL RPC exceptions to appropriate ApiError responses.
 */
function mapRpcError(error) {
  const msg = error.message || '';

  // 400 Bad Request
  if (
    msg.includes('must be') ||
    msg.includes('required') ||
    msg.includes('Duplicate product') ||
    msg.includes('contain at least one')
  ) {
    throw new ApiError(400, 'invalid_request', msg);
  }

  // 401 Unauthorized / Actor mismatch
  if (msg.includes('Actor does not match the authenticated user')) {
    throw new ApiError(401, 'unauthorized', msg);
  }

  // 403 Forbidden
  if (
    msg.includes('lacks permission') ||
    msg.includes('neither the shop owner nor active staff')
  ) {
    throw new ApiError(403, 'forbidden', msg);
  }

  // 404 Not Found
  if (
    msg.includes('Shop does not exist') ||
    msg.includes('Supplier does not exist') ||
    msg.includes('does not belong to') ||
    msg.includes('not found')
  ) {
    throw new ApiError(404, 'resource_not_found', msg);
  }

  // 409 Conflict
  if (
    msg.includes('exceeds ordered quantity') ||
    msg.includes('Cannot receive') ||
    msg.includes('already been fully received') ||
    msg.includes('Idempotency key') ||
    msg.includes('different purchase order') ||
    msg.includes('different receipt payload') ||
    msg.includes('unique constraint')
  ) {
    throw new ApiError(409, 'conflict', msg);
  }

  // Default 500
  throw new ApiError(500, 'purchase_operation_failed', msg || 'Operation failed');
}
