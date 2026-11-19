// Supplier Association Service Tests
import { describe, it, expect, vi } from 'vitest';
import {
  listSupplierProducts,
  createSupplierProduct,
  updateSupplierProduct,
  deleteSupplierProduct,
} from './supplierAssociationService.js';
import { ApiError } from '../errors/ApiError.js';

// Helper to create a mock Supabase client with specific behaviours
function mockClient({
  listResult,
  listError,
  createResult,
  createError,
  updateResult,
  updateError,
  deleteResult,
  deleteError,
} = {}) {
  return {
    from: vi.fn((table) => {
      if (table === 'product_suppliers') {
        return {
          // LIST
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                // final data for list
                data: listResult,
                error: listError,
              })),
            })),
          })),
          // CREATE
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: createResult, error: createError })),
            })),
          })),
          // UPDATE
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => ({ data: updateResult, error: updateError })),
                  })),
                })),
              })),
            })),
          })),
          // DELETE
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => ({ data: deleteResult, error: deleteError })),
                  })),
                })),
              })),
            })),
          })),
        };
      }
      return {};
    }),
  };
}

describe('Supplier Association Service', () => {
  const shopId = '11111111-1111-1111-1111-111111111111';
  const supplierId = '22222222-2222-2222-2222-222222222222';
  const productId = '33333333-3333-3333-3333-333333333333';

  it('listSupplierProducts returns data', async () => {
    const client = mockClient({ listResult: [{ id: 'a' }], listError: null });
    const data = await listSupplierProducts(client, shopId, supplierId);
    expect(data).toEqual([{ id: 'a' }]);
  });

  it('createSupplierProduct succeeds', async () => {
    const payload = { shop_id: shopId, product_id: productId };
    const client = mockClient({ createResult: { id: 'new' }, createError: null });
    const data = await createSupplierProduct(client, payload, supplierId);
    expect(data).toEqual({ id: 'new' });
  });

  it('createSupplierProduct duplicate throws 409', async () => {
    const payload = { shop_id: shopId, product_id: productId };
    const error = { code: '23505' };
    const client = mockClient({ createResult: null, createError: error });
    await expect(createSupplierProduct(client, payload, supplierId)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('updateSupplierProduct succeeds', async () => {
    const updates = { supplier_sku: 'sku-123' };
    const client = mockClient({ updateResult: { id: 'upd' }, updateError: null });
    const data = await updateSupplierProduct(client, shopId, supplierId, productId, updates);
    expect(data).toEqual({ id: 'upd' });
  });

  it('updateSupplierProduct not found throws 404', async () => {
    const error = { code: 'PGRST116' };
    const client = mockClient({ updateResult: null, updateError: error });
    await expect(
      updateSupplierProduct(client, shopId, supplierId, productId, {}),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('deleteSupplierProduct succeeds', async () => {
    const client = mockClient({ deleteResult: { id: 'del' }, deleteError: null });
    const data = await deleteSupplierProduct(client, shopId, supplierId, productId);
    expect(data).toEqual({ id: 'del' });
  });

  it('deleteSupplierProduct not found throws 404', async () => {
    const error = { code: 'PGRST116' };
    const client = mockClient({ deleteResult: null, deleteError: error });
    await expect(
      deleteSupplierProduct(client, shopId, supplierId, productId),
    ).rejects.toMatchObject({ status: 404 });
  });
});
