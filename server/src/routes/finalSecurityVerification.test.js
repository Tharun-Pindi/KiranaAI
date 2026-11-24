import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const shopA = '11111111-1111-4111-8111-111111111111';
const shopB = '22222222-2222-4222-8222-222222222222';
const ownerA = 'aaaa1111-1111-4111-8111-111111111111';
const ownerB = 'bbbb2222-2222-4222-8222-222222222222';
const staffUserId = 'cccc3333-3333-4333-8333-333333333333';

const productIdA = '33333333-3333-4333-8333-333333333333';
const productIdB = '44444444-4444-4444-8444-444444444444';
const categoryIdA = '12121212-1212-4212-8212-121212121212';
const supplierIdA = '55555555-5555-4555-8555-555555555555';
const supplierIdB = '66666666-6666-4666-8666-666666666666';
const purchaseIdA = '77777777-7777-4777-8777-777777777777';
const purchaseIdB = '88888888-8888-4888-8888-888888888888';
const receiptIdA = '23232323-2323-4323-8323-232323232323';
const attachmentIdA = '34343434-3434-4343-8343-343434343434';
const saleIdA = '99999999-9999-4999-8999-999999999999';
const saleIdB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function pickColumns(obj, columns) {
  if (!obj || typeof obj !== 'object') return obj;
  if (!columns || columns === '*' || columns.includes('*')) {
    return { ...obj };
  }
  const keys = columns
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => (k.includes(':') ? k.split(':')[0].trim() : k.includes('(') ? k.split('(')[0].trim() : k));

  const result = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      result[key] = obj[key];
    }
  }
  return result;
}

function createQueryChain(initialData, selectedCols = '*') {
  let currentData = initialData;
  let cols = selectedCols;

  const chain = {
    select: vi.fn((c) => {
      cols = c;
      return chain;
    }),
    insert: vi.fn((payload) => {
      currentData = payload;
      return chain;
    }),
    update: vi.fn((updates) => {
      if (Array.isArray(currentData)) {
        currentData = currentData.map((item) => ({ ...item, ...updates }));
      } else if (currentData) {
        currentData = { ...currentData, ...updates };
      }
      return chain;
    }),
    delete: vi.fn(() => {
      return chain;
    }),
    eq: vi.fn((col, val) => {
      if (Array.isArray(currentData)) {
        currentData = currentData.filter((item) => item[col] === val);
      } else if (currentData && currentData[col] !== val) {
        currentData = null;
      }
      return chain;
    }),
    in: vi.fn((col, vals) => {
      if (Array.isArray(currentData)) {
        currentData = currentData.filter((item) => vals.includes(item[col]));
      }
      return chain;
    }),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(async () => {
      const item = Array.isArray(currentData) ? currentData[0] : currentData;
      if (!item) return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      return { data: pickColumns(item, cols), error: null };
    }),
    maybeSingle: vi.fn(async () => {
      const item = Array.isArray(currentData) ? currentData[0] : currentData;
      return { data: item ? pickColumns(item, cols) : null, error: null };
    }),
    then: (resolve) => {
      const data = Array.isArray(currentData)
        ? currentData.map((item) => pickColumns(item, cols))
        : currentData
        ? pickColumns(currentData, cols)
        : [];
      return resolve({ data, error: null });
    },
  };

  return chain;
}

