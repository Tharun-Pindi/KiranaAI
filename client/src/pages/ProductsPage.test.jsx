import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProductsPage from "./ProductsPage.jsx";

const { mockApiClient, mockUseShop } = vi.hoisted(() => ({
  mockApiClient: {
    get: vi.fn(),
    patch: vi.fn(),
  },
  mockUseShop: vi.fn(),
}));

vi.mock("../context/ShopContext.jsx", () => ({
  useShop: mockUseShop,
}));

vi.mock("../lib/api.js", () => ({
  default: mockApiClient,
}));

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

describe("ProductsPage archive action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({ currentShop: mockShop });
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("archives a product and refreshes the product list", async () => {
    mockApiClient.get
      .mockResolvedValueOnce({ data: { data: [mockProduct] } })
      .mockResolvedValueOnce({ data: { data: [] } });

    mockApiClient.patch.mockResolvedValueOnce({
      data: { success: true },
    });

    render(<ProductsPage />);

    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));

    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid/archive?shop_id=shop-uuid"
      );
    });

    await waitFor(() => {
      expect(mockApiClient.get).toHaveBeenCalledTimes(2);
    });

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

    mockApiClient.get.mockResolvedValueOnce({
      data: { data: [mockProduct] },
    });

    render(<ProductsPage />);

    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));

    expect(mockApiClient.patch).not.toHaveBeenCalled();
    expect(mockApiClient.get).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Rice")).toBeInTheDocument();
  });

  it("displays an error when the archive API request fails", async () => {
    mockApiClient.get.mockResolvedValueOnce({
      data: { data: [mockProduct] },
    });

    mockApiClient.patch.mockRejectedValueOnce({
      response: {
        data: {
          error: {
            message: "You do not have permission to archive this product",
          },
        },
      },
    });

    render(<ProductsPage />);

    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));

    expect(
      await screen.findByText(
        "You do not have permission to archive this product"
      )
    ).toBeInTheDocument();

    expect(screen.getByText("Rice")).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "Archive product" })
    ).toBeEnabled();
  });

  it("shows a success message after archiving a product", async () => {
    mockApiClient.get
      .mockResolvedValueOnce({ data: { data: [mockProduct] } })
      .mockResolvedValueOnce({ data: { data: [] } });

    mockApiClient.patch.mockResolvedValueOnce({
      data: { success: true },
    });

    render(<ProductsPage />);

    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Product archived successfully"
    );
  });
});