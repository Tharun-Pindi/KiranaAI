import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import SupplierProductsModal from "./SupplierProductsModal.jsx";

// Mock the apiClient used inside the component
vi.mock("../../lib/api", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiClient } from "../../lib/api";

const mockSupplier = { id: "supplier-uuid", name: "Acme" };
const mockShopId = "shop-uuid";

function mockProducts() {
  return [
    { id: "prod-1", name: "Product One", sku: "SKU1" },
    { id: "prod-2", name: "Product Two", sku: "SKU2" },
  ];
}

function mockAssociations() {
  return [
    {
      id: "assoc-1",
      product_id: "prod-1",
      supplier_sku: "SUPSKU",
      last_purchase_cost: 10.5,
      lead_time_days: 3,
      is_preferred: true,
    },
  ];
}

describe("SupplierProductsModal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  test("fetches associations and products on open", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } }); // associations
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } }); // products

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledWith(
        `/suppliers/${mockSupplier.id}/products?shop_id=${mockShopId}`
      );
      expect(apiClient.get).toHaveBeenCalledWith(`/products?shop_id=${mockShopId}`);
    });
  });

  test("displays associated product name and SKU", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    // Wait for data to load
    await waitFor(() => screen.getByText("Product One"));
    expect(screen.getByText("Product One")).toHaveClass("break-words");
    expect(screen.getByText("SKU: SKU1")).toHaveClass("break-all", "text-xs");
  });

  test("contains long supplier and product values in the scrollable modal", async () => {
    const longSupplierName = "SupplierName".repeat(12);
    const longProductName = "ProductName".repeat(12);
    const longSku = "SKU".repeat(24);
    apiClient.get.mockResolvedValueOnce({
      data: {
        data: [{
          id: "assoc-long",
          product_id: "prod-long",
          supplier_sku: longSku,
          is_preferred: false,
        }],
      },
    });
    apiClient.get.mockResolvedValueOnce({
      data: {
        data: [{ id: "prod-long", name: longProductName, sku: longSku }],
      },
    });

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={{ id: "supplier-long", name: longSupplierName }}
        shopId={mockShopId}
        canManage={false}
      />
    );

    const title = screen.getByRole("heading", {
      name: `${longSupplierName} – Product Associations`,
    });
    expect(title).toHaveClass("break-words");
    expect(await screen.findByText(longProductName)).toHaveClass("break-words");
    expect(screen.getByText(`SKU: ${longSku}`)).toHaveClass("break-all", "text-xs");
    expect(screen.getByText(longSku)).toHaveClass("break-all");

    const dialog = screen.getByRole("dialog");
    const modal = dialog.firstElementChild;
    expect(modal).toHaveClass("max-h-[90vh]", "flex-col");
    expect(modal.lastElementChild).toHaveClass("overflow-y-auto");
    const table = screen.getByRole("table");
    expect(table).toHaveClass("min-w-[48rem]");
    expect(table.closest(".overflow-x-auto")).toContainElement(table);
  });

  test("displays supplier SKU, cost, lead time and preferred flag", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
        isOwner={true}
      />
    );

    await waitFor(() => screen.getByText("SUPSKU"));
    expect(screen.getByText("SUPSKU")).toBeInTheDocument();
    expect(screen.getByText("10.5")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Yes")).toBeInTheDocument();
    expect(screen.getByText("Last Purchase Cost (optional)")).toBeInTheDocument();
  });

  test("hides staff costs and omits last_purchase_cost from association requests", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } });
    apiClient.post.mockResolvedValueOnce({});

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
        isOwner={false}
      />
    );

    await waitFor(() => screen.getByText("Product One"));
    expect(screen.queryByText("Last Purchase Cost")).not.toBeInTheDocument();
    expect(screen.queryByText("10.5")).not.toBeInTheDocument();
    expect(screen.queryByText("Last Purchase Cost (optional)")).not.toBeInTheDocument();

    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], {
      target: { value: "prod-2" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        `/suppliers/${mockSupplier.id}/products?shop_id=${mockShopId}`,
        { shop_id: mockShopId, product_id: "prod-2" }
      );
    });
    expect(apiClient.post.mock.calls[0][1]).not.toHaveProperty("last_purchase_cost");
  });

  test("shows loading, empty and error states", async () => {
    // Loading state – use a pending promise for associations
    const pending = new Promise(() => {});
    apiClient.get.mockReturnValueOnce(pending); // associations pending
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // products (won't be used yet)

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    expect(screen.getByText(/Loading associations…/i)).toBeInTheDocument();

    // Empty state
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // associations empty
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // products empty
    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );
    await waitFor(() => screen.getByText(/No products associated./i));
    expect(screen.getByText(/No products associated./i)).toBeInTheDocument();

    // Error state
    const error = new Error("Network error");
    error.response = { data: { error: { message: "Failed to load" } } };
    apiClient.get.mockRejectedValueOnce(error);
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // products still ok
    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );
    await waitFor(() => screen.getByText(/Failed to load/));
    expect(screen.getByText(/Failed to load/)).toBeInTheDocument();
  });

  test("allows adding an unassociated product when canManage is true", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // no associations
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    apiClient.post.mockResolvedValueOnce({});

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        `/suppliers/${mockSupplier.id}/products?shop_id=${mockShopId}`,
        expect.objectContaining({ product_id: "prod-2", shop_id: mockShopId })
      );
    });
  });

  test("sends exact POST payload preserving zero values", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    apiClient.post.mockResolvedValueOnce({});

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
        isOwner={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.change(screen.getAllByRole("spinbutton").slice(-2)[0], { target: { value: "0" } });
    fireEvent.change(screen.getAllByRole("spinbutton").slice(-2)[1], { target: { value: "0" } });
    fireEvent.click(screen.getByLabelText(/Mark as preferred supplier/i));
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        `/suppliers/${mockSupplier.id}/products?shop_id=${mockShopId}`,
        expect.objectContaining({
          shop_id: mockShopId,
          product_id: "prod-2",
          last_purchase_cost: 0,
          lead_time_days: 0,
          is_preferred: true,
        })
      );
    });
  });

  test("rejects invalid cost and lead time without POST", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
        isOwner={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.change(screen.getAllByRole("spinbutton").slice(-2)[0], { target: { value: "-5" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => screen.getByText(/must be a non‑negative number/i));
    expect(apiClient.post).not.toHaveBeenCalled();

    // Reset and test lead time invalid
    vi.clearAllMocks();
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
        isOwner={true}
      />
    );
    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.change(screen.getAllByRole("spinbutton").slice(-2)[1], { target: { value: "-1" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);
    await waitFor(() => screen.getByText(/must be a non‑negative integer/i));
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  test("prevents duplicate submission", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    // Post returns a never‑resolving promise
    apiClient.post.mockImplementation(() => new Promise(() => {}));

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    const button = screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0];
    fireEvent.click(button);
    fireEvent.click(button); // second click while submitting
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  test("hides add form when canManage is false but shows associations", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: mockAssociations() } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={false}
      />
    );

    await waitFor(() => screen.getByText("Product One"));
    expect(screen.queryByLabelText(/Product \*/i)).not.toBeInTheDocument();
  });

  test("displays success message after adding and retains it if refresh fails", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } }); // initial associations empty
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } }); // products
    apiClient.post.mockResolvedValueOnce({});
    // After POST, refresh associations will reject
    const refreshError = new Error("Refresh failed");
    refreshError.response = { data: { error: { message: "Refresh failed" } } };
    apiClient.get.mockRejectedValueOnce(refreshError);

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => screen.getByText(/Association added successfully/i));
    // Refresh error should be displayed but success remains
    await screen.findAllByText(/Refresh failed/i);
    expect(screen.getByText(/Association added successfully/i)).toBeInTheDocument();
  });

  test("handles API duplicate/preferred conflict error", async () => {
    apiClient.get.mockResolvedValueOnce({ data: { data: [] } });
    apiClient.get.mockResolvedValueOnce({ data: { data: mockProducts() } });
    const conflictErr = new Error("Conflict");
    conflictErr.response = { data: { error: { message: "Association already exists" } } };
    apiClient.post.mockRejectedValueOnce(conflictErr);

    render(
      <SupplierProductsModal
        isOpen={true}
        onClose={() => {}}
        supplier={mockSupplier}
        shopId={mockShopId}
        canManage={true}
      />
    );

    await waitFor(() => screen.getByLabelText(/Product \*/i));
    fireEvent.change(screen.getAllByRole("combobox").slice(-1)[0], { target: { value: "prod-2" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Add Association/i }).slice(-1)[0]);

    await waitFor(() => screen.getByText(/Association already exists/i));
    expect(screen.getByText(/Association already exists/i)).toBeInTheDocument();
  });
});
