// Category Service Tests
// Uses Vitest to unit‑test the categoryService functions with a mocked Supabase client.

import { describe, it, expect } from 'vitest';
import { getCategories, createCategory, updateCategory } from './categoryService.js';
import { ApiError } from '../errors/ApiError.js';

/**
 * Helper to create a mock Supabase client.
 * Allows configuring return values and records method calls for assertions.
 */
function createMockClient({
  data = [],
  error = null,
  insertResult = null,
  insertError = null,
  updateResult = null,
  updateError = null,
}) {
  const calls = { from: [], select: [], eq: [], order: [], insert: [], update: [] };

  const client = {
    __calls: calls,
    from(table) {
      calls.from.push(table);
      return {
        select(fields) {
          calls.select.push(fields);
          return queryBuilder();
        },
        insert(payload) {
          calls.insert.push(payload);
          return {
            select() {
              return {
                single() {
                  return Promise.resolve({ data: insertResult, error: insertError });
                },
              };
            },
          };
        },
        update(payload) {
          calls.update.push(payload);
          return queryBuilder();
        },
      };
    },
  };

  function queryBuilder() {
    return {
      eq(col, val) {
        calls.eq.push({ col, val });
        return queryBuilder();
      },
      order(col, opts) {
        calls.order.push({ col, opts });
        return Promise.resolve({ data, error });
      },
      single() {
        // Used for update after eq chain
        return Promise.resolve({ data: updateResult, error: updateError });
      },
    };
  }

  return client;
}

describe('categoryService', () => {
  // 1. getCategories filters by shop_id and orders by name.
  it('getCategories filters by shop_id and orders by name', async () => {
    const mockData = [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: 'Beta' }];
    const client = createMockClient({ data: mockData });
    const result = await getCategories(client, 'shop-uuid');
    expect(result).toEqual(mockData);
    expect(client.__calls.from).toEqual(['categories']);
    expect(client.__calls.eq).toEqual([{ col: 'shop_id', val: 'shop-uuid' }]);
    expect(client.__calls.order).toEqual([{ col: 'name', opts: { ascending: true } }]);
  });

  // 2. getCategories applies the optional is_active filter.
  it('getCategories applies is_active filter when provided', async () => {
    const mockData = [{ id: 'c1', name: 'Alpha', is_active: true }];
    const client = createMockClient({ data: mockData });
    const result = await getCategories(client, 'shop-uuid', { is_active: true });
    expect(result).toEqual(mockData);
    // Expect two eq calls – shop_id and is_active
    expect(client.__calls.eq).toEqual([
      { col: 'shop_id', val: 'shop-uuid' },
      { col: 'is_active', val: true },
    ]);
  });

  // 3. getCategories returns an empty array when no records exist.
  it('getCategories returns empty array when no categories', async () => {
    const client = createMockClient({ data: [] });
    const result = await getCategories(client, 'shop-uuid');
    expect(result).toEqual([]);
  });

  // 4. createCategory inserts, selects, and returns the created record.
  it('createCategory inserts and returns created category', async () => {
    const newCategory = { name: 'Fresh', shop_id: 'shop-uuid' };
    const created = { id: 'cat-123', ...newCategory };
    const client = createMockClient({ insertResult: created });
    const result = await createCategory(client, newCategory);
    expect(result).toEqual(created);
    expect(client.__calls.insert).toEqual([newCategory]);
  });

  // 5. createCategory maps PostgreSQL error code 23505 to ApiError status 409.
  it('createCategory maps unique violation to 409', async () => {
    const client = createMockClient({ insertError: { code: '23505', message: 'duplicate' } });
    await expect(createCategory(client, { name: 'Dup' })).rejects.toMatchObject({ status: 409 });
  });

  // 6. createCategory maps other database errors to ApiError status 500.
  it('createCategory maps other DB errors to 500', async () => {
    const client = createMockClient({ insertError: { code: 'XYZ', message: 'boom' } });
    await expect(createCategory(client, { name: 'Err' })).rejects.toMatchObject({ status: 500 });
  });

  // 7. updateCategory filters by both category id and shop_id.
  it('updateCategory filters by id and shop_id', async () => {
    const updates = { name: 'Updated' };
    const updated = { id: 'cat-1', shop_id: 'shop-uuid', ...updates };
    const client = createMockClient({ updateResult: updated });
    const result = await updateCategory(client, 'shop-uuid', 'cat-1', updates);
    expect(result).toEqual(updated);
    // Verify that the two eq calls were made in order.
    expect(client.__calls.eq).toEqual([
      { col: 'id', val: 'cat-1' },
      { col: 'shop_id', val: 'shop-uuid' },
    ]);
  });

  // 8. updateCategory maps a missing category to ApiError status 404.
  it('updateCategory returns 404 when category not found', async () => {
    const client = createMockClient({ updateResult: null });
    await expect(
      updateCategory(client, 'shop-uuid', 'nonexistent', { name: 'Nope' })
    ).rejects.toMatchObject({ status: 404 });
  });

  // 9. updateCategory maps duplicate conflicts to ApiError status 409.
  it('updateCategory maps duplicate conflict to 409', async () => {
    const client = createMockClient({ updateError: { code: '23505', message: 'dup' } });
    await expect(
      updateCategory(client, 'shop-uuid', 'cat-1', { name: 'Dup' })
    ).rejects.toMatchObject({ status: 409 });
  });
});
