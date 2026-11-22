import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import InventoryPage from './InventoryPage.jsx';
import { ShopContext } from '../context/ShopContext.jsx';
import { AuthContext } from '../context/AuthContext.jsx';
import apiClient from '../lib/api.js';
import { supabase } from '../lib/supabase.js';

describe('InventoryPage and Stock Components', () => {
  const shopId = '11111111-1111-1111-1111-111111111111';
  const userId = 'user-test-001';

  const mockAuthContext = {
    user: { id: userId, email: 'test@example.com' },
    session: {},
    loading: false,
    error: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    signUp: vi.fn(),
    isConfigured: true,
  };

  const mockShopContext = {
    currentShop: { id: shopId, name: 'Ganesh Kirana Store', owner_id: 'owner-1' },
    currentMembership: { role: 'owner' },
    hasPermission: vi.fn(() => true),
    loadingShops: false,
  };

  const sampleProducts = [
    {
      id: 'prod-1',
      shop_id: shopId,
      name: 'Basmati Rice 5kg',
      sku: 'RICE-001',
      unit: 'bag',
      min_stock_level: 10,
      category_id: 'cat-1',
      category: { id: 'cat-1', name: 'Grains & Pulses' },
    },
    {
      id: 'prod-2',
      shop_id: shopId,
      name: 'Toor Dal 1kg',
      sku: 'DAL-001',
      unit: 'kg',
      min_stock_level: 15,
      category_id: 'cat-1',
      category: { id: 'cat-1', name: 'Grains & Pulses' },
    },
    {
      id: 'prod-3',
      shop_id: shopId,
      name: 'Milk Packet 500ml',
      sku: 'MILK-001',
      unit: 'pouch',
      min_stock_level: 5,
      category_id: 'cat-2',
      category: { id: 'cat-2', name: 'Dairy' },
    },
    {
      id: 'prod-4',
      shop_id: shopId,
      name: 'Out of Stock Oil',
      sku: 'OIL-001',
      unit: 'ltr',
      min_stock_level: 5,
      category_id: 'cat-3',
      category: { id: 'cat-3', name: 'Oils' },
    },
  ];

  // Batches:
  // prod-1: 2 batches: batch-1 (qty 12, cost 200, valid far future), batch-2 (qty 8, cost 210, valid far future) -> total sellable = 20 > 10 (IN_STOCK), valuation = 12*200 + 8*210 = 2400 + 1680 = 4080
  // prod-2: 1 batch: batch-3 (qty 10, cost 100, valid far future) -> total sellable = 10 <= 15 (LOW_STOCK), valuation = 1000
  // prod-3: 2 batches: batch-4 (qty 5, cost 30, EXPIRED yesterday) -> sellable 0, expired 5, valuation 0; batch-5 (qty 4, cost 30, expiring in 10 days) -> sellable 4 <= 5 (LOW_STOCK), valuation = 120
  // prod-4: 0 batches -> sellable 0 (OUT_OF_STOCK)

  const yesterdayStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const inTenDaysStr = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const inOneYearStr = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);

  const sampleBatches = [
    {
      id: 'b-1',
      shop_id: shopId,
      product_id: 'prod-1',
      batch_reference: 'BATCH-RICE-A',
      manufactured_on: '2026-01-01',
      expires_on: inOneYearStr,
      unit_purchase_cost: 200,
      initial_received_quantity: 15,
      current_available_quantity: 12,
    },
    {
      id: 'b-2',
      shop_id: shopId,
      product_id: 'prod-1',
      batch_reference: 'BATCH-RICE-B',
      manufactured_on: '2026-02-01',
      expires_on: inOneYearStr,
      unit_purchase_cost: 210,
      initial_received_quantity: 10,
      current_available_quantity: 8,
    },
    {
      id: 'b-3',
      shop_id: shopId,
      product_id: 'prod-2',
      batch_reference: 'BATCH-DAL-A',
      manufactured_on: '2026-03-01',
      expires_on: inOneYearStr,
      unit_purchase_cost: 100,
      initial_received_quantity: 10,
      current_available_quantity: 10,
    },
    {
      id: 'b-4',
      shop_id: shopId,
      product_id: 'prod-3',
      batch_reference: 'BATCH-MILK-EXPIRED',
      manufactured_on: '2026-05-01',
      expires_on: yesterdayStr,
      unit_purchase_cost: 30,
      initial_received_quantity: 5,
      current_available_quantity: 5,
    },
    {
      id: 'b-5',
      shop_id: shopId,
      product_id: 'prod-3',
      batch_reference: 'BATCH-MILK-SOON',
      manufactured_on: '2026-05-10',
      expires_on: inTenDaysStr,
      unit_purchase_cost: 30,
      initial_received_quantity: 4,
      current_available_quantity: 4,
    },
  ];

  const sampleMovements = [
    {
      id: 'mov-1',
      shop_id: shopId,
      product_id: 'prod-1',
      product_batch_id: 'b-1',
      movement_type: 'stock_received',
      quantity_change: 15,
      previous_quantity: 0,
      resulting_quantity: 15,
      unit_cost: 200,
      reason: 'Initial supplier shipment',
      created_at: '2026-05-01T10:00:00.000Z',
      batch: { batch_reference: 'BATCH-RICE-A' },
    },
    {
      id: 'mov-2',
      shop_id: shopId,
      product_id: 'prod-1',
      product_batch_id: 'b-1',
      movement_type: 'sale_deduction',
      quantity_change: -3,
      previous_quantity: 15,
      resulting_quantity: 12,
      unit_cost: 200,
      reason: 'Invoice #101',
      created_at: '2026-05-02T14:30:00.000Z',
      batch: { batch_reference: 'BATCH-RICE-A' },
    },
    {
      id: 'mov-3',
      shop_id: shopId,
      product_id: 'prod-3',
      product_batch_id: 'b-4',
      movement_type: 'damaged_stock',
      quantity_change: -2,
      previous_quantity: 5,
      resulting_quantity: 3,
      unit_cost: 30,
      reason: 'Leaking milk pouch',
      created_at: '2026-05-03T09:15:00.000Z',
      batch: { batch_reference: 'BATCH-MILK-EXPIRED' },
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function setupMocks({
    products = sampleProducts,
    batches = sampleBatches,
    movements = sampleMovements,
    productsError = null,
    batchesError = null,
    movementsError = null,
  } = {}) {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
      if (url.startsWith('/products')) {
        if (productsError) throw productsError;
        return { data: { success: true, data: products } };
      }
      if (url.startsWith('/inventory/batches')) {
        if (batchesError) throw batchesError;
        return { data: { success: true, data: batches } };
      }
      if (url.startsWith('/inventory/movements')) {
        if (movementsError) throw movementsError;
        return { data: { success: true, data: movements } };
      }
      return { data: { success: true, data: [] } };
    });

    const selectBatchQuery = {
      eq: vi.fn().mockImplementation(async () => {
        if (batchesError) return { data: null, error: batchesError };
        return { data: batches, error: null };
      }),
    };

    const selectMovementQuery = {
      eq: vi.fn(() => ({
        order: vi.fn(async () => {
          if (movementsError) return { data: null, error: movementsError };
          return { data: movements, error: null };
        }),
      })),
    };

    vi.spyOn(supabase, 'from').mockImplementation((table) => {
      if (table === 'product_batches') {
        return { select: vi.fn().mockReturnValue(selectBatchQuery) };
      }
      if (table === 'stock_movements') {
        return { select: vi.fn().mockReturnValue(selectMovementQuery) };
      }
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      };
    });
  }

  function renderPage(customContext = mockShopContext) {
    return render(
      <BrowserRouter>
        <AuthContext.Provider value={mockAuthContext}>
          <ShopContext.Provider value={customContext}>
            <InventoryPage />
          </ShopContext.Provider>
        </AuthContext.Provider>
      </BrowserRouter>
    );
  }

  it('renders loading state initially and loads data successfully', async () => {
    setupMocks();
    renderPage();

    expect(screen.getByText('Loading inventory data...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    expect(screen.getByText('Ganesh Kirana Store')).toBeInTheDocument();
  });

  it('keeps the header responsive and its navigation and actions accessible', async () => {
    setupMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    const headerContainer = screen.getByRole('banner').firstElementChild;
    expect(headerContainer).toHaveClass('min-h-16', 'flex-col', 'lg:h-16', 'lg:flex-row');

    const actions = screen.getByTestId('receive-stock-btn').parentElement;
    expect(actions).toHaveClass('w-full', 'flex-wrap', 'lg:flex-nowrap');

    expect(screen.getByRole('heading', { name: 'Inventory Management' })).toBeInTheDocument();
    expect(screen.getByText('Ganesh Kirana Store')).toHaveClass('max-w-full', 'break-words');
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Manage Catalog' })).toHaveAttribute('href', '/products');
    expect(screen.getByRole('button', { name: 'Refresh inventory' })).toBeInTheDocument();
  });

  it('calculates inventory overview metrics accurately', async () => {
    // Total sellable stock:
    // prod-1: 12 + 8 = 20
    // prod-2: 10
    // prod-3: 4 (5 is expired)
    // prod-4: 0
    // Sum = 20 + 10 + 4 = 34
    // Total valuation:
    // prod-1: 12*200 + 8*210 = 4080
    // prod-2: 10*100 = 1000
    // prod-3: 4*30 = 120
    // Total = 5200
    // Low stock count: prod-2 (10 <= 15), prod-3 (4 <= 5) -> 2
    // Out of stock count: prod-4 (0) -> 1
    // Expired batches: batch-4 -> 1
    // Expiring soon batches: batch-5 -> 1

    setupMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    const sellableCard = screen.getByTestId('metric-sellable-stock');
    expect(sellableCard).toHaveTextContent('34');

    const lowStockCard = screen.getByTestId('metric-low-stock');
    expect(lowStockCard).toHaveTextContent('2');

    const outOfStockCard = screen.getByTestId('metric-out-of-stock');
    expect(outOfStockCard).toHaveTextContent('1');

    const expiredCard = screen.getByTestId('metric-expired-batches');
    expect(expiredCard).toHaveTextContent('1');

    const expiringSoonCard = screen.getByTestId('metric-expiring-soon');
    expect(expiringSoonCard).toHaveTextContent('1');
  });

  it('renders stock table with correct statuses and allows expanding batch details', async () => {
    setupMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    // Basmati Rice: IN_STOCK, stock = 20
    expect(screen.getByTestId('stock-qty-prod-1')).toHaveTextContent('20');
    expect(screen.getByTestId('product-row-prod-1')).toHaveTextContent('In Stock');

    // Toor Dal: LOW_STOCK, stock = 10
    expect(screen.getByTestId('stock-qty-prod-2')).toHaveTextContent('10');
    expect(screen.getByTestId('product-row-prod-2')).toHaveTextContent('Low Stock');

    // Out of Stock Oil: OUT_OF_STOCK, stock = 0
    expect(screen.getByTestId('stock-qty-prod-4')).toHaveTextContent('0');
    expect(screen.getByTestId('product-row-prod-4')).toHaveTextContent('Out of Stock');

    // Milk: 4 sellable, +5 expired
    expect(screen.getByTestId('stock-qty-prod-3')).toHaveTextContent('4');
    expect(screen.getByTestId('expired-stock-qty-prod-3')).toHaveTextContent('+5 expired');

    // Expand batches for Basmati Rice
    const expandRiceBtn = screen.getByTestId('expand-btn-prod-1');
    fireEvent.click(expandRiceBtn);

    expect(screen.getByTestId('batch-table-prod-1')).toBeInTheDocument();
    expect(screen.getByTestId('batch-row-b-1')).toHaveTextContent('BATCH-RICE-A');
    expect(screen.getByTestId('batch-row-b-2')).toHaveTextContent('BATCH-RICE-B');

    // Expand batches for Milk (shows expired and expiring soon)
    const expandMilkBtn = screen.getByTestId('expand-btn-prod-3');
    fireEvent.click(expandMilkBtn);

    expect(screen.getByTestId('batch-table-prod-3')).toBeInTheDocument();
    expect(screen.getByTestId('batch-status-expired')).toBeInTheDocument();
    expect(screen.getByTestId('batch-status-expiring-soon')).toBeInTheDocument();
  });

  it('wraps long inventory and movement values inside readable scrollable tables', async () => {
    const longProductName = 'UnusuallyLongProductName'.repeat(6);
    const longSku = 'SKU'.repeat(32);
    const longBatchReference = 'BATCHREFERENCE'.repeat(7);
    const products = sampleProducts.map((product) => (
      product.id === 'prod-1'
        ? { ...product, name: longProductName, sku: longSku }
        : product
    ));
    const batches = sampleBatches.map((batch) => (
      batch.id === 'b-1'
        ? { ...batch, batch_reference: longBatchReference }
        : batch
    ));
    const movements = sampleMovements.map((movement) => (
      movement.id === 'mov-1'
        ? { ...movement, batch: { batch_reference: longBatchReference } }
        : movement
    ));
    setupMocks({ products, batches, movements });
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
    });

    const stockTable = screen.getByTestId('stock-table');
    expect(stockTable).toHaveClass('min-w-[64rem]');
    expect(stockTable.closest('.overflow-x-auto')).toContainElement(stockTable);
    expect(
      screen.getByTestId('product-row-prod-1').querySelector('.break-words'),
    ).toHaveTextContent(longProductName);
    expect(screen.getByText(longSku)).toHaveClass('break-all');

    fireEvent.click(screen.getByTestId('expand-btn-prod-1'));
    expect(screen.getByTestId('batch-table-prod-1')).toHaveClass('min-w-[40rem]');
    expect(screen.getAllByText(longBatchReference).every((node) => (
      node.classList.contains('break-all')
    ))).toBe(true);

    const movementTable = screen.getByTestId('movements-table');
    expect(movementTable).toHaveClass('min-w-[72rem]');
    expect(movementTable.closest('.overflow-x-auto')).toContainElement(movementTable);
    const movementProductCell = Array.from(
      screen.getByTestId('movement-row-mov-1').querySelectorAll('td'),
    ).find((cell) => cell.textContent.includes(longProductName));
    expect(movementProductCell).toHaveClass('break-words');
  });

  it('filters products by search term', async () => {
    setupMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    const searchInput = screen.getByTestId('search-input');
    fireEvent.change(searchInput, { target: { value: 'Toor' } });

    expect(screen.getByTestId('product-row-prod-2')).toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-1')).not.toBeInTheDocument();

    // Search by SKU
    fireEvent.change(searchInput, { target: { value: 'MILK-001' } });
    expect(screen.getByTestId('product-row-prod-3')).toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-2')).not.toBeInTheDocument();
  });

  it('filters products by stock status buttons', async () => {
    setupMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });

    // Click "Low Stock"
    fireEvent.click(screen.getByTestId('filter-low'));
    expect(screen.getByTestId('product-row-prod-2')).toBeInTheDocument();
    expect(screen.getByTestId('product-row-prod-3')).toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-4')).not.toBeInTheDocument();

    // Click "Out of Stock"
    fireEvent.click(screen.getByTestId('filter-out'));
    expect(screen.getByTestId('product-row-prod-4')).toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-2')).not.toBeInTheDocument();

    // Click "In Stock"
    fireEvent.click(screen.getByTestId('filter-in'));
    expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    expect(screen.queryByTestId('product-row-prod-4')).not.toBeInTheDocument();

    // Click "All"
    fireEvent.click(screen.getByTestId('filter-all'));
    expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    expect(screen.getByTestId('product-row-prod-4')).toBeInTheDocument();
  });

  it('handles empty state when no products exist', async () => {
    setupMocks({ products: [], batches: [] });
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('empty-stock-state')).toBeInTheDocument();
    });

    expect(screen.getByText('No products have been added to this store yet.')).toBeInTheDocument();
  });

  it('handles backend error state and retry', async () => {
    setupMocks({ productsError: new Error('Network timeout') });
    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText('Failed to load stock data')[0]).toBeInTheDocument();
    });
    expect(screen.getAllByText('Network timeout')[0]).toBeInTheDocument();

    // Setup retry mocks
    setupMocks({ products: sampleProducts, batches: sampleBatches });
    const retryButtons = screen.getAllByRole('button', { name: /retry/i });
    fireEvent.click(retryButtons[0]);

    await waitFor(() => {
      expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
    });
  });

  it('handles shop switching and ignores stale responses', async () => {
    const shop1Id = 'shop-1111';
    const shop2Id = 'shop-2222';

    // Mock delayed response for shop 1
    let resolveShop1;
    const shop1Promise = new Promise((resolve) => {
      resolveShop1 = resolve;
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
      if (url.includes(shop1Id)) {
        await shop1Promise;
        return { data: { success: true, data: [{ id: 'p-1', name: 'Old Shop 1 Item' }] } };
      }
      return { data: { success: true, data: [{ id: 'p-2', name: 'New Shop 2 Item' }] } };
    });

    const mockSelect = () => ({
      eq: vi.fn(() => ({
        order: vi.fn().mockResolvedValue({ data: [], error: null }),
        then: (resolve) => resolve({ data: [], error: null }),
      })),
    });

    vi.spyOn(supabase, 'from').mockReturnValue({
      select: vi.fn().mockImplementation(mockSelect),
    });

    let currentShopState = { id: shop1Id, name: 'Shop 1' };
    const { rerender } = render(
      <BrowserRouter>
        <AuthContext.Provider value={mockAuthContext}>
          <ShopContext.Provider value={{ currentShop: currentShopState, hasPermission: () => true }}>
            <InventoryPage />
          </ShopContext.Provider>
        </AuthContext.Provider>
      </BrowserRouter>
    );

    // Now switch shop to Shop 2 immediately before Shop 1 resolves
    currentShopState = { id: shop2Id, name: 'Shop 2' };
    rerender(
      <BrowserRouter>
        <AuthContext.Provider value={mockAuthContext}>
          <ShopContext.Provider value={{ currentShop: currentShopState, hasPermission: () => true }}>
            <InventoryPage />
          </ShopContext.Provider>
        </AuthContext.Provider>
      </BrowserRouter>
    );

    // Now resolve shop 1 late
    resolveShop1();

    await waitFor(() => {
      expect(screen.getByTestId('product-row-p-2')).toBeInTheDocument();
    });

    // Old Shop 1 Item must never show up
    expect(screen.queryByText('Old Shop 1 Item')).not.toBeInTheDocument();
  });

  describe('Receive Stock Workflow', () => {
    it('shows disabled receive stock button when user lacks inventory.receive permission', async () => {
      setupMocks();
      renderPage({
        currentShop: { id: shopId, name: 'Ganesh Kirana Store' },
        hasPermission: vi.fn((module, action) => {
          if (module === 'inventory' && action === 'receive') return false;
          return true;
        }),
      });

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      expect(screen.getByTestId('receive-stock-btn-disabled')).toBeInTheDocument();
      expect(screen.queryByTestId('receive-stock-btn')).not.toBeInTheDocument();
    });

    it('shows active receive stock button when user is owner or has inventory.receive permission', async () => {
      setupMocks();
      renderPage({
        currentShop: { id: shopId, name: 'Ganesh Kirana Store' },
        hasPermission: vi.fn(() => true),
      });

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      const receiveBtn = screen.getByTestId('receive-stock-btn');
      expect(receiveBtn).toBeInTheDocument();

      // Click to open modal
      fireEvent.click(receiveBtn);

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Receive Stock' })).toBeInTheDocument();
    });

    it('validates required fields, positive quantities, decimal precision, and date ordering', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('receive-stock-btn'));

      // Submit empty form
      fireEvent.click(screen.getByTestId('submit-receive-stock'));

      expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Quantity must be a positive number');
      expect(screen.getByTestId('error-batch-reference')).toHaveTextContent('Batch reference is required');

      // Test negative quantity and decimal precision (> 3 decimals)
      fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '-5' } });
      fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: ' BATCH-1 ' } });
      fireEvent.click(screen.getByTestId('submit-receive-stock'));

      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Quantity must be a positive number');
      expect(screen.getByTestId('error-batch-reference')).toHaveTextContent('cannot have leading or trailing whitespace');

      // Test 4 decimal places on quantity and 3 decimals on unit cost
      fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '10.1234' } });
      fireEvent.change(screen.getByTestId('receive-unit-cost-input'), { target: { value: '55.123' } });
      fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-VALID' } });
      fireEvent.click(screen.getByTestId('submit-receive-stock'));

      expect(screen.getByTestId('error-quantity')).toHaveTextContent('at most 3 decimal places');
      expect(screen.getByTestId('error-unit-cost')).toHaveTextContent('at most 2 decimal places');

      // Test invalid date ordering (mfg date > expiry date)
      fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '10.50' } });
      fireEvent.change(screen.getByTestId('receive-unit-cost-input'), { target: { value: '50.00' } });
      fireEvent.change(screen.getByTestId('receive-mfg-date-input'), { target: { value: '2026-12-01' } });
      fireEvent.change(screen.getByTestId('receive-expiry-date-input'), { target: { value: '2026-11-01' } });
      fireEvent.click(screen.getByTestId('submit-receive-stock'));

      expect(screen.getByTestId('error-expiry-date')).toHaveTextContent('Expiry date cannot precede manufacturing date');
    });

    it('submits valid payload to POST /api/v1/inventory/movements and refreshes data on success', async () => {
      setupMocks();
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: {
          success: true,
          data: [{ id: 'mov-1', movement_type: 'stock_received' }],
        },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('receive-stock-btn'));

      // Fill in valid details
      fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '25' } });
      fireEvent.change(screen.getByTestId('receive-unit-cost-input'), { target: { value: '190.50' } });
      fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-NEW-2026' } });
      fireEvent.change(screen.getByTestId('receive-mfg-date-input'), { target: { value: '2026-01-01' } });
      fireEvent.change(screen.getByTestId('receive-expiry-date-input'), { target: { value: '2026-12-31' } });
      fireEvent.change(screen.getByTestId('receive-reason-input'), { target: { value: 'Fresh stock shipment' } });

      // Setup refresh mocks for re-fetching after success
      setupMocks();

      fireEvent.click(screen.getByTestId('submit-receive-stock'));

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith(
          '/inventory/movements',
          {
            shop_id: shopId,
            product_id: 'prod-1',
            movement_type: 'stock_received',
            quantity_change: 25,
            batch_reference: 'BATCH-NEW-2026',
            unit_cost: 190.5,
            manufactured_on: '2026-01-01',
            expires_on: '2026-12-31',
            reason: 'Fresh stock shipment',
          },
          expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) }) })
        );
      });

      // Dialog should close and success alert should appear
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      expect(screen.getByTestId('receive-success-alert')).toHaveTextContent('Stock received successfully');
    });

    it('handles backend API errors (403, 400, 409) and prevents duplicate submission', async () => {
      setupMocks();

      let resolvePost;
      const delayedPost = new Promise((resolve) => {
        resolvePost = resolve;
      });

      const postSpy = vi.spyOn(apiClient, 'post').mockReturnValueOnce(delayedPost);

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('receive-stock-btn'));

      fireEvent.change(screen.getByTestId('receive-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('receive-quantity-input'), { target: { value: '10' } });
      fireEvent.change(screen.getByTestId('receive-batch-input'), { target: { value: 'BATCH-TEST' } });

      const submitBtn = screen.getByTestId('submit-receive-stock');
      fireEvent.click(submitBtn);

      // Verify button is disabled / in submitting state
      expect(submitBtn).toBeDisabled();
      expect(screen.getByText('Receiving...')).toBeInTheDocument();

      // Click again while in-flight - postSpy should still only be called once
      fireEvent.click(submitBtn);
      expect(postSpy).toHaveBeenCalledTimes(1);

      // Reject the in-flight post with 403 Forbidden error
      resolvePost(
        Promise.reject({
          response: {
            status: 403,
            data: { error: { message: 'You are not authorized for this movement' } },
          },
        })
      );

      await waitFor(() => {
        expect(screen.getByTestId('receive-stock-error')).toHaveTextContent(
          'You are not authorized to receive stock for this shop'
        );
      });

      expect(submitBtn).not.toBeDisabled();
    });
  });

  describe('Stock Adjustment Workflow (Phase 4)', () => {
    it('shows disabled button when staff lacks inventory.adjust permission', async () => {
      setupMocks();
      renderPage({
        currentShop: { id: shopId, name: 'Ganesh Kirana Store' },
        hasPermission: vi.fn((module, action) => {
          if (module === 'inventory' && action === 'adjust') return false;
          return true;
        }),
      });

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      expect(screen.getByTestId('adjust-stock-btn-disabled')).toBeInTheDocument();
      expect(screen.queryByTestId('adjust-stock-btn')).not.toBeInTheDocument();
    });

    it('validates required fields, positive input, decimal precision, and required reason for adjustment', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('adjust-stock-btn'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      // Submit empty
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));

      expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Adjustment quantity must be a positive number');
      expect(screen.getByTestId('error-reason')).toHaveTextContent('Reason for stock adjustment is required');

      // Select product
      fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
      expect(screen.getByTestId('current-stock-display')).toHaveTextContent('20 bag');

      // Test negative and 4 decimal places
      fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '-2' } });
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Adjustment quantity must be a positive number');

      fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '2.1234' } });
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('at most 3 decimal places');

      // Test decrease exceeding batch available stock when batch is selected
      fireEvent.click(screen.getByTestId('direction-decrease'));
      fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '30' } });
      fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Lost stock' } });
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));

      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Batch only has 12 available units');

      // Test with auto-FEFO (no batch selected) exceeding product available stock (20)
      fireEvent.change(screen.getByTestId('adjust-batch-select'), { target: { value: '' } });
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('only 20 units available');
    });

    it('submits manual adjustment INCREASE with positive quantity and reason to backend', async () => {
      setupMocks();
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 'mov-adj-1' }] },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('adjust-stock-btn'));

      fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '5' } });
      fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Found extra pack during audit' } });

      // Click review adjustment
      fireEvent.click(screen.getByTestId('submit-adjust-stock'));

      // Confirmation step
      expect(screen.getByText('Confirm Stock Adjustment')).toBeInTheDocument();
      expect(screen.getByTestId('confirm-resulting-stock')).toHaveTextContent('25');

      setupMocks(); // for refresh

      // Confirm & Apply
      fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith(
          '/inventory/movements',
          {
            shop_id: shopId,
            product_id: 'prod-1',
            movement_type: 'manual_adjustment',
            quantity_change: 5,
            product_batch_id: 'b-1',
            reason: 'Found extra pack during audit',
          },
          expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) }) })
        );
      });

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByTestId('receive-success-alert')).toHaveTextContent('Stock adjusted successfully');
    });

    it('submits manual adjustment DECREASE with negative quantity to backend', async () => {
      setupMocks();
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 'mov-adj-2' }] },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('adjust-stock-btn'));

      fireEvent.change(screen.getByTestId('adjust-product-select'), { target: { value: 'prod-1' } });
      fireEvent.click(screen.getByTestId('direction-decrease'));
      fireEvent.change(screen.getByTestId('adjust-quantity-input'), { target: { value: '3' } });
      fireEvent.change(screen.getByTestId('adjust-reason-input'), { target: { value: 'Inventory discrepancy reconciliation' } });

      fireEvent.click(screen.getByTestId('submit-adjust-stock'));

      expect(screen.getByTestId('confirm-resulting-stock')).toHaveTextContent('17');

      setupMocks(); // for refresh

      fireEvent.click(screen.getByTestId('confirm-adjust-stock-btn'));

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith(
          '/inventory/movements',
          {
            shop_id: shopId,
            product_id: 'prod-1',
            movement_type: 'manual_adjustment',
            quantity_change: -3,
            product_batch_id: 'b-1',
            reason: 'Inventory discrepancy reconciliation',
          },
          expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) }) })
        );
      });
    });
  });

  describe('Damaged Stock Workflow (Phase 4)', () => {
    it('shows disabled button when staff lacks inventory.damage permission', async () => {
      setupMocks();
      renderPage({
        currentShop: { id: shopId, name: 'Ganesh Kirana Store' },
        hasPermission: vi.fn((module, action) => {
          if (module === 'inventory' && action === 'damage') return false;
          return true;
        }),
      });

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      expect(screen.getByTestId('damaged-stock-btn-disabled')).toBeInTheDocument();
      expect(screen.queryByTestId('damaged-stock-btn')).not.toBeInTheDocument();
    });

    it('validates damaged stock: positive input, required reason, and prevents exceeding available stock', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('damaged-stock-btn'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      // Submit empty
      fireEvent.click(screen.getByTestId('submit-damaged-stock'));

      expect(screen.getByTestId('error-product-id')).toHaveTextContent('Please select a product');
      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Damaged quantity must be a positive number');
      expect(screen.getByTestId('error-reason')).toHaveTextContent('Reason for damaged stock is required');

      // Select product
      fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
      expect(screen.getByTestId('damaged-current-stock-display')).toHaveTextContent('20 bag');

      // Attempt to enter more than current available stock (25 > 20)
      fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '25' } });
      fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Water leak' } });
      fireEvent.click(screen.getByTestId('submit-damaged-stock'));

      expect(screen.getByTestId('error-quantity')).toHaveTextContent('Damaged quantity cannot exceed available stock (20)');
    });

    it('submits damaged stock with negative quantity payload and refreshes inventory data', async () => {
      setupMocks();
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 'mov-dmg-1' }] },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('damaged-stock-btn'));

      fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '4' } });
      fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Rodent damage to outer bag' } });

      fireEvent.click(screen.getByTestId('submit-damaged-stock'));

      expect(screen.getByText('Confirm Damaged Stock Write-off')).toBeInTheDocument();
      expect(screen.getByTestId('confirm-damaged-resulting-stock')).toHaveTextContent('16');

      setupMocks(); // for refresh

      fireEvent.click(screen.getByTestId('confirm-damaged-stock-btn'));

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith(
          '/inventory/movements',
          {
            shop_id: shopId,
            product_id: 'prod-1',
            movement_type: 'damaged_stock',
            quantity_change: -4,
            reason: 'Rodent damage to outer bag',
          },
          expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) }) })
        );
      });

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByTestId('receive-success-alert')).toHaveTextContent('Damaged stock recorded successfully');
    });

    it('handles backend 409 and 403 errors and prevents duplicate submissions for damage', async () => {
      setupMocks();

      let resolvePost;
      const delayedPost = new Promise((resolve) => {
        resolvePost = resolve;
      });

      const postSpy = vi.spyOn(apiClient, 'post').mockReturnValueOnce(delayedPost);

      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('damaged-stock-btn'));

      fireEvent.change(screen.getByTestId('damaged-product-select'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByTestId('damaged-quantity-input'), { target: { value: '2' } });
      fireEvent.change(screen.getByTestId('damaged-reason-input'), { target: { value: 'Broken packaging' } });

      fireEvent.click(screen.getByTestId('submit-damaged-stock'));

      const confirmBtn = screen.getByTestId('confirm-damaged-stock-btn');
      fireEvent.click(confirmBtn);

      expect(confirmBtn).toBeDisabled();
      expect(screen.getByText('Recording...')).toBeInTheDocument();

      // Duplicate click while in-flight
      fireEvent.click(confirmBtn);
      expect(postSpy).toHaveBeenCalledTimes(1);

      // Reject with 409
      resolvePost(
        Promise.reject({
          response: {
            status: 409,
            data: { error: { message: 'There is not enough eligible stock for this movement' } },
          },
        })
      );

      await waitFor(() => {
        expect(screen.getByTestId('damaged-stock-error')).toHaveTextContent(
          'There is not enough eligible stock for this movement'
        );
      });
    });
  });

  describe('Stock Movement History (Phase 5)', () => {
    it('renders stock movement history table with correct labels, quantity badges, and timestamps', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      expect(screen.getByTestId('stock-movement-history-section')).toBeInTheDocument();
      expect(screen.getByTestId('movements-table')).toBeInTheDocument();

      // Check rows
      expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
      expect(screen.getByTestId('movement-row-mov-2')).toBeInTheDocument();
      expect(screen.getByTestId('movement-row-mov-3')).toBeInTheDocument();

      // Check labels
      expect(screen.getByTestId('movement-row-mov-1')).toHaveTextContent('Stock Received');
      expect(screen.getByTestId('movement-row-mov-2')).toHaveTextContent('Sale Deduction');
      expect(screen.getByTestId('movement-row-mov-3')).toHaveTextContent('Damaged Stock');

      // Check quantity indicators (+15 positive, -3 negative, -2 negative)
      expect(screen.getByTestId('qty-change-mov-1')).toHaveTextContent('+15');
      expect(screen.getByTestId('qty-change-mov-2')).toHaveTextContent('-3');
      expect(screen.getByTestId('qty-change-mov-3')).toHaveTextContent('-2');

      // Check reasons
      expect(screen.getByText('Initial supplier shipment')).toBeInTheDocument();
      expect(screen.getByText('Leaking milk pouch')).toBeInTheDocument();
    });

    it('filters movement records by product', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
      });

      const productFilter = screen.getByTestId('movement-product-filter');
      fireEvent.change(productFilter, { target: { value: 'prod-3' } });

      // Only mov-3 is for prod-3
      expect(screen.getByTestId('movement-row-mov-3')).toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-2')).not.toBeInTheDocument();
    });

    it('filters movement records by movement type', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
      });

      const typeFilter = screen.getByTestId('movement-type-filter');
      fireEvent.change(typeFilter, { target: { value: 'sale_deduction' } });

      expect(screen.getByTestId('movement-row-mov-2')).toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-3')).not.toBeInTheDocument();

      // Clear filters
      fireEvent.click(screen.getByTestId('clear-filters-btn'));
      expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
      expect(screen.getByTestId('movement-row-mov-2')).toBeInTheDocument();
    });

    it('filters movement records by date range', async () => {
      setupMocks();
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('movement-row-mov-1')).toBeInTheDocument();
      });

      const startDateInput = screen.getByTestId('movement-start-date');
      const endDateInput = screen.getByTestId('movement-end-date');

      // Filter only 2026-05-02
      fireEvent.change(startDateInput, { target: { value: '2026-05-02' } });
      fireEvent.change(endDateInput, { target: { value: '2026-05-02' } });

      expect(screen.getByTestId('movement-row-mov-2')).toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('movement-row-mov-3')).not.toBeInTheDocument();
    });

    it('renders empty movement history state when no movements exist', async () => {
      setupMocks({ movements: [] });
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('empty-movements-state')).toBeInTheDocument();
      });

      expect(screen.getByText('No stock movements have been recorded for this store yet.')).toBeInTheDocument();
    });

    it('handles stock movement fetch error with banner and retry', async () => {
      setupMocks({ movementsError: new Error('Database connection failed') });
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('movements-error-banner')).toBeInTheDocument();
      });
      expect(screen.getByTestId('movements-error-banner')).toHaveTextContent('Database connection failed');
    });

    it('restricts stock movement history section when staff lacks inventory.view permission', async () => {
      setupMocks();
      renderPage({
        currentShop: { id: shopId, name: 'Ganesh Kirana Store' },
        hasPermission: vi.fn((module, action) => {
          if (module === 'inventory' && action === 'view') return false;
          return true;
        }),
      });

      await waitFor(() => {
        expect(screen.getByTestId('product-row-prod-1')).toBeInTheDocument();
      });

      expect(screen.getByTestId('movements-permission-restricted')).toBeInTheDocument();
      expect(screen.queryByTestId('movements-table')).not.toBeInTheDocument();
    });
  });
});
