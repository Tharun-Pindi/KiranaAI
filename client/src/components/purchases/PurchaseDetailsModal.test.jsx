import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PurchaseDetailsModal from './PurchaseDetailsModal.jsx';

vi.mock('../../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

vi.mock('./ReceiptAttachmentsSection.jsx', () => ({
  default: () => null,
}));

import { apiClient } from '../../lib/api.js';

const purchase = {
  id: 'purchase-1',
  purchase_order_number: 'PO-001',
  status: 'received',
  ordered_at: '2026-01-01T10:00:00Z',
  total_amount: 100,
  supplier: { name: 'Supplier One' },
  items: [
    {
      id: 'item-1',
      ordered_quantity: 10,
      received_quantity: 4,
      unit_cost: 2.5,
      line_total: 25,
      product: { name: 'Product One', unit: 'kg' },
    },
  ],
  receipts: [
    {
      id: 'receipt-1',
      received_at: '2026-01-02T10:00:00Z',
      receipt_items: [
        {
          id: 'receipt-item-1',
          purchase_item_id: 'item-1',
          quantity_received: 2,
          unit_cost: 3.5,
        },
      ],
    },
  ],
};

function renderPurchaseDetails(isOwner, data = purchase) {
  apiClient.get.mockResolvedValueOnce({
    data: { success: true, data },
  });

  return render(
    <PurchaseDetailsModal
      isOpen={true}
      onClose={vi.fn()}
      purchaseId={data.id}
      shopId="shop-1"
      isOwner={isOwner}
    />,
  );
}

describe('PurchaseDetailsModal cost visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows valid purchase costs to owners', async () => {
    renderPurchaseDetails(true);

    expect(await screen.findByText('Total Value')).toBeInTheDocument();
    expect(screen.getByText('₹100.00')).toBeInTheDocument();
    expect(screen.getByText('₹25.00')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Unit Cost' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Total' })).toBeInTheDocument();
    expect(screen.getByText('₹2.50')).toBeInTheDocument();
    expect(screen.getByText(/₹3.50/)).toBeInTheDocument();
  });

  it('hides all purchase cost values from staff even if the response contains them', async () => {
    renderPurchaseDetails(false);

    expect(await screen.findAllByText('Product One')).toHaveLength(2);
    expect(screen.queryByText('Total Value')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Unit Cost' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Total' })).not.toBeInTheDocument();
    expect(screen.queryByText('₹100.00')).not.toBeInTheDocument();
    expect(screen.queryByText('₹25.00')).not.toBeInTheDocument();
    expect(screen.queryByText('₹2.50')).not.toBeInTheDocument();
    expect(screen.queryByText(/₹3.50/)).not.toBeInTheDocument();
  });

  it('does not render invalid or missing cost values for owners', async () => {
    renderPurchaseDetails(true, {
      ...purchase,
      total_amount: undefined,
      items: [
        {
          ...purchase.items[0],
          unit_cost: Number.NaN,
          line_total: null,
        },
      ],
      receipts: [
        {
          ...purchase.receipts[0],
          receipt_items: [
            {
              ...purchase.receipts[0].receipt_items[0],
              unit_cost: -2,
            },
          ],
        },
      ],
    });

    expect(await screen.findByText('Total Value')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/NaN|undefined|null/)).not.toBeInTheDocument();
  });

  it('wraps long order, supplier, product and receipt values within the modal', async () => {
    const longOrderNumber = 'PURCHASE-REFERENCE-'.repeat(8);
    const longSupplierName = 'SupplierName'.repeat(10);
    const longProductName = 'ProductName'.repeat(10);
    const longSku = 'SKU'.repeat(24);
    const longReceiptKey = 'RECEIPT-KEY-'.repeat(10);
    renderPurchaseDetails(false, {
      ...purchase,
      purchase_order_number: longOrderNumber,
      supplier: { name: longSupplierName },
      items: [{
        ...purchase.items[0],
        product: { name: longProductName, sku: longSku, unit: 'kg' },
      }],
      receipts: [{
        ...purchase.receipts[0],
        idempotency_key: longReceiptKey,
        notes: `Inspection note ${longProductName}`,
        receipt_items: [{
          ...purchase.receipts[0].receipt_items[0],
          purchase_item_id: 'item-1',
        }],
      }],
    });

    expect(await screen.findByRole('heading', {
      name: `Purchase Order: ${longOrderNumber}`,
    })).toHaveClass('break-all');
    expect(screen.getByText(longSupplierName)).toHaveClass('break-words');
    expect(screen.getAllByText(longProductName).some((node) => (
      node.classList.contains('break-words')
    ))).toBe(true);
    expect(screen.getByText(`SKU: ${longSku}`)).toHaveClass('break-all');
    expect(screen.getByText(`Key: ${longReceiptKey}`)).toHaveClass('break-all');
    expect(screen.getByText(`Notes: Inspection note ${longProductName}`)).toHaveClass('break-words');

    const table = screen.getByRole('table');
    expect(table).toHaveClass('min-w-[48rem]');
    expect(table.closest('.overflow-x-auto')).toContainElement(table);
  });
});
