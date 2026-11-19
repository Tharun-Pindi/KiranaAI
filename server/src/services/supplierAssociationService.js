// Supplier Association Service
// Handles CRUD for product-supplier associations (table: product_suppliers)

import { ApiError } from '../errors/ApiError.js';

/**
 * List product‑supplier associations for a supplier.
 * @param {object} client Supabase client scoped to request
 * @param {string} shopId UUID of the shop
 * @param {string} supplierId UUID of the supplier
 * @returns {Promise<Array>} association records
 */
export async function listSupplierProducts(client, shopId, supplierId) {
  try {
    const { data, error } = await client
      .from('product_suppliers')
      .select('*')
      .eq('shop_id', shopId)
      .eq('supplier_id', supplierId);
    if (error) {
      throw new ApiError(500, 'association_fetch_failed', 'Failed to fetch associations');
    }
    return data || [];
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'association_fetch_failed', 'Failed to fetch associations');
  }
}

/**
 * Create a new association.
 * @param {object} client Supabase client
 * @param {object} payload payload from request (must include shop_id, product_id)
 * @param {string} supplierId UUID of the supplier (from URL)
 * @returns {Promise<object>} created record
 */
export async function createSupplierProduct(client, payload, supplierId) {
  try {
    const { data, error } = await client
      .from('product_suppliers')
      .insert({ ...payload, supplier_id: supplierId })
      .select()
      .single();
    if (error) {
      if (error.code === '23505') {
        // unique constraint violation (duplicate or preferred conflict)
        throw new ApiError(409, 'conflict', 'Association already exists or violates uniqueness');
      }
      throw new ApiError(500, 'association_creation_failed', 'Failed to create association');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'association_creation_failed', 'Failed to create association');
  }
}

/**
 * Update an existing association.
 * @param {object} client Supabase client
 * @param {string} shopId UUID of shop
 * @param {string} supplierId UUID of supplier
 * @param {string} productId UUID of product
 * @param {object} updates fields to update
 * @returns {Promise<object>} updated record
 */
export async function updateSupplierProduct(client, shopId, supplierId, productId, updates) {
  try {
    const { data, error } = await client
      .from('product_suppliers')
      .update(updates)
      .eq('shop_id', shopId)
      .eq('supplier_id', supplierId)
      .eq('product_id', productId)
      .select()
      .maybeSingle();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Update conflicts with existing association');
      }
      if (error.code === 'PGRST116') {
        throw new ApiError(404, 'association_not_found', 'Association not found');
      }
      throw new ApiError(500, 'association_update_failed', 'Failed to update association');
    }
    if (!data) {
      throw new ApiError(404, 'association_not_found', 'Association not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'association_update_failed', 'Failed to update association');
  }
}

/**
 * Delete an association (hard delete).
 * @param {object} client Supabase client
 * @param {string} shopId UUID of shop
 * @param {string} supplierId UUID of supplier
 * @param {string} productId UUID of product
 * @returns {Promise<object>} deleted record (or empty object)
 */
export async function deleteSupplierProduct(client, shopId, supplierId, productId) {
  try {
    const { data, error } = await client
      .from('product_suppliers')
      .delete()
      .eq('shop_id', shopId)
      .eq('supplier_id', supplierId)
      .eq('product_id', productId)
      .select()
      .maybeSingle();
    if (error) {
      if (error.code === 'PGRST116') {
        throw new ApiError(404, 'association_not_found', 'Association not found');
      }
      throw new ApiError(500, 'association_delete_failed', 'Failed to delete association');
    }
    if (!data) {
      throw new ApiError(404, 'association_not_found', 'Association not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'association_delete_failed', 'Failed to delete association');
  }
}
