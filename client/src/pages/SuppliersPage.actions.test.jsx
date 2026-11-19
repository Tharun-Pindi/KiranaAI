import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import SuppliersPage from './SuppliersPage.jsx';

// Mock ShopContext
vi.mock('../context/ShopContext.jsx', () => ({
  useShop: vi.fn(),
}));

// Mock apiClient
vi.mock('../lib/api.js', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

import { useShop } from '../context/ShopContext.jsx';
import { apiClient } from '../lib/api.js';

describe('SuppliersPage action buttons (edit/delete) and permission handling', () => {
  const mockShop = { id: 'shop-uuid', owner_id: 'user-uuid' };

  beforeEach(() => {
    vi.resetAllMocks();
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => true),
    });
  });

  test('renders edit and delete icons when permission is granted', async () => {
    const supplier = { id: '1', name: 'Acme', contact_person: 'John', email: 'j@acme.com', phone: '123', is_active: true };
    apiClient.get.mockResolvedValueOnce({ data: { data: [supplier] } });

    render(<SuppliersPage />);
    // wait for supplier row
    await waitFor(() => expect(screen.getByText('Acme')).toBeInTheDocument());
    // edit icon (Pencil) should be present
    const editBtn = screen.getByLabelText('Edit supplier');
    expect(editBtn).toBeInTheDocument();
    // delete icon (Trash2) should be present
    const deleteBtn = screen.getByLabelText('Delete supplier');
    expect(deleteBtn).toBeInTheDocument();
    // click edit to ensure it opens modal (modal rendering tested elsewhere)
    fireEvent.click(editBtn);
    // modal should now be open; check for presence of submit button (test id)
    await waitFor(() => expect(screen.getByTestId('submit-supplier')).toBeInTheDocument());
  });

  test('does not render edit/delete icons when permission is missing', async () => {
    useShop.mockReturnValue({
      currentShop: mockShop,
      hasPermission: vi.fn(() => false),
    });
    const supplier = { id: '1', name: 'Acme', contact_person: 'John', email: 'j@acme.com', phone: '123', is_active: true };
    apiClient.get.mockResolvedValueOnce({ data: { data: [supplier] } });
    render(<SuppliersPage />);
    await waitFor(() => expect(screen.getByText('Acme')).toBeInTheDocument());
    expect(screen.queryByLabelText('Edit supplier')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete supplier')).not.toBeInTheDocument();
  });

  test('deletes a supplier after confirmation and refreshes list', async () => {
    // initial fetch returns one supplier
    const supplier = { id: '1', name: 'Acme', contact_person: 'John', email: 'j@acme.com', phone: '123', is_active: true };
    apiClient.get.mockResolvedValueOnce({ data: { data: [supplier] } });
    // mock delete success
    apiClient.delete.mockResolvedValueOnce({ data: { success: true, data: {} } });
    // after deletion, next fetch returns empty list
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });

    render(<SuppliersPage />);
    await waitFor(() => expect(screen.getByText('Acme')).toBeInTheDocument());
    const deleteBtn = screen.getByLabelText('Delete supplier');
    fireEvent.click(deleteBtn);

    // confirmation dialog appears
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    // click Delete Supplier button inside dialog
    const confirmBtn = screen.getByText('Delete Supplier');
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/suppliers/1?shop_id=shop-uuid'));
    // success message should appear
    await waitFor(() => expect(screen.getByText('Supplier archived successfully')).toBeInTheDocument());
    // empty state should be shown after refresh
    await waitFor(() => expect(screen.getByText('No suppliers found.')).toBeInTheDocument());
  });

  test('cancels deletion when user declines confirmation', async () => {
    const supplier = { id: '1', name: 'Acme', contact_person: 'John', email: 'j@acme.com', phone: '123', is_active: true };
    apiClient.get.mockResolvedValueOnce({ data: { data: [supplier] } });
    render(<SuppliersPage />);
    await waitFor(() => expect(screen.getByText('Acme')).toBeInTheDocument());
    const deleteBtn = screen.getByLabelText('Delete supplier');
    fireEvent.click(deleteBtn);

    // confirmation dialog appears
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    // click Cancel button
    const cancelBtn = screen.getByText('Cancel');
    fireEvent.click(cancelBtn);

    // delete should not be called
    expect(apiClient.delete).not.toHaveBeenCalled();
    // dialog should close
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // supplier still present
    expect(screen.getByText('Acme')).toBeInTheDocument();
  });
});

