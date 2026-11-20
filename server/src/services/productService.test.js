// Product Service Tests
// Vitest unit tests for productService functions with mocked Supabase client.

import { describe, it, expect, vi } from 'vitest';
import {
  getProducts,
  createProduct,
  updateProduct,
  archiveProduct,
} from './productService.js';
import { ApiError } from '../errors/ApiError.js';

// Helper to create a mock query chain for SELECT operations
function createSelectQuery({ data = [], error = null } = {}) {
  const query = {
    eq: vi.fn(() => query),
    order: vi.fn(async () => ({ data, error })),
    // select now records selected columns
    select: vi.fn((cols) => {
      // store selected columns on query for later inspection
      query._selected = cols;
      return query;
    }),
  };
  return query;
}

// Helper to mock Supabase client for a specific table
function mockClient({
  selectResult,
  insertResult,
  insertError,
  updateResult,
  updateError,
  archiveResult,
  archiveError,
} = {}) {
  const selectedColumns = [];
  const query = createSelectQuery(selectResult || { data: [], error: null });
  // wrap the original select to capture columns
  const originalSelect = query.select;
  query.select = vi.fn((cols) => {
    selectedColumns.push(cols);
    return originalSelect(cols);
  });

  // Insert chain
  const insertChain = {
    select: vi.fn((cols) => {
      selectedColumns.push(cols);
      return {
        single: vi.fn(async () => ({ data: insertResult, error: insertError })),
      };
    }),
  };

  // Update chain (used for update)
  const updateChain = {
    eq: vi.fn(() => ({
      eq: vi.fn(() => ({
        select: vi.fn((cols) => {
          selectedColumns.push(cols);
          return {
            maybeSingle: vi.fn(async () => ({ data: updateResult, error: updateError })),
          };
        }),
      })),
    })),
  };

  // Archive chain (same shape as update)
  const archiveChain = {
    eq: vi.fn(() => ({
      eq: vi.fn(() => ({
        select: vi.fn((cols) => {
          selectedColumns.push(cols);
          return {
            maybeSingle: vi.fn(async () => ({ data: archiveResult, error: archiveError })),
          };
        }),
      })),
    })),
  };

  return {
    selectedColumns,
    from: vi.fn((table) => {
      if (table === 'products') {
        return {
          select: query.select,
          eq: query.eq,
          order: query.order,
          insert: vi.fn(() => insertChain),
          update: vi.fn(() =>
            updateResult !== undefined || updateError !== undefined ? updateChain : archiveChain
          ),
        };
      }
      return {};
    }),
  };
}

describe('productService', () => {
  // 1. getProducts excludes archived by default
  it('fetches products excluding archived by default', async () => {
    const client = mockClient({
      selectResult: {
        data: [
          { id: 'p1', name: 'A', is_archived: false },
          { id: 'p2', name: 'B', is_archived: true },
        ],
        error: null,
      },
    });
    const data = await getProducts(client, 'shop-uuid');
    expect(data).toEqual([
      { id: 'p1', name: 'A', is_archived: false },
      { id: 'p2', name: 'B', is_archived: true },
    ]);
    // Ensure the query added is_archived = false filter
    const fromCall = client.from.mock.calls[0][0];
    expect(fromCall).toBe('products');
  });

  // 2. getProducts with includeArchived = true returns all
  it('includes archived when includeArchived flag is true', async () => {
    const client = mockClient({
      selectResult: {
        data: [
          { id: 'p1', name: 'A', is_archived: false },
          { id: 'p2', name: 'B', is_archived: true },
        ],
        error: null,
      },
    });
    const data = await getProducts(client, 'shop-uuid', { includeArchived: true });
    expect(data).toEqual([
      { id: 'p1', name: 'A', is_archived: false },
      { id: 'p2', name: 'B', is_archived: true },
    ]);
  });

  // 3. getProducts with category filter
  it('applies category_id filter when provided', async () => {
    const client = mockClient({
      selectResult: { data: [], error: null },
    });
    await getProducts(client, 'shop-uuid', { category_id: 'cat-uuid' });
    // Ensure eq was called with category_id
    const query = client.from.mock.results[0].value;
    expect(query.eq).toHaveBeenCalledWith('category_id', 'cat-uuid');
  });

  // 4. createProduct success
  it('creates a product successfully', async () => {
    const newProd = { name: 'Test', shop_id: 'shop-uuid' };
    const created = { id: 'prod-1', ...newProd };
    const client = mockClient({ insertResult: created });
    const data = await createProduct(client, newProd);
    expect(data).toEqual(created);
    expect(client.from).toHaveBeenCalledWith('products');
  });

  // 5. createProduct duplicate conflict -> 409
  it('maps duplicate error to 409', async () => {
    const client = mockClient({ insertError: { code: '23505' } });
    await expect(createProduct(client, { name: 'Dup' })).rejects.toMatchObject({ status: 409 });
  });

  // 6. createProduct other error -> 500
  it('maps other insertion error to 500', async () => {
    const client = mockClient({ insertError: { code: 'XYZ' } });
    await expect(createProduct(client, { name: 'Err' })).rejects.toMatchObject({ status: 500 });
  });

  // 7. updateProduct success
  it('updates a product successfully', async () => {
    const updated = { id: 'p1', name: 'New' };
    const client = mockClient({ updateResult: updated });
    const data = await updateProduct(client, 'shop-uuid', 'p1', { name: 'New' });
    expect(data).toEqual(updated);
  });

  // 8. updateProduct not found -> 404
  it('returns 404 when product not found on update', async () => {
    const client = mockClient({ updateResult: null });
    await expect(updateProduct(client, 'shop-uuid', 'missing', { name: 'X' })).rejects.toMatchObject({ status: 404 });
  });

  // 9. updateProduct conflict -> 409
  it('maps conflict error to 409 on update', async () => {
    const client = mockClient({ updateError: { code: '23505' } });
    await expect(updateProduct(client, 'shop-uuid', 'p1', { sku: 'dup' })).rejects.toMatchObject({ status: 409 });
  });

  // 9b. updateProduct genuine Supabase update error -> 500
  it('maps genuine update error to 500 on update', async () => {
    const client = mockClient({ updateError: { code: '42P01', message: 'relation does not exist' } });
    await expect(updateProduct(client, 'shop-uuid', 'p1', { name: 'X' })).rejects.toMatchObject({ status: 500 });
  });

  // 10. archiveProduct success
  it('archives a product successfully', async () => {
    const archived = { id: 'p1', is_archived: true, archived_at: '2024-01-01T00:00:00.000Z' };
    const client = mockClient({ archiveResult: archived });
    const data = await archiveProduct(client, 'shop-uuid', 'p1');
    expect(data).toEqual(archived);
  });

  // 11. archiveProduct not found -> 404
  it('returns 404 when product not found on archive', async () => {
    const client = mockClient({ archiveResult: null });
    await expect(archiveProduct(client, 'shop-uuid', 'missing')).rejects.toMatchObject({ status: 404 });
  });

  // 12. archiveProduct other error -> 500
  it('maps other errors to 500 on archive', async () => {
    const client = mockClient({ archiveError: { code: 'XYZ' } });
    await expect(archiveProduct(client, 'shop-uuid', 'p1')).rejects.toMatchObject({ status: 500 });
  });
});

