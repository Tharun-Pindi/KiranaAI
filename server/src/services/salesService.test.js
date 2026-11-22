import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSale,
  getSaleById,
  getSales,
  getSaleProducts,
} from './salesService.js';

const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';
const saleId = 'b2222222-2222-4222-8222-222222222222';
const userId = 'c3333333-3333-4333-8333-333333333333';

function makeReadQuery(result) {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    maybeSingle: vi.fn(),
  };

  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockResolvedValue(result);
  query.maybeSingle.mockResolvedValue(result);

  return query;
}

function makeSaleInput(overrides = {}) {
  return {
    shop_id: shopId,
    invoice_number: 'INV-2026-001',
    items: [
      {
        product_id: 'dcbf4f09-2fb7-43b4-9f48-08f050136a0f',
        quantity: 2,
        line_discount: 5,
      },
    ],
    payment_method: 'cash',
    payment_status: 'paid',
    notes: 'Counter sale',
    idempotency_key: 'sale-key-001',
    ...overrides,
  };
}

function makeRpcClient(error) {
  return {
    rpc: vi.fn().mockResolvedValue({
      data: null,
      error,
    }),
  };
}

async function expectCreateSaleError(error, expectedStatus, expectedCode) {
  const serviceClient = makeRpcClient(error);

  try {
    await createSale(serviceClient, makeSaleInput(), userId);
    throw new Error('Expected createSale to reject');
  } catch (actualError) {
    expect(actualError.status).toBe(expectedStatus);
    expect(actualError.code).toBe(expectedCode);
    expect(actualError.name).toBe('ApiError');
  }
}

describe('Sales service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getSales', () => {
    it('retrieves sales for the requested shop', async () => {
      const sales = [{
        id: saleId,
        shop_id: shopId,
        sale_items: [{ unit_cost: 4.5 }],
      }];
      const query = makeReadQuery({ data: sales, error: null });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      const result = await getSales(userClient, shopId, { role: 'owner' });

      expect(result).toEqual(sales);
      expect(userClient.from).toHaveBeenCalledWith('sales');
      expect(query.select).toHaveBeenCalledWith('*, sale_items(*)');
      expect(query.eq).toHaveBeenCalledWith('shop_id', shopId);
      expect(query.order).toHaveBeenCalledWith('created_at', {
        ascending: false,
      });
    });

    it('does not select or return sale item costs for staff', async () => {
      const query = makeReadQuery({
        data: [{
          id: saleId,
          shop_id: shopId,
          sale_items: [{ id: 'item-1', unit_cost: 4.5, line_total: 12 }],
        }],
        error: null,
      });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      const result = await getSales(userClient, shopId, { role: 'staff' });

      expect(query.select).toHaveBeenCalledWith(
        '*, sale_items(id, sale_id, shop_id, product_id, product_name, product_sku, unit, quantity, unit_selling_price, line_discount, line_tax, line_total, created_at)',
      );
      expect(result[0].sale_items[0]).not.toHaveProperty('unit_cost');
      expect(result[0].sale_items[0].line_total).toBe(12);
    });

    it('returns an empty array when the shop has no sales', async () => {
      const query = makeReadQuery({ data: null, error: null });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      await expect(getSales(userClient, shopId)).resolves.toEqual([]);
    });

    it('does not expose database errors when retrieving sales', async () => {
      const query = makeReadQuery({
        data: null,
        error: { message: 'internal database details' },
      });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      await expect(getSales(userClient, shopId)).rejects.toThrow(
        'Unable to retrieve sales',
      );
    });
  });

  describe('getSaleById', () => {
    it('retrieves a sale by both shop ID and sale ID', async () => {
      const sale = {
        id: saleId,
        shop_id: shopId,
        sale_items: [{ unit_cost: 4.5 }],
      };
      const query = makeReadQuery({ data: sale, error: null });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      const result = await getSaleById(userClient, shopId, saleId, {
        role: 'owner',
      });

      expect(result).toEqual(sale);
      expect(query.select).toHaveBeenCalledWith('*, sale_items(*)');
      expect(query.eq).toHaveBeenNthCalledWith(1, 'shop_id', shopId);
      expect(query.eq).toHaveBeenNthCalledWith(2, 'id', saleId);
      expect(query.maybeSingle).toHaveBeenCalledOnce();
    });

    it('omits sale item costs for staff', async () => {
      const query = makeReadQuery({
        data: {
          id: saleId,
          shop_id: shopId,
          sale_items: [{ id: 'item-1', unit_cost: 4.5, line_total: 12 }],
        },
        error: null,
      });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      const result = await getSaleById(userClient, shopId, saleId, {
        role: 'staff',
      });

      expect(result.sale_items[0]).not.toHaveProperty('unit_cost');
      expect(result.sale_items[0].line_total).toBe(12);
    });

    it('returns 404 when the requested sale does not exist', async () => {
      const query = makeReadQuery({ data: null, error: null });
      const userClient = {
        from: vi.fn().mockReturnValue(query),
      };

      await expect(
        getSaleById(userClient, shopId, saleId),
      ).rejects.toMatchObject({
        status: 404,
        code: 'sale_not_found',
      });
    });
  });

  describe('getSaleProducts', () => {
  const products = [
    { id: 'p1', name: 'Apple', sku: 'A1', unit: 'kg', selling_price: 10 },
    { id: 'p2', name: 'Banana', sku: 'B1', unit: 'kg', selling_price: 5 },
  ];

  it('retrieves products with correct query and returns data', async () => {
    const query = makeReadQuery({ data: products, error: null });
    const userClient = { from: vi.fn().mockReturnValue(query) };

    const result = await getSaleProducts(userClient, shopId);

    expect(result).toEqual(products);
    expect(userClient.from).toHaveBeenCalledWith('products');
    expect(query.select).toHaveBeenCalledWith('id, name, sku, unit, selling_price');
    expect(query.eq).toHaveBeenNthCalledWith(1, 'shop_id', shopId);
    expect(query.eq).toHaveBeenNthCalledWith(2, 'is_archived', false);
    expect(query.order).toHaveBeenCalledWith('name', { ascending: true });
  });

  it('returns empty array when data is null', async () => {
    const query = makeReadQuery({ data: null, error: null });
    const userClient = { from: vi.fn().mockReturnValue(query) };
    await expect(getSaleProducts(userClient, shopId)).resolves.toEqual([]);
  });

  it('converts database errors to ApiError with proper code and status', async () => {
    const query = makeReadQuery({ data: null, error: { message: 'db error' } });
    const userClient = { from: vi.fn().mockReturnValue(query) };
    await expect(getSaleProducts(userClient, shopId)).rejects.toMatchObject({
      status: 500,
      code: 'sales_products_read_failed',
    });
  });
});

