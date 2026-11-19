import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import AddSupplierModal from './AddSupplierModal.jsx';


describe('AddSupplierModal', () => {
  const onClose = vi.fn();
  const onSupplierCreated = vi.fn();

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('renders when open and closes on cancel button', async () => {
    render(
      <AddSupplierModal isOpen={true} onClose={onClose} onSupplierCreated={onSupplierCreated} />
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/close dialog/i));
    expect(onClose).toHaveBeenCalled();
  });

  test('requires supplier name', async () => {
    render(
      <AddSupplierModal isOpen={true} onClose={onClose} onSupplierCreated={onSupplierCreated} />
    );
    fireEvent.click(screen.getByTestId('submit-supplier'));
    await waitFor(() => {
      expect(screen.getByTestId('error-name')).toHaveTextContent('Name is required');
    });
    expect(onSupplierCreated).not.toHaveBeenCalled();
  });

  test('validates optional email format', async () => {
    render(
      <AddSupplierModal isOpen={true} onClose={onClose} onSupplierCreated={onSupplierCreated} />
    );
    // Fill required name first
    fireEvent.change(screen.getByTestId('supplier-name-input'), { target: { value: 'Acme' } });
    // Fill invalid email
    fireEvent.change(screen.getByTestId('supplier-email-input'), { target: { value: 'bad-email' } });
    fireEvent.click(screen.getByTestId('submit-supplier'));
    await waitFor(() => {
      expect(screen.getByTestId('error-email')).toHaveTextContent('Invalid email format');
    });
    expect(onSupplierCreated).not.toHaveBeenCalled();
  });

  test('successful supplier creation calls callback and closes', async () => {
    onSupplierCreated.mockResolvedValueOnce();
    render(
      <AddSupplierModal isOpen={true} onClose={onClose} onSupplierCreated={onSupplierCreated} />
    );
    fireEvent.change(screen.getByTestId('supplier-name-input'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByTestId('submit-supplier'));
    await waitFor(() => {
      expect(onSupplierCreated).toHaveBeenCalledWith(expect.objectContaining({ name: 'Acme' }));
    });
    // onClose should be called after successful creation
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  test('failed creation keeps modal open and shows error', async () => {
    const error = new Error('Server error');
    onSupplierCreated.mockRejectedValueOnce(error);
    render(
      <AddSupplierModal isOpen={true} onClose={onClose} onSupplierCreated={onSupplierCreated} />
    );
    fireEvent.change(screen.getByTestId('supplier-name-input'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByTestId('submit-supplier'));
    await waitFor(() => {
      expect(onSupplierCreated).toHaveBeenCalled();
    });
    // modal should still be in document
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // error message displayed
    expect(screen.getByText(/server error/i)).toBeInTheDocument();
    // onClose should NOT have been called
    expect(onClose).not.toHaveBeenCalled();
  });
});