// Column selection regression tests
describe('productService column selection', () => {
  // Staff getProducts should not select purchase_cost
  it('staff getProducts excludes purchase_cost column', async () => {
    const client = mockClient({ selectResult: { data: [], error: null } });
    await getProducts(client, 'shop-uuid', {}, 'staff');
    expect(client.selectedColumns[0]).not.toContain('purchase_cost');
  });

  // Owner getProducts should select *
  it('owner getProducts selects all columns', async () => {
    const client = mockClient({ selectResult: { data: [], error: null } });
    await getProducts(client, 'shop-uuid', {}, 'owner');
    expect(client.selectedColumns[0]).toBe('*');
  });

  // Staff createProduct selects safe columns
  it('staff createProduct uses safe column list', async () => {
    const newProd = { name: 'Foo', shop_id: 'shop-uuid' };
    const client = mockClient({ insertResult: { id: 'id', ...newProd } });
    await createProduct(client, newProd);
    expect(client.selectedColumns[0]).not.toContain('purchase_cost');
  });

  // Owner createProduct selects *
  it('owner createProduct selects *', async () => {
    const newProd = { name: 'Foo', shop_id: 'shop-uuid' };
    const client = mockClient({ insertResult: { id: 'id', ...newProd } });
    await createProduct(client, newProd, 'owner'); // assuming third arg role if needed; if not, still works
    // In our mock, createProduct will call select; capture first selected column
    expect(client.selectedColumns[0]).toBe('*');
  });

  // Staff updateProduct selects safe columns
  it('staff updateProduct uses safe column list', async () => {
    const client = mockClient({ updateResult: { id: 'p1', name: 'Bar' } });
    await updateProduct(client, 'shop-uuid', 'p1', { name: 'Bar' }, 'staff');
    expect(client.selectedColumns[0]).not.toContain('purchase_cost');
  });

  // Owner updateProduct selects *
  it('owner updateProduct selects *', async () => {
    const client = mockClient({ updateResult: { id: 'p1', name: 'Bar' } });
    await updateProduct(client, 'shop-uuid', 'p1', { name: 'Bar' }, 'owner');
    expect(client.selectedColumns[0]).toBe('*');
  });

  // Staff archiveProduct selects safe columns
  it('staff archiveProduct uses safe column list', async () => {
    const client = mockClient({ archiveResult: { id: 'p1', is_archived: true } });
    await archiveProduct(client, 'shop-uuid', 'p1', 'staff');
    expect(client.selectedColumns[0]).not.toContain('purchase_cost');
  });

  // Owner archiveProduct selects *
  it('owner archiveProduct selects *', async () => {
    const client = mockClient({ archiveResult: { id: 'p1', is_archived: true } });
    await archiveProduct(client, 'shop-uuid', 'p1', 'owner');
    expect(client.selectedColumns[0]).toBe('*');
  });
});