function buildMockServiceClient(dbState) {
  return {
    from: vi.fn((table) => {
      if (table === 'shops') {
        const shops = Object.values(dbState.shops || {});
        return createQueryChain(shops);
      }

      if (table === 'shop_members') {
        const members = Object.values(dbState.members || {});
        return createQueryChain(members);
      }

      if (table === 'products') {
        const products = Object.values(dbState.products || {});
        return createQueryChain(products);
      }

      if (table === 'product_batches') {
        const batches = Object.values(dbState.batches || {});
        return createQueryChain(batches);
      }

      if (table === 'stock_movements') {
        const movements = Object.values(dbState.movements || {});
        return createQueryChain(movements);
      }

      if (table === 'suppliers') {
        const suppliers = Object.values(dbState.suppliers || {});
        return createQueryChain(suppliers);
      }

      if (table === 'product_suppliers') {
        const assocs = Object.values(dbState.productSuppliers || {});
        return createQueryChain(assocs);
      }

      if (table === 'categories') {
        const categories = Object.values(dbState.categories || {});
        return createQueryChain(categories);
      }

      if (table === 'purchases') {
        const purchases = Object.values(dbState.purchases || {});
        return createQueryChain(purchases);
      }

      if (table === 'purchase_items') {
        const items = Object.values(dbState.purchaseItems || {});
        return createQueryChain(items);
      }

      if (table === 'purchase_receipts') {
        const receipts = Object.values(dbState.purchaseReceipts || {});
        return createQueryChain(receipts);
      }

      if (table === 'purchase_receipt_attachments') {
        const attachments = Object.values(dbState.purchaseReceiptAttachments || {});
        return createQueryChain(attachments);
      }

      if (table === 'sales') {
        const sales = Object.values(dbState.sales || {});
        return createQueryChain(sales);
      }

      return createQueryChain([]);
    }),

    rpc: vi.fn(async (func) => {
      if (func === 'create_sale') {
        return { data: { id: saleIdA, idempotent_replay: false }, error: null };
      }
      if (func === 'create_purchase_order') {
        return { data: { id: purchaseIdA, purchase_order_number: 'PO-TEST', total_amount: 500 }, error: null };
      }
      return { data: null, error: null };
    }),
  };
}

