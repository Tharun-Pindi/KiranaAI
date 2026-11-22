// Product Service Module
// Implements product CRUD operations with proper error handling.

import { ApiError } from '../errors/ApiError.js';

// ---------------------------------------------------------------------------
// Staff‑safe column list – all product fields except `purchase_cost` and `purchase_cost_configured`
// ---------------------------------------------------------------------------
const STAFF_SAFE_COLUMNS =
  'id, shop_id, category_id, name, description, sku, barcode, unit, selling_price, min_stock_level, image_url, is_archived, archived_at, created_at, updated_at';

const OWNER_COLUMNS =
  'id, shop_id, category_id, name, description, sku, barcode, unit, selling_price, purchase_cost, purchase_cost_configured, min_stock_level, image_url, is_archived, archived_at, created_at, updated_at';

/**
 * Helper that returns the column selection string based on access role.
 * Returns OWNER_COLUMNS for owners and the explicit safe list for staff.
 */
function getSelectColumns(role) {
  return role === 'owner' ? '*' : STAFF_SAFE_COLUMNS;
}

/**
 * Retrieve products for a shop.
 * By default excludes archived products. Supports optional category filter and explicit inclusion of archived items.
 * @param {object} client Supabase client scoped to the request.
 * @param {string} shopId UUID of the shop.
 * @param {object} [filters] Optional filters: { category_id?: string, includeArchived?: boolean }
 * @param {string} [accessRole='staff'] "owner" or "staff" – determines column visibility.
 * @returns {Promise<Array>} List of product records (may be empty).
 */
export async function getProducts(client, shopId, filters = {}, accessRole = 'staff') {
  try {
    // Build base query with role‑aware column selection
    let query = client
      .from('products')
      .select(getSelectColumns(accessRole))
      .eq('shop_id', shopId);

    if (filters.category_id !== undefined) {
      query = query.eq('category_id', filters.category_id);
    }

    // By default exclude archived products
    if (!filters.includeArchived) {
      query = query.eq('is_archived', false);
    }

    const { data, error } = await query.order('name', { ascending: true });
    if (error) {
      throw new ApiError(500, 'product_fetch_failed', 'Failed to fetch products');
    }
    return data || [];
  } catch (err) {
    // Prevent leaking internal error details
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_fetch_failed', 'Failed to fetch products');
  }
}

/**
 * Create a new product.
 * @param {object} client Supabase client.
 * @param {object} productData Validated product data.
 * @param {string} [accessRole='staff'] "owner" or "staff" – determines column visibility.
 * @returns {Promise<object>} The created product record.
 */
export async function createProduct(client, productData, accessRole = 'staff') {
  try {
    const { data, error } = await client
      .from('products')
      .insert(productData)
      .select(getSelectColumns(accessRole))
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Product already exists');
      }
      throw new ApiError(500, 'product_creation_failed', 'Failed to create product');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_creation_failed', 'Failed to create product');
  }
}

/**
 * Update an existing product.
 * @param {object} client Supabase client.
 * @param {string} shopId UUID of the shop.
 * @param {string} productId UUID of the product to update.
 * @param {object} updates Validated update fields.
 * @param {string} [accessRole='staff'] "owner" or "staff" – determines column visibility.
 * @returns {Promise<object>} The updated product record.
 */
export async function updateProduct(client, shopId, productId, updates, accessRole = 'staff') {
  try {
    const { data, error } = await client
      .from('products')
      .update(updates)
      .eq('id', productId)
      .eq('shop_id', shopId)
      .select(getSelectColumns(accessRole))
      .maybeSingle();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Product update conflicts with existing data');
      }
      throw new ApiError(500, 'product_update_failed', 'Failed to update product');
    }
    if (!data) {
      throw new ApiError(404, 'product_not_found', 'Product not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_update_failed', 'Failed to update product');
  }
}

/**
 * Soft‑archive a product.
 * Sets `is_archived` to true and records `archived_at` timestamp.
 * @param {object} client Supabase client.
 * @param {string} shopId UUID of the shop.
 * @param {string} productId UUID of the product to archive.
 * @param {string} [accessRole='staff'] "owner" or "staff" – determines column visibility.
 * @returns {Promise<object>} The updated product record.
 */
export async function archiveProduct(client, shopId, productId, accessRole = 'staff') {
  try {
    const timestamp = new Date().toISOString();
    const { data, error } = await client
      .from('products')
      .update({ is_archived: true, archived_at: timestamp })
      .eq('id', productId)
      .eq('shop_id', shopId)
      .select(getSelectColumns(accessRole))
      .maybeSingle();
    if (error) {
      // If no row matched, Supabase may return data === null without error
      if (data === null) {
        throw new ApiError(404, 'product_not_found', 'Product not found');
      }
      throw new ApiError(500, 'product_archive_failed', 'Failed to archive product');
    }
    if (!data) {
      throw new ApiError(404, 'product_not_found', 'Product not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_archive_failed', 'Failed to archive product');
  }
}
