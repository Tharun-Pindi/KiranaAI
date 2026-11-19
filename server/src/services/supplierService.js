// Supplier Service Module
// Provides CRUD operations for suppliers with proper auth and shop scoping.

import { ApiError } from '../errors/ApiError.js';

/**
 * Get list of suppliers for a shop.
 * @param {object} client Supabase client scoped to request.
 * @param {string} shopId UUID of shop.
 * @returns {Promise<Array>} Supplier records.
 */
export async function getSuppliers(client, shopId) {
  try {
    const { data, error } = await client.from('suppliers').select('*').eq('shop_id', shopId);
    if (error) {
      throw new ApiError(500, 'supplier_fetch_failed', 'Failed to fetch suppliers');
    }
    return data || [];
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Do not expose raw DB error messages
    throw new ApiError(500, 'supplier_fetch_failed', 'Failed to fetch suppliers');
  }
}

/**
 * Get a single supplier by ID, ensuring it belongs to the shop.
 */
export async function getSupplier(client, shopId, supplierId) {
  try {
    const { data, error } = await client
      .from('suppliers')
      .select('*')
      .eq('id', supplierId)
      .eq('shop_id', shopId)
      .single();
    if (error) {
      if (error.code === 'PGRST116') { // not found
        throw new ApiError(404, 'supplier_not_found', 'Supplier not found');
      }
      throw new ApiError(500, 'supplier_fetch_failed', 'Failed to fetch supplier');
    }
    if (!data) {
      throw new ApiError(404, 'supplier_not_found', 'Supplier not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'supplier_fetch_failed', 'Failed to fetch supplier');
  }
}

/**
 * Create a new supplier.
 */
export async function createSupplier(client, supplierData) {
  try {
    const { data, error } = await client.from('suppliers').insert(supplierData).select().single();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Supplier already exists');
      }
      throw new ApiError(500, 'supplier_creation_failed', 'Failed to create supplier');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'supplier_creation_failed', 'Failed to create supplier');
  }
}

/**
 * Update an existing supplier.
 */
export async function updateSupplier(client, shopId, supplierId, updates) {
  try {
    const { data, error } = await client
      .from('suppliers')
      .update(updates)
      .eq('id', supplierId)
      .eq('shop_id', shopId)
      .select()
      .maybeSingle();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Supplier update conflicts with existing data');
      }
      throw new ApiError(500, 'supplier_update_failed', 'Failed to update supplier');
    }
    if (!data) {
      throw new ApiError(404, 'supplier_not_found', 'Supplier not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'supplier_update_failed', 'Failed to update supplier');
  }
}

/**
 * Archive (deactivate) a supplier by setting is_active false.
 */
export async function archiveSupplier(client, shopId, supplierId) {
  try {
    const { data, error } = await client
      .from('suppliers')
      .update({ is_active: false })
      .eq('id', supplierId)
      .eq('shop_id', shopId)
      .select()
      .maybeSingle();
    if (error) {
      throw new ApiError(500, 'supplier_archive_failed', 'Failed to archive supplier');
    }
    if (!data) {
      throw new ApiError(404, 'supplier_not_found', 'Supplier not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'supplier_archive_failed', 'Failed to archive supplier');
  }
}
