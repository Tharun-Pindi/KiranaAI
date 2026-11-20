import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProductsPage from "./ProductsPage.jsx";

const { mockApiClient, mockUseShop } = vi.hoisted(() => ({
  mockApiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
  mockUseShop: vi.fn(),
}));

vi.mock("../context/ShopContext.jsx", () => ({ useShop: mockUseShop }));
vi.mock("../lib/api.js", () => ({ default: mockApiClient }));

const mockShop = { id: "shop-uuid", name: "Test Kirana Store" };

const mockProduct = {
  id: "product-uuid",
  name: "Rice",
  sku: "RICE-001",
  barcode: "123456789",
  category_id: "category-1",
  unit: "kg",
  selling_price: 60,
  purchase_cost: 45,
  min_stock_level: 5,
};

// Archive action tests
describe("ProductsPage archive action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("archives a product and refreshes the product list", async () => {
    mockApiClient.get
      .mockResolvedValueOnce({ data: { data: [mockProduct] } })
      .mockResolvedValueOnce({ data: { data: [] } });
    mockApiClient.patch.mockResolvedValueOnce({ data: { success: true } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid/archive?shop_id=shop-uuid"
      );
    });
    await waitFor(() => expect(mockApiClient.get).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(screen.queryByText("Rice")).not.toBeInTheDocument();
      expect(screen.getByText("No products found")).toBeInTheDocument();
    });
    expect(window.confirm).toHaveBeenCalledWith(
      "Are you sure you want to archive this product?"
    );
  });

  it("does not archive when the user cancels confirmation", async () => {
    window.confirm.mockReturnValue(false);
    mockApiClient.get.mockResolvedValueOnce({ data: { data: [mockProduct] } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    expect(mockApiClient.patch).not.toHaveBeenCalled();
    expect(mockApiClient.get).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Rice")).toBeInTheDocument();
  });

  it("displays an error when the archive API request fails", async () => {
    mockApiClient.get.mockResolvedValueOnce({ data: { data: [mockProduct] } });
    mockApiClient.patch.mockRejectedValueOnce({
      response: {
        data: { error: { message: "You do not have permission to archive this product" } },
      },
    });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalled();
      expect(
        screen.getByText(
          "You do not have permission to archive this product"
        )
      ).toBeInTheDocument();
    });
  });

  it("shows a success message after archiving a product", async () => {
    mockApiClient.get
      .mockResolvedValueOnce({ data: { data: [mockProduct] } })
      .mockResolvedValueOnce({ data: { data: [] } });
    mockApiClient.patch.mockResolvedValueOnce({ data: { success: true } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Product archived successfully"
      );
    });
  });
});

// Purchase cost access tests

describe("ProductsPage purchase cost access", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("owner sees purchase cost column and can submit it", async () => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });
    mockApiClient.get.mockResolvedValue({ data: { data: [mockProduct] } });
    mockApiClient.post.mockResolvedValue({ data: { data: { id: "new-id" } } });
    render(<ProductsPage />);
    expect(await screen.findByText("Purchase Cost")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    fireEvent.change(screen.getByLabelText("Name *"), { target: { value: "Wheat" } });
    fireEvent.change(screen.getByLabelText("Unit *"), { target: { value: "kg" } });
    fireEvent.change(screen.getByLabelText("Purchase Cost"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    await waitFor(() => {
      expect(mockApiClient.post).toHaveBeenCalledWith(
        "/products",
        expect.objectContaining({
          name: "Wheat",
          unit: "kg",
          purchase_cost: 30,
          shop_id: mockShop.id,
        })
      );
    });
  });

  it("staff with manage permission does not see purchase cost column or field and omits it from POST", async () => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => true),
    });
    mockApiClient.get.mockResolvedValue({ data: { data: [mockProduct] } });
    mockApiClient.post.mockResolvedValue({ data: { data: { id: "new-id" } } });
    render(<ProductsPage />);
    expect(screen.queryByText("Purchase Cost")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    expect(screen.queryByLabelText("Purchase Cost")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Name *"), { target: { value: "Wheat" } });
    fireEvent.change(screen.getByLabelText("Unit *"), { target: { value: "kg" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    await waitFor(() => {
      expect(mockApiClient.post).toHaveBeenCalled();
      const payload = mockApiClient.post.mock.calls[0][1];
      expect(payload).toMatchObject({ name: "Wheat", unit: "kg", shop_id: mockShop.id });
      expect(payload).not.toHaveProperty("purchase_cost");
    });
  });

  // New test: Staff can edit product fields without accessing purchase cost
  it("staff with manage permission can edit product without purchase cost field", async () => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => true),
    });
    mockApiClient.get.mockResolvedValue({ data: { data: [mockProduct] } });
    mockApiClient.patch.mockResolvedValue({ data: { success: true } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    // Edit button should be visible
    fireEvent.click(screen.getByRole("button", { name: /Edit product/i }));
    // Purchase Cost field should not be present
    expect(screen.queryByLabelText("Purchase Cost")).not.toBeInTheDocument();
    // Change name
    fireEvent.change(screen.getByLabelText("Name *"), { target: { value: "Updated Rice" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid?shop_id=shop-uuid",
        expect.objectContaining({ name: "Updated Rice" })
      );
    });
    const payload = mockApiClient.patch.mock.calls[0][1];
    expect(payload).toMatchObject({ name: "Updated Rice" });
    expect(payload).not.toHaveProperty("purchase_cost");
  });

  // New test: Staff without product-management permission cannot manage products
  it("staff without manage permission cannot see add, edit, or archive controls", async () => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => false),
    });
    mockApiClient.get.mockResolvedValue({ data: { data: [mockProduct] } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    // Buttons should not be present
    expect(screen.queryByRole("button", { name: /Add Product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive product" })).not.toBeInTheDocument();
    // Ensure no POST or PATCH calls were made
    expect(mockApiClient.post).not.toHaveBeenCalled();
    expect(mockApiClient.patch).not.toHaveBeenCalled();
  });

});
