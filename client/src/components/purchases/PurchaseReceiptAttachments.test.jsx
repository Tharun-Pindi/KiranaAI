import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import ReceiptAttachmentsSection from './ReceiptAttachmentsSection.jsx';
import ReceivePurchaseModal from './ReceivePurchaseModal.jsx';
import PurchaseDetailsModal from './PurchaseDetailsModal.jsx';

vi.mock('../../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
  getPurchaseReceiptAttachmentUploadUrl: vi.fn(),
  uploadAttachmentToStorage: vi.fn(),
  confirmPurchaseReceiptAttachment: vi.fn(),
  listPurchaseReceiptAttachments: vi.fn(),
  getPurchaseReceiptAttachmentDownloadUrl: vi.fn(),
}));

import {
  apiClient,
  getPurchaseReceiptAttachmentUploadUrl,
  uploadAttachmentToStorage,
  confirmPurchaseReceiptAttachment,
  listPurchaseReceiptAttachments,
  getPurchaseReceiptAttachmentDownloadUrl,
} from '../../lib/api.js';

const mockShopId = '11111111-1111-4111-8111-111111111111';
const mockPurchaseId = '22222222-2222-4222-8222-222222222222';
const mockReceiptId = '33333333-3333-4333-8333-333333333333';
const mockAttachmentId = '44444444-4444-4444-8444-444444444444';

describe('ReceiptAttachmentsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders existing attachments on mount and provides download action', async () => {
    // Mock backend data
    listPurchaseReceiptAttachments.mockResolvedValueOnce([
      {
        id: mockAttachmentId,
        file_name: 'existing_invoice.pdf',
        mime_type: 'application/pdf',
        size_bytes: 512000,
        uploaded_by: 'user-1',
      },
    ]);
    const mockDownloadUrl = 'https://storage.mock/download-link';
    getPurchaseReceiptAttachmentDownloadUrl.mockResolvedValueOnce(mockDownloadUrl);

    // Mock fetch to return a PDF Blob
    const pdfBlob = new Blob(['pdf content'], { type: 'application/pdf' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(pdfBlob),
    });
    vi.stubGlobal('fetch', fetchMock);

    // Mock URL methods
    const createObjectURLMock = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-download');
    const revokeObjectURLMock = vi.spyOn(URL, 'revokeObjectURL');

    // Capture the created anchor element
    const originalCreateElement = document.createElement;
    let createdAnchor;
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const element = originalCreateElement.call(document, tag);
      if (tag === 'a') createdAnchor = element;
      return element;
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ReceiptAttachmentsSection
        shopId={mockShopId}
        purchaseId={mockPurchaseId}
        receiptId={mockReceiptId}
        canUpload={true}
        canView={true}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('existing_invoice.pdf')).toBeInTheDocument();
      expect(screen.getByText(/500 KB/)).toBeInTheDocument();
    });

    const downloadBtn = screen.getByTitle('Download document');
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(getPurchaseReceiptAttachmentDownloadUrl).toHaveBeenCalledWith({
        shopId: mockShopId,
        purchaseId: mockPurchaseId,
        receiptId: mockReceiptId,
        attachmentId: mockAttachmentId,
      });
      expect(fetchMock).toHaveBeenCalledWith(mockDownloadUrl);
      expect(createObjectURLMock).toHaveBeenCalledWith(pdfBlob);
      expect(createdAnchor.href).toBe('blob:mock-download');
      expect(createdAnchor.download).toBe('existing_invoice.pdf');
      expect(clickSpy).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-download');
    }, { timeout: 2500 });

    // Cleanup
    vi.restoreAllMocks();
  });

  it('handles file selection, upload workflow, and confirmation', async () => {
    listPurchaseReceiptAttachments.mockResolvedValueOnce([]);
    getPurchaseReceiptAttachmentUploadUrl.mockResolvedValueOnce({
      signedUrl: 'https://storage.mock/upload/path',
      token: 'upload-token',
      storagePath: 'path/to/receipt.pdf',
    });
    uploadAttachmentToStorage.mockResolvedValueOnce();
    confirmPurchaseReceiptAttachment.mockResolvedValueOnce({
      id: 'new-att-id',
      file_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024,
    });

    render(
      <ReceiptAttachmentsSection
        shopId={mockShopId}
        purchaseId={mockPurchaseId}
        receiptId={mockReceiptId}
        canUpload={true}
        canView={true}
      />
    );

    const input = screen.getByTestId('receipt-attachment-input');
    const validPdf = new File(['dummy-content'], 'receipt.pdf', {
      type: 'application/pdf',
    });

    fireEvent.change(input, { target: { files: [validPdf] } });

    await waitFor(() => {
      expect(screen.getByText('receipt.pdf')).toBeInTheDocument();
      expect(screen.getByText(/Ready to upload/)).toBeInTheDocument();
    });

    // Click upload
    const uploadBtn = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      expect(getPurchaseReceiptAttachmentUploadUrl).toHaveBeenCalledOnce();
      expect(uploadAttachmentToStorage).toHaveBeenCalledOnce();
      expect(confirmPurchaseReceiptAttachment).toHaveBeenCalledOnce();
      expect(screen.getByText(/Uploaded successfully/)).toBeInTheDocument();
    });
  });

  it('allows retrying failed upload without losing state', async () => {
    listPurchaseReceiptAttachments.mockResolvedValueOnce([]);
    getPurchaseReceiptAttachmentUploadUrl.mockRejectedValueOnce(
      new Error('Network error during upload URL generation')
    );

    render(
      <ReceiptAttachmentsSection
        shopId={mockShopId}
        purchaseId={mockPurchaseId}
        receiptId={mockReceiptId}
        canUpload={true}
        canView={true}
      />
    );

    const input = screen.getByTestId('receipt-attachment-input');
    const validPdf = new File(['dummy-content'], 'receipt.pdf', {
      type: 'application/pdf',
    });

    fireEvent.change(input, { target: { files: [validPdf] } });

    const uploadBtn = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      expect(
        screen.getByText('Network error during upload URL generation')
      ).toBeInTheDocument();
    });

    // Mock success for second attempt
    getPurchaseReceiptAttachmentUploadUrl.mockResolvedValueOnce({
      signedUrl: 'https://storage.mock/upload/path',
      token: 'upload-token',
      storagePath: 'path/to/receipt.pdf',
    });
    uploadAttachmentToStorage.mockResolvedValueOnce();
    confirmPurchaseReceiptAttachment.mockResolvedValueOnce({
      id: 'retry-att-id',
      file_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024,
    });

    const retryBtn = screen.getByTitle('Retry upload');
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(confirmPurchaseReceiptAttachment).toHaveBeenCalledOnce();
      expect(screen.getByText(/Uploaded successfully/)).toBeInTheDocument();
    });
  });

  it('hides upload controls when canUpload is false', () => {
    listPurchaseReceiptAttachments.mockResolvedValueOnce([]);

    render(
      <ReceiptAttachmentsSection
        shopId={mockShopId}
        purchaseId={mockPurchaseId}
        receiptId={mockReceiptId}
        canUpload={false}
        canView={true}
      />
    );

    expect(screen.queryByText('Select Files')).not.toBeInTheDocument();
  });
});

