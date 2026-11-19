// Category Service Module
// Provides CRUD operations for categories with proper error handling.
// Uses Supabase client passed from route handlers.

import { ApiError } from '../errors/ApiError.js';

/**
 * Retrieve categories for a shop, optionally filtered by active status.
 * @param {object} client Supabase client scoped to the request.
 * @param {string} shopId UUID of the shop.
 * @param {object} [filters] Optional filters, e.g., { is_active: true }.
 * @returns {Promise<Array>} List of category records (may be empty).
 */
export async function getCategories(client, shopId, filters = {}) {
  try {
    let query = client.from('categories').select('*').eq('shop_id', shopId);

    if (filters.is_active !== undefined) {
      query = query.eq('is_active', filters.is_active);
    }

    const { data, error } = await query.order('name', { ascending: true });
    if (error) {
      throw new ApiError(500, 'category_fetch_failed', 'Failed to fetch categories');
    }
    return data || [];
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Unexpected errors
    throw new ApiError(500, 'category_fetch_failed', err.message || 'Failed to fetch categories');
  }
}

/**
 * Create a new category.
 * @param {object} client Supabase client.
 * @param {object} categoryData Validated category data.
 * @returns {Promise<object>} The created category record.
 */
export async function createCategory(client, categoryData) {
  try {
    const { data, error } = await client.from('categories').insert(categoryData).select().single();
    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Category already exists');
      }
      throw new ApiError(500, 'category_creation_failed', 'Failed to create category');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'category_creation_failed', err.message || 'Failed to create category');
  }
}

/**
 * Update an existing category belonging to a shop.
 * @param {object} client Supabase client.
 * @param {string} shopId UUID of the shop.
 * @param {string} categoryId UUID of the category to update.
 * @param {object} updates Validated update fields.
 * @returns {Promise<object>} The updated category record.
 */
export async function updateCategory(client, shopId, categoryId, updates) {
  try {
    const { data, error } = await client
      .from('categories')
      .update(updates)
      .eq('id', categoryId)
      .eq('shop_id', shopId)
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'conflict', 'Category update conflicts with existing data');
      }
      // If no row was affected, Supabase returns data === null
      if (data === null) {
        throw new ApiError(404, 'category_not_found', 'Category not found');
      }
      throw new ApiError(500, 'category_update_failed', 'Failed to update category');
    }

    // Supabase may still return null data on no match without error
    if (!data) {
      throw new ApiError(404, 'category_not_found', 'Category not found');
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'category_update_failed', err.message || 'Failed to update category');
  }
}
