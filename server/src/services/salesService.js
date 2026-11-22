
import { ApiError } from '../errors/ApiError.js';

const STAFF_SALE_ITEMS_SELECT =
  'sale_items(id, sale_id, shop_id, product_id, product_name, product_sku, unit, quantity, unit_selling_price, line_discount, line_tax, line_total, created_at)';

function getSaleSelect(role) {
  return `*, ${role === 'owner' ? 'sale_items(*)' : STAFF_SALE_ITEMS_SELECT}`;
}

function mapSalesReadError() {
  return new ApiError(
    500,
    'sales_read_failed',
    'Unable to retrieve sales',
  );
}

function mapCreateSaleError(error) {
  const message = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');

  // Authentication and actor verification.
  if (
    message.includes('actor does not match the authenticated user') ||
    message.includes('actor user mismatch') ||
    message.includes('actor mismatch')
  ) {
    return new ApiError(401, 'unauthorized', 'Invalid sale actor');
  }

  if (message.includes('actor is required when no jwt is present')) {
    return new ApiError(401, 'unauthorized', 'Sale actor is required');
  }

  // Shop membership and permissions.
  if (
    message.includes('actor is neither the shop owner nor active staff') ||
    message.includes('lacks permission') ||
    message.includes('permission') ||
    message.includes('not authorized') ||
    message.includes('forbidden')
  ) {
    return new ApiError(
      403,
      'forbidden',
      'You do not have permission to create sales',
    );
  }

  // Missing shop or product.
  if (
    message.includes('shop does not exist') ||
    message.includes('product does not belong to shop') ||
    message.includes('product does not belong to the requested shop') ||
    message.includes('not found') ||
    message.includes('does not exist') ||
    message.includes('unknown product')
  ) {
    return new ApiError(
      404,
      'sale_resource_not_found',
      'A shop or product required for this sale was not found',
    );
  }

  // Duplicate invoice numbers, idempotency conflicts and stock conflicts.
  if (
    code === '23505' ||
    message.includes('insufficient inventory') ||
    message.includes('insufficient stock') ||
    message.includes('not enough stock') ||
    message.includes('archived and cannot be sold') ||
    message.includes('idempotency key reuse') ||
    message.includes('duplicate key') ||
    message.includes('already exists')
  ) {
    return new ApiError(
      409,
      'sale_conflict',
      'The sale could not be completed because of a stock or data conflict',
    );
  }

  // Invalid sale input and product pricing/discount configuration.
  if (
    message.includes('shop id is required') ||
    message.includes('invoice number is required') ||
    message.includes('invoice number must not exceed') ||
    message.includes('invalid payment method') ||
    message.includes('invalid payment status') ||
    message.includes('idempotency key is required') ||
    message.includes('idempotency key must be') ||
    message.includes('sale must contain at least one item') ||
    message.includes('item product_id is required') ||
    message.includes('duplicate product id') ||
    message.includes('quantity must be positive') ||
    message.includes('quantity must have at most') ||
    message.includes('invalid line discount') ||
    message.includes('line discount must be non-negative') ||
    message.includes('line discount cannot have more than') ||
    message.includes('line discount is too large') ||
    message.includes('discount cannot exceed line subtotal') ||
    message.includes('invalid selling price') ||
    message.includes('must be') ||
    message.includes('required') ||
    message.includes('positive') ||
    message.includes('negative') ||
    message.includes('exceed')
  ) {
    return new ApiError(
      400,
      'invalid_sale',
      'The sale details are invalid',
    );
  }

  // Unexpected stock allocation or batch-cost failures.
  return new ApiError(
    500,
    'sale_creation_failed',
    'Unable to create the sale',
  );
}

export async function getSales(userClient, shopId, { role = 'staff' } = {}) {
  const { data, error } = await userClient
    .from('sales')
    .select(getSaleSelect(role))
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });

  if (error) {
    throw mapSalesReadError();
  }

  const sales = data || [];
  return role === 'owner' ? sales : sales.map(omitSaleItemCosts);
}

export async function getSaleById(userClient, shopId, saleId, { role = 'staff' } = {}) {
  const { data, error } = await userClient
    .from('sales')
    .select(getSaleSelect(role))
    .eq('shop_id', shopId)
    .eq('id', saleId)
    .maybeSingle();

  if (error) {
    throw mapSalesReadError();
  }

  if (!data) {
    throw new ApiError(404, 'sale_not_found', 'Sale not found');
  }

  return role === 'owner' ? data : omitSaleItemCosts(data);
}

function omitSaleItemCosts(sale) {
  if (!Array.isArray(sale.sale_items)) {
    return sale;
  }

  return {
    ...sale,
    sale_items: sale.sale_items.map(({ unit_cost, ...item }) => item),
  };
}

// Returns only the product fields required by the Sales billing screen.
// Uses the authorized database client and never exposes purchase cost.
export async function getSaleProducts(client, shopId) {
  const { data, error } = await client
    .from('products')
    .select('id, name, sku, unit, selling_price')
    .eq('shop_id', shopId)
    .eq('is_archived', false)
    .order('name', { ascending: true });

  if (error) {
    throw new ApiError(
      500,
      'sales_products_read_failed',
      'Unable to retrieve products for sales',
    );
  }

  return data || [];
}

export async function createSale(
  serviceClient,
  saleInput,
  actorUserId,
) {
  const {
    shop_id,
    invoice_number,
    items,
    payment_method,
    payment_status,
    notes,
    idempotency_key,
  } = saleInput;

  const { data, error } = await serviceClient.rpc('create_sale', {
    p_shop_id: shop_id,
    p_invoice_number: invoice_number,
    p_items: items,
    p_payment_method: payment_method,
    p_payment_status: payment_status,
    p_notes: notes ?? null,
    p_idempotency_key: idempotency_key,
    p_actor_user_id: actorUserId,
  });

  if (error) {
    throw mapCreateSaleError(error);
  }

  return data;
}