describe('ReceivePurchaseModal attachment integration', () => {
  const mockPurchaseForReceive = {
    id: mockPurchaseId,
    purchase_order_number: 'PO-2026-REC',
    status: 'ordered',
    items: [
      {
        id: 'item-101',
        ordered_quantity: 10,
        received_quantity: 0,
        unit_cost: 100,
        product: { name: 'Cooking Oil 1L', unit: 'L' },
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders attachments section after receipt completes and never re-triggers receive on retry', async () => {
    listPurchaseReceiptAttachments.mockResolvedValue([]);
    apiClient.post.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: mockReceiptId,
          status: 'received',
        },
      },
    });

    render(
      <ReceivePurchaseModal
        isOpen={true}
        onClose={vi.fn()}
        purchase={mockPurchaseForReceive}
        shopId={mockShopId}
        onSuccess={vi.fn()}
        canUploadAttachments={true}
        canViewAttachments={true}
      />
    );

    fireEvent.click(
      screen.getByText(/I confirm that the above quantities have been physically inspected/)
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Stock Receipt' }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText('Receipt Documents & Invoices')
      ).toBeInTheDocument();
      expect(screen.getByText('Done / Close')).toBeInTheDocument();
    });

    // The receive button should no longer exist since receipt is complete
    expect(screen.queryByRole('button', { name: 'Confirm Stock Receipt' })).not.toBeInTheDocument();
  });
});

describe('PurchaseDetailsModal attachment integration', () => {
  const mockPurchaseDetails = {
    id: mockPurchaseId,
    purchase_order_number: 'PO-2026-DET',
    status: 'received',
    items: [],
    receipts: [
      {
        id: mockReceiptId,
        received_at: '2026-11-19T10:00:00Z',
        idempotency_key: 'rcpt-key-1',
        notes: 'Warehouse batch received',
        receipt_items: [],
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays receipt attachments section inside receipt history', async () => {
    apiClient.get.mockResolvedValueOnce({
      data: { success: true, data: mockPurchaseDetails },
    });
    listPurchaseReceiptAttachments.mockResolvedValueOnce([
      {
        id: mockAttachmentId,
        file_name: 'delivery_slip.pdf',
        mime_type: 'application/pdf',
        size_bytes: 2048,
      },
    ]);

    render(
      <PurchaseDetailsModal
        isOpen={true}
        onClose={vi.fn()}
        purchaseId={mockPurchaseId}
        shopId={mockShopId}
        canReceive={true}
        canUploadAttachments={true}
        canViewAttachments={true}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/PO-2026-DET/)).toBeInTheDocument();
      expect(screen.getByText('Receipt Documents & Invoices')).toBeInTheDocument();
      expect(screen.getByText('delivery_slip.pdf')).toBeInTheDocument();
    });
  });
});