describe('createSale', () => {
    it('creates a sale through the create_sale RPC with the expected arguments', async () => {
      const saleInput = makeSaleInput();
      const saleResult = { id: saleId, invoice_number: 'INV-2026-001' };
      const serviceClient = {
        rpc: vi.fn().mockResolvedValue({
          data: saleResult,
          error: null,
        }),
      };

      const result = await createSale(serviceClient, saleInput, userId);

      expect(result).toEqual(saleResult);
      expect(serviceClient.rpc).toHaveBeenCalledWith('create_sale', {
        p_shop_id: shopId,
        p_invoice_number: 'INV-2026-001',
        p_items: saleInput.items,
        p_payment_method: 'cash',
        p_payment_status: 'paid',
        p_notes: 'Counter sale',
        p_idempotency_key: 'sale-key-001',
        p_actor_user_id: userId,
      });
    });

    it('passes null when sale notes are omitted', async () => {
      const serviceClient = {
        rpc: vi.fn().mockResolvedValue({
          data: { id: saleId },
          error: null,
        }),
      };

      await createSale(
        serviceClient,
        makeSaleInput({
          notes: undefined,
          payment_method: 'upi',
          payment_status: 'pending',
        }),
        userId,
      );

      expect(serviceClient.rpc).toHaveBeenCalledWith(
        'create_sale',
        expect.objectContaining({ p_notes: null }),
      );
    });

    it('maps insufficient inventory to HTTP 409', async () => {
      await expectCreateSaleError(
        { message: 'Insufficient inventory for the requested deduction' },
        409,
        'sale_conflict',
      );
    });

    it('maps actor mismatch to HTTP 401', async () => {
      await expectCreateSaleError(
        { message: 'Actor does not match the authenticated user' },
        401,
        'unauthorized',
      );
    });

    it('maps a missing actor to HTTP 401', async () => {
      await expectCreateSaleError(
        { message: 'Actor is required when no JWT is present' },
        401,
        'unauthorized',
      );
    });

    it('maps an actor who is neither owner nor staff to HTTP 403', async () => {
      await expectCreateSaleError(
        { message: 'Actor is neither the shop owner nor active staff' },
        403,
        'forbidden',
      );
    });

    it('maps missing stock movement permission to HTTP 403', async () => {
      await expectCreateSaleError(
        { message: 'Staff member lacks permission for this stock movement' },
        403,
        'forbidden',
      );
    });

    it('maps a missing shop to HTTP 404', async () => {
      await expectCreateSaleError(
        { message: 'Shop does not exist' },
        404,
        'sale_resource_not_found',
      );
    });

    it('maps a product belonging to another shop to HTTP 404', async () => {
      await expectCreateSaleError(
        { message: 'Product does not belong to the requested shop' },
        404,
        'sale_resource_not_found',
      );
    });

    it('maps an archived product to HTTP 409', async () => {
      await expectCreateSaleError(
        { message: 'Product is archived and cannot be sold' },
        409,
        'sale_conflict',
      );
    });

    it('maps idempotency key reuse with a different payload to HTTP 409', async () => {
      await expectCreateSaleError(
        { message: 'Idempotency key reuse with different payload' },
        409,
        'sale_conflict',
      );
    });

    it('maps a duplicate invoice or unique constraint violation to HTTP 409', async () => {
      await expectCreateSaleError(
        {
          code: '23505',
          message: 'duplicate key value violates unique constraint',
        },
        409,
        'sale_conflict',
      );
    });

    it('maps invalid quantity to HTTP 400', async () => {
      await expectCreateSaleError(
        { message: 'Quantity must be positive' },
        400,
        'invalid_sale',
      );
    });

    it('maps invalid line discount to HTTP 400', async () => {
      await expectCreateSaleError(
        { message: 'Invalid line discount' },
        400,
        'invalid_sale',
      );
    });

    it('maps invalid payment method to HTTP 400', async () => {
      await expectCreateSaleError(
        { message: 'Invalid payment method' },
        400,
        'invalid_sale',
      );
    });

    it.each([
      'Stock movement has no batch',
      'Batch cost is missing',
      'Allocated quantity does not match requested quantity',
      'No stock was allocated',
    ])('maps internal inventory invariant "%s" to HTTP 500', async (message) => {
      await expectCreateSaleError(
        { message },
        500,
        'sale_creation_failed',
      );
    });
  });
});