describe('Final Staff Security Verification Suite', () => {
  const allPermissions = {
    products: { manage: true },
    inventory: { view: true, receive: true, adjust: true, damage: true, reconcile: true },
    sales: { view: true, create: true, return: true },
    purchases: { view: true, create: true, return: true },
    suppliers: { manage: true },
  };

  const sampleProductA = {
    id: productIdA,
    shop_id: shopA,
    name: 'Rice 5kg',
    sku: 'RICE-A',
    unit: 'bag',
    selling_price: 250,
    purchase_cost: 200,
    purchase_cost_configured: true,
    is_archived: false,
  };

  const sampleProductB = {
    id: productIdB,
    shop_id: shopB,
    name: 'Oil 1L',
    sku: 'OIL-B',
    unit: 'bottle',
    selling_price: 150,
    purchase_cost: 110,
    purchase_cost_configured: true,
    is_archived: false,
  };

  const sampleSupplierA = {
    id: supplierIdA,
    shop_id: shopA,
    name: 'Supplier A',
    is_active: true,
  };

  const sampleSupplierB = {
    id: supplierIdB,
    shop_id: shopB,
    name: 'Supplier B',
    is_active: true,
  };

  const samplePurchaseA = {
    id: purchaseIdA,
    shop_id: shopA,
    supplier_id: supplierIdA,
    purchase_order_number: 'PO-A-001',
    status: 'ordered',
    total_amount: 1000,
    ordered_at: new Date().toISOString(),
  };

  const samplePurchaseB = {
    id: purchaseIdB,
    shop_id: shopB,
    supplier_id: supplierIdB,
    purchase_order_number: 'PO-B-001',
    status: 'ordered',
    total_amount: 2500,
    ordered_at: new Date().toISOString(),
  };

  const sampleSaleA = {
    id: saleIdA,
    shop_id: shopA,
    invoice_number: 'INV-A-001',
    total: 300,
    sale_items: [
      {
        id: 'si-1',
        sale_id: saleIdA,
        shop_id: shopA,
        product_id: productIdA,
        product_name: 'Rice 5kg',
        quantity: 1,
        unit_selling_price: 250,
        unit_cost: 200,
        line_total: 250,
      },
    ],
  };

  const sampleSaleB = {
    id: saleIdB,
    shop_id: shopB,
    invoice_number: 'INV-B-001',
    total: 150,
    sale_items: [
      {
        id: 'si-2',
        sale_id: saleIdB,
        shop_id: shopB,
        product_id: productIdB,
        product_name: 'Oil 1L',
        quantity: 1,
        unit_selling_price: 150,
        unit_cost: 110,
        line_total: 150,
      },
    ],
  };

  const sampleCategoryA = {
    id: categoryIdA,
    shop_id: shopA,
    name: 'Grains',
    is_active: true,
  };

  const createSecurityApp = (overrides = {}) => {
    const dbState = {
      shops: {
        [shopA]: { id: shopA, owner_id: ownerA },
        [shopB]: { id: shopB, owner_id: ownerB },
      },
      members: {
        [`${shopA}:${staffUserId}`]: {
          shop_id: shopA,
          user_id: staffUserId,
          role: 'staff',
          permissions: allPermissions,
        },
        ...overrides.members,
      },
      categories: {
        [categoryIdA]: sampleCategoryA,
      },
      products: {
        [productIdA]: sampleProductA,
        [productIdB]: sampleProductB,
      },
      suppliers: {
        [supplierIdA]: sampleSupplierA,
        [supplierIdB]: sampleSupplierB,
      },
      productSuppliers: {
        [`${shopA}:${supplierIdA}:${productIdA}`]: {
          shop_id: shopA,
          supplier_id: supplierIdA,
          product_id: productIdA,
          supplier_sku: 'SKU-A',
          last_purchase_cost: 195,
          is_preferred: true,
        },
      },
      purchases: {
        [purchaseIdA]: samplePurchaseA,
        [purchaseIdB]: samplePurchaseB,
      },
      purchaseItems: {
        'pi-1': {
          id: 'pi-1',
          purchase_id: purchaseIdA,
          shop_id: shopA,
          product_id: productIdA,
          ordered_quantity: 5,
          received_quantity: 0,
          unit_cost: 200,
          line_total: 1000,
        },
      },
      purchaseReceipts: {
        [receiptIdA]: {
          id: receiptIdA,
          purchase_id: purchaseIdA,
          shop_id: shopA,
        },
      },
      purchaseReceiptAttachments: {
        [attachmentIdA]: {
          id: attachmentIdA,
          receipt_id: receiptIdA,
          shop_id: shopA,
          purchase_id: purchaseIdA,
          file_name: 'receipt.pdf',
          mime_type: 'application/pdf',
          size_bytes: 1024,
          storage_path: `${shopA}/${purchaseIdA}/${receiptIdA}/${attachmentIdA}.pdf`,
        },
      },
      batches: {
        'b-1': {
          id: 'b-1',
          shop_id: shopA,
          product_id: productIdA,
          unit_purchase_cost: 200,
          current_available_quantity: 10,
        },
      },
      movements: {
        'm-1': {
          id: 'm-1',
          shop_id: shopA,
          product_id: productIdA,
          unit_cost: 200,
          quantity_change: 10,
        },
      },
      sales: {
        [saleIdA]: sampleSaleA,
        [saleIdB]: sampleSaleB,
      },
      ...overrides,
    };

    const authClient = {
      auth: {
        getUser: vi.fn(async (token) => {
          if (token === 'staff-token') {
            return { data: { user: { id: staffUserId } }, error: null };
          }
          if (token === 'owner-token') {
            return { data: { user: { id: ownerA } }, error: null };
          }
          return { data: null, error: new Error('Invalid token') };
        }),
      },
    };

    const mockStorage = {
      generateUploadUrl: vi.fn(async () => ({ signedUrl: 'https://mock.storage/upload', token: 'tok' })),
      generateDownloadUrl: vi.fn(async () => 'https://mock.storage/download-signed'),
      getObjectMetadata: vi.fn(async () => ({ sizeBytes: 1024, mimeType: 'application/pdf' })),
      verifyObjectExists: vi.fn(async () => true),
      createSignedUploadUrl: vi.fn(async () => ({ uploadUrl: 'https://mock.storage/upload', storagePath: 'path' })),
      createSignedReadUrl: vi.fn(async () => 'https://mock.storage/download-signed'),
    };

    const serviceClient = buildMockServiceClient(dbState);
    const getUserClient = vi.fn((token) => serviceClient);

    const app = createApp({
      authClient,
      serviceClient,
      getUserClient,
      storage: mockStorage,
      clientUrl: 'http://localhost:5173',
    });

    return { app, serviceClient, dbState, storage: mockStorage };
  };

  // ---------------------------------------------------------------------------
  // Check 1: Shop Isolation
  // ---------------------------------------------------------------------------
  describe('Check 1: Shop Isolation', () => {
    it('rejects staff from reading products of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/products?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('rejects staff from reading inventory batches of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('rejects staff from reading stock movements of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('rejects staff from reading suppliers of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/suppliers?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('rejects staff from reading purchases of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('rejects staff from reading sales of another shop (Shop B)', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/sales?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(403);
    });

    it('returns 404 when staff targets a product from Shop B using authorized shop_id=Shop A', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .patch(`/api/v1/products/${productIdB}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .send({ selling_price: 999 });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('product_not_found');
    });

    it('returns 404 when staff targets a supplier from Shop B using authorized shop_id=Shop A', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .patch(`/api/v1/suppliers/${supplierIdB}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .send({ name: 'Cross-Shop Hijack' });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('supplier_not_found');
    });

    it('returns 404 when staff targets a purchase order from Shop B using authorized shop_id=Shop A', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseIdB}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('purchase_not_found');
    });

    it('returns 404 when staff targets a sale from Shop B using authorized shop_id=Shop A', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/sales/${saleIdB}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('sale_not_found');
    });
  });

  // ---------------------------------------------------------------------------
  // Check 2: Purchase-Cost Confidentiality
  // ---------------------------------------------------------------------------
  describe('Check 2: Purchase-Cost Confidentiality', () => {
    it('omits purchase_cost and purchase_cost_configured in product listings for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      res.body.data.forEach((p) => {
        expect(p).not.toHaveProperty('purchase_cost');
        expect(p).not.toHaveProperty('purchase_cost_configured');
      });
    });

    it('rejects staff attempts to supply purchase_cost on product creation', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .post('/api/v1/products')
        .set('Authorization', 'Bearer staff-token')
        .send({
          shop_id: shopA,
          name: 'Sugar 1kg',
          sku: 'SUGAR-1',
          unit: 'kg',
          selling_price: 50,
          purchase_cost: 38,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('purchase_cost_forbidden');
    });

    it('rejects staff attempts to supply purchase_cost on product update', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .patch(`/api/v1/products/${productIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .send({ purchase_cost: 180 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('purchase_cost_forbidden');
    });

    it('omits unit_purchase_cost in inventory batch listings for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      res.body.data.forEach((b) => {
        expect(b).not.toHaveProperty('unit_purchase_cost');
      });
    });

    it('omits unit_cost in stock movement listings for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      res.body.data.forEach((m) => {
        expect(m).not.toHaveProperty('unit_cost');
      });
    });

    it('rejects staff attempts to supply unit_cost on stock movements', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .post('/api/v1/inventory/movements')
        .set('Authorization', 'Bearer staff-token')
        .set('Idempotency-Key', 'a1111111-1111-4111-8111-111111111111')
        .send({
          shop_id: shopA,
          product_id: productIdA,
          movement_type: 'stock_received',
          batch_reference: 'BATCH-SEC-01',
          quantity_change: 10,
          unit_cost: 190,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('unit_cost_forbidden');
    });

    it('omits last_purchase_cost in supplier product associations for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/suppliers/${supplierIdA}/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      res.body.data.forEach((ps) => {
        expect(ps).not.toHaveProperty('last_purchase_cost');
      });
    });

    it('rejects staff attempts to supply last_purchase_cost (even null) on association creation', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .post(`/api/v1/suppliers/${supplierIdA}/products`)
        .set('Authorization', 'Bearer staff-token')
        .send({
          shop_id: shopA,
          product_id: productIdA,
          supplier_sku: 'SUP-RICE',
          last_purchase_cost: null,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    });

    it('rejects staff attempts to supply last_purchase_cost on association update', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .patch(`/api/v1/suppliers/${supplierIdA}/products/${productIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .send({ last_purchase_cost: 210 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('last_purchase_cost_forbidden');
    });

    it('omits total_amount in purchase order lists for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      res.body.data.forEach((po) => {
        expect(po).not.toHaveProperty('total_amount');
      });
    });

    it('omits total_amount, item unit_cost, and line_total in purchase order details for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/purchases/${purchaseIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      expect(res.body.data).not.toHaveProperty('total_amount');
      res.body.data.items.forEach((item) => {
        expect(item).not.toHaveProperty('unit_cost');
        expect(item).not.toHaveProperty('line_total');
      });
    });

    it('rejects staff attempts to supply unit_cost when creating purchase orders', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .post('/api/v1/purchases')
        .set('Authorization', 'Bearer staff-token')
        .send({
          shop_id: shopA,
          supplier_id: supplierIdA,
          purchase_order_number: 'PO-STAFF-1',
          items: [{ product_id: productIdA, ordered_quantity: 5, unit_cost: 150 }],
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('unit_cost_forbidden');
    });

    it('rejects staff attempts to supply line_total when creating purchase orders', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .post('/api/v1/purchases')
        .set('Authorization', 'Bearer staff-token')
        .send({
          shop_id: shopA,
          supplier_id: supplierIdA,
          purchase_order_number: 'PO-STAFF-2',
          items: [{ product_id: productIdA, ordered_quantity: 5, line_total: 750 }],
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('line_total_forbidden');
    });

    it('omits sale item unit_cost in sale details for staff', async () => {
      const { app } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/sales/${saleIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(res.status).toBe(200);
      res.body.data.sale_items.forEach((item) => {
        expect(item).not.toHaveProperty('unit_cost');
      });
    });
  });

  // ---------------------------------------------------------------------------
  // Check 3: Staff Removal Immediate Revocation & Multi-Shop Isolation
  // ---------------------------------------------------------------------------
  describe('Check 3: Staff Removal Immediate Revocation', () => {
    it('immediately prevents access using an already-issued JWT when staff membership is removed from Shop A, while preserving access to Shop B', async () => {
      const membersState = {
        [`${shopA}:${staffUserId}`]: {
          shop_id: shopA,
          user_id: staffUserId,
          role: 'staff',
          permissions: allPermissions,
        },
        [`${shopB}:${staffUserId}`]: {
          shop_id: shopB,
          user_id: staffUserId,
          role: 'staff',
          permissions: allPermissions,
        },
      };

      const { app, dbState } = createSecurityApp({ members: membersState });

      // 1. Initial requests to both shops succeed with the same JWT
      const resA1 = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resA1.status).toBe(200);

      const resB1 = await request(app)
        .get(`/api/v1/products?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resB1.status).toBe(200);

      // 2. Owner removes staff from shopA (membership record removed from database)
      delete dbState.members[`${shopA}:${staffUserId}`];

      // 3. Immediately, request with the SAME already-issued JWT to shopA is rejected with 403
      const resA2 = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resA2.status).toBe(403);
      expect(resA2.body.error.code).toBe('forbidden');

      // 4. Concurrently, request with the SAME JWT to shopB remains unaffected (200 OK)
      const resB2 = await request(app)
        .get(`/api/v1/products?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resB2.status).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // Check 4: Multi-Tenant Authorization Confusion & Conflicting Parameters (SEC-01 to SEC-04)
  // ---------------------------------------------------------------------------
  describe('Check 4: Multi-Tenant Authorization Confusion & Conflicting Parameters (SEC-01 to SEC-04)', () => {
    it('1. GET inventory batches with conflicting body and query shop IDs is rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('product_batches');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('2. GET inventory movements with conflicting body and query shop IDs is rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('stock_movements');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('3. GET products and categories with conflicting body and query shop IDs are rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const resProd = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resProd.status).toBe(400);
      expect(resProd.body.error.code).toBe('invalid_request');
      expect(resProd.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('products');
      expect(serviceClient.from).not.toHaveBeenCalled();

      const resCat = await request(app)
        .get(`/api/v1/categories?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resCat.status).toBe(400);
      expect(resCat.body.error.code).toBe('invalid_request');
      expect(resCat.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('categories');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('4. GET suppliers and supplier products with conflicting body and query shop IDs are rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const resSupp = await request(app)
        .get(`/api/v1/suppliers?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resSupp.status).toBe(400);
      expect(resSupp.body.error.code).toBe('invalid_request');
      expect(resSupp.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('suppliers');
      expect(serviceClient.from).not.toHaveBeenCalled();

      const resSuppProd = await request(app)
        .get(`/api/v1/suppliers/${supplierIdA}/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resSuppProd.status).toBe(400);
      expect(resSuppProd.body.error.code).toBe('invalid_request');
      expect(resSuppProd.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('product_suppliers');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('5. DELETE supplier and supplier-product associations with conflicting body and query shop IDs are rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const resSupp = await request(app)
        .delete(`/api/v1/suppliers/${supplierIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resSupp.status).toBe(400);
      expect(resSupp.body.error.code).toBe('invalid_request');
      expect(resSupp.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('suppliers');
      expect(serviceClient.from).not.toHaveBeenCalled();

      const resAssoc = await request(app)
        .delete(`/api/v1/suppliers/${supplierIdA}/products/${productIdA}?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resAssoc.status).toBe(400);
      expect(resAssoc.body.error.code).toBe('invalid_request');
      expect(resAssoc.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('product_suppliers');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('6. PATCH product archive with conflicting body and query shop IDs is rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const res = await request(app)
        .patch(`/api/v1/products/${productIdA}/archive?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('products');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('7. GET purchases and purchase attachments with conflicting body and query shop IDs are rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const resPurch = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resPurch.status).toBe(400);
      expect(resPurch.body.error.code).toBe('invalid_request');
      expect(resPurch.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('purchases');
      expect(serviceClient.from).not.toHaveBeenCalled();

      const resAttach = await request(app)
        .get(`/api/v1/purchases/${purchaseIdA}/receipts/${receiptIdA}/attachments?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(resAttach.status).toBe(400);
      expect(resAttach.body.error.code).toBe('invalid_request');
      expect(resAttach.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('purchase_receipt_attachments');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('8. POST purchase attachment download URL with conflicting body and query shop IDs is rejected with 400', async () => {
      const { app, serviceClient, storage } = createSecurityApp();
      const res = await request(app)
        .post(`/api/v1/purchases/${purchaseIdA}/receipts/${receiptIdA}/attachments/${attachmentIdA}/download-url?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('purchase_receipt_attachments');
      expect(serviceClient.from).not.toHaveBeenCalled();
      expect(storage.generateDownloadUrl).not.toHaveBeenCalled();
    });

    it('9. GET sales products with conflicting body and query shop IDs is rejected with 400', async () => {
      const { app, serviceClient } = createSecurityApp();
      const res = await request(app)
        .get(`/api/v1/sales/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token')
        .set('Content-Type', 'application/json')
        .send({ shop_id: shopB });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
      expect(res.body.error.message).toBe('Conflicting shop_id provided in request');
      expect(serviceClient.from).not.toHaveBeenCalledWith('products');
      expect(serviceClient.from).not.toHaveBeenCalled();
    });

    it('10. Legitimate owner access to their own shop succeeds across all modules', async () => {
      const { app } = createSecurityApp();
      const resProducts = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resProducts.status).toBe(200);

      const resBatches = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resBatches.status).toBe(200);

      const resMovements = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resMovements.status).toBe(200);

      const resSuppliers = await request(app)
        .get(`/api/v1/suppliers?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resSuppliers.status).toBe(200);

      const resPurchases = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resPurchases.status).toBe(200);

      const resSales = await request(app)
        .get(`/api/v1/sales?shop_id=${shopA}`)
        .set('Authorization', 'Bearer owner-token');
      expect(resSales.status).toBe(200);
    });

    it('11. Legitimate staff access according to existing permissions succeeds', async () => {
      const { app } = createSecurityApp();
      const resProducts = await request(app)
        .get(`/api/v1/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resProducts.status).toBe(200);

      const resBatches = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resBatches.status).toBe(200);

      const resMovements = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resMovements.status).toBe(200);

      const resSuppliers = await request(app)
        .get(`/api/v1/suppliers?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSuppliers.status).toBe(200);

      const resPurchases = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resPurchases.status).toBe(200);

      const resSales = await request(app)
        .get(`/api/v1/sales?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSales.status).toBe(200);

      const resSaleProducts = await request(app)
        .get(`/api/v1/sales/products?shop_id=${shopA}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSaleProducts.status).toBe(200);
    });

    it('12. Unauthorized cross-shop access remains rejected across all modules', async () => {
      const { app } = createSecurityApp();
      const resProducts = await request(app)
        .get(`/api/v1/products?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resProducts.status).toBe(403);

      const resBatches = await request(app)
        .get(`/api/v1/inventory/batches?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resBatches.status).toBe(403);

      const resMovements = await request(app)
        .get(`/api/v1/inventory/movements?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resMovements.status).toBe(403);

      const resSuppliers = await request(app)
        .get(`/api/v1/suppliers?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSuppliers.status).toBe(403);

      const resPurchases = await request(app)
        .get(`/api/v1/purchases?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resPurchases.status).toBe(403);

      const resSales = await request(app)
        .get(`/api/v1/sales?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSales.status).toBe(403);

      const resSaleProducts = await request(app)
        .get(`/api/v1/sales/products?shop_id=${shopB}`)
        .set('Authorization', 'Bearer staff-token');
      expect(resSaleProducts.status).toBe(403);
    });
  });
});
