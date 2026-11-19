// Product Service Module
// Implements product CRUD operations with proper error handling.

import { ApiError } from '../errors/ApiError.js';

/**
 * Retrieve products for a shop.
 * By default excludes archived products. Supports optional category filter and explicit inclusion of archived items.
 * @param {object} client Supabase client scoped to the request.
 * @param {string} shopId UUID of the shop.
 * @param {object} [filters] Optional filters: { category_id?: string, includeArchived?: boolean }
 * @returns {Promise<Array>} List of product records (may be empty).
 */
export async function getProducts(client, shopId, filters = {}) {
  try {
    let query = client.from('products').select('*').eq('shop_id', shopId);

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
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_fetch_failed', err.message || 'Failed to fetch products');
  }
}

/**
 * Create a new product.
 * @param {object} client Supabase client.
 * @param {object} productData Validated product data.
 * @returns {Promise<object>} The created product record.
 */
export async function createProduct(client, productData) {
  try {
    const { data, error } = await client.from('products').insert(productData).select().single();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Product already exists');
      }
      throw new ApiError(500, 'product_creation_failed', 'Failed to create product');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'product_creation_failed', err.message || 'Failed to create product');
  }
}

/**
 * Update an existing product.
 * @param {object} client Supabase client.
 * @param {string} shopId UUID of the shop.
 * @param {string} productId UUID of the product to update.
 * @param {object} updates Validated update fields.
 * @returns {Promise<object>} The updated product record.
 */
export async function updateProduct(client, shopId, productId, updates) {
  try {
    const { data, error } = await client
      .from('products')
      .update(updates)
      .eq('id', productId)
      .eq('shop_id', shopId)
      .select()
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
    throw new ApiError(500, 'product_update_failed', err.message || 'Failed to update product');
  }
}

/**
 * Soft‑archive a product.
 * Sets `is_archived` to true and records `archived_at` timestamp.
 * @param {object} client Supabase client.
 * @param {string} shopId UUID of the shop.
 * @param {string} productId UUID of the product to archive.
 * @returns {Promise<object>} The updated product record.
 */
export async function archiveProduct(client, shopId, productId) {
  try {
    const timestamp = new Date().toISOString();
    const { data, error } = await client
      .from('products')
      .update({ is_archived: true, archived_at: timestamp })
      .eq('id', productId)
      .eq('shop_id', shopId)
      .single();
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
    throw new ApiError(500, 'product_archive_failed', err.message || 'Failed to archive product');
  }
}
