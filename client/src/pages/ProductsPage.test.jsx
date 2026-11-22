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

const mockCategories = [
  { id: "cat-uuid-1", shop_id: "shop-uuid", name: "Grains", is_active: true },
  { id: "cat-uuid-2", shop_id: "shop-uuid", name: "Dairy", is_active: true },
];

const mockProduct = {
  id: "product-uuid",
  name: "Rice",
  sku: "RICE-001",
  barcode: "123456789",
  category_id: "cat-uuid-1",
  unit: "kg",
  selling_price: 60,
  purchase_cost: 45,
  min_stock_level: 5,
};

const defaultGetHandler = (url) => {
  if (url.startsWith("/categories")) {
    return Promise.resolve({ data: { data: mockCategories } });
  }
  if (url.startsWith("/products")) {
    return Promise.resolve({ data: { data: [mockProduct] } });
  }
  return Promise.resolve({ data: { data: [] } });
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
    mockApiClient.get.mockImplementation(defaultGetHandler);
    vi.spyOn(window, "confirm");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("clicking Archive opens the in-app confirmation modal with product details and no window.confirm", async () => {
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Archive Product?" })).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Rice");
    expect(
      screen.getByText(/Archiving removes it from the active product list/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archive Product" })).toBeInTheDocument();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("cancel closes the modal without calling the archive API", async () => {
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(mockApiClient.patch).not.toHaveBeenCalled();
    expect(screen.getByText("Rice")).toBeInTheDocument();
  });

  it("archives the correct product, shows success message, closes modal, and refreshes the list", async () => {
    let productFetchCount = 0;
    mockApiClient.get.mockImplementation((url) => {
      if (url.startsWith("/categories")) {
        return Promise.resolve({ data: { data: mockCategories } });
      }
      if (url.startsWith("/products")) {
        productFetchCount += 1;
        if (productFetchCount === 1) {
          return Promise.resolve({ data: { data: [mockProduct] } });
        }
        return Promise.resolve({ data: { data: [] } });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    mockApiClient.patch.mockResolvedValueOnce({ data: { success: true } });

    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive Product" }));

    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid/archive?shop_id=shop-uuid"
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Product archived successfully");
      expect(screen.queryByText("Rice")).not.toBeInTheDocument();
      expect(screen.getByText("No products found")).toBeInTheDocument();
    });
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("disables both modal buttons while the archive request is in progress", async () => {
    let resolvePatch;
    const patchPromise = new Promise((resolve) => {
      resolvePatch = resolve;
    });
    mockApiClient.patch.mockReturnValueOnce(patchPromise);

    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    const confirmBtn = screen.getByRole("button", { name: "Archive Product" });

    fireEvent.click(confirmBtn);

    expect(confirmBtn).toBeDisabled();
    expect(confirmBtn).toHaveTextContent("Archiving…");
    expect(cancelBtn).toBeDisabled();

    resolvePatch({ data: { success: true } });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("keeps modal open and displays error when the archive API request fails", async () => {
    mockApiClient.patch.mockRejectedValueOnce({
      response: {
        data: { error: { message: "You do not have permission to archive this product" } },
      },
    });

    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive product" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Archive Product" }));

    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid/archive?shop_id=shop-uuid"
      );
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByText("You do not have permission to archive this product")
    ).toBeInTheDocument();

    // Verify modal is still functional and can be cancelled after error
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});

// Purchase cost access tests
describe("ProductsPage purchase cost access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiClient.get.mockImplementation(defaultGetHandler);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("owner sees purchase cost column and can submit it", async () => {
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });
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

  it("uses a mobile-safe product form with a scrollable body and persistent footer", async () => {
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });

    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));

    const dialog = screen.getByRole("dialog", { name: "Add Product" });
    const form = dialog.querySelector("form");
    const fieldGrid = form.querySelector(".grid");
    const scrollRegion = fieldGrid.parentElement;
    const saveButton = screen.getByRole("button", { name: "Save" });

    expect(dialog.firstElementChild).toHaveClass("max-h-[90vh]", "overflow-hidden");
    expect(fieldGrid).toHaveClass("grid-cols-1", "sm:grid-cols-2");
    expect(scrollRegion).toHaveClass(
      "overflow-x-hidden",
      "overflow-y-auto",
      "min-h-0",
    );
    expect(scrollRegion).toContainElement(screen.getByLabelText("Name *"));
    expect(scrollRegion).not.toContainElement(saveButton);
    expect(saveButton.parentElement).toHaveClass("shrink-0");
  });

  it("staff with manage permission does not see purchase cost column or field and omits it from POST", async () => {
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => true),
    });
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

  it("staff with manage permission can edit product without purchase cost field", async () => {
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => true),
    });
    mockApiClient.patch.mockResolvedValue({ data: { success: true } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Edit product/i }));
    expect(screen.queryByLabelText("Purchase Cost")).not.toBeInTheDocument();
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

  it("staff without manage permission cannot see add, edit, or archive controls", async () => {
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "staff" },
      hasPermission: vi.fn(() => false),
    });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive product" })).not.toBeInTheDocument();
    expect(mockApiClient.post).not.toHaveBeenCalled();
    expect(mockApiClient.patch).not.toHaveBeenCalled();
  });
});

// Category selection tests
describe("ProductsPage category selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseShop.mockReturnValue({
      currentShop: mockShop,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });
    mockApiClient.get.mockImplementation(defaultGetHandler);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads and displays category options with database UUIDs as values", async () => {
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));

    const categorySelect = screen.getByLabelText("Category");
    expect(categorySelect).toBeInTheDocument();

    const options = Array.from(categorySelect.querySelectorAll("option"));
    expect(options).toHaveLength(3); // "No category", "Grains", "Dairy"
    expect(options[0]).toHaveValue("");
    expect(options[0]).toHaveTextContent("No category");
    expect(options[1]).toHaveValue("cat-uuid-1");
    expect(options[1]).toHaveTextContent("Grains");
    expect(options[2]).toHaveValue("cat-uuid-2");
    expect(options[2]).toHaveTextContent("Dairy");
  });

  it("sends selected category UUID (never category name) in product creation payload", async () => {
    mockApiClient.post.mockResolvedValueOnce({ data: { success: true, data: { id: "new-prod-id" } } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    fireEvent.change(screen.getByLabelText("Name *"), { target: { value: "Milk" } });
    fireEvent.change(screen.getByLabelText("Unit *"), { target: { value: "liter" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "cat-uuid-2" } });

    fireEvent.click(screen.getByRole("button", { name: /Save/i }));

    await waitFor(() => {
      expect(mockApiClient.post).toHaveBeenCalledWith(
        "/products",
        expect.objectContaining({
          name: "Milk",
          unit: "liter",
          category_id: "cat-uuid-2",
          shop_id: "shop-uuid",
        })
      );
    });

    const payload = mockApiClient.post.mock.calls[0][1];
    expect(payload.category_id).toBe("cat-uuid-2");
    expect(payload.category_id).not.toBe("Dairy");
  });

  it("sends category_id as null when no category is selected", async () => {
    mockApiClient.post.mockResolvedValueOnce({ data: { success: true, data: { id: "new-prod-id" } } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    fireEvent.change(screen.getByLabelText("Name *"), { target: { value: "Salt" } });
    fireEvent.change(screen.getByLabelText("Unit *"), { target: { value: "pack" } });

    fireEvent.click(screen.getByRole("button", { name: /Save/i }));

    await waitFor(() => {
      expect(mockApiClient.post).toHaveBeenCalledWith(
        "/products",
        expect.objectContaining({
          name: "Salt",
          unit: "pack",
          category_id: null,
          shop_id: "shop-uuid",
        })
      );
    });
  });

  it("preselects existing product category UUID when editing", async () => {
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit product/i }));

    const categorySelect = screen.getByLabelText("Category");
    expect(categorySelect.value).toBe("cat-uuid-1");
  });

  it("sends updated category UUID on edit save", async () => {
    mockApiClient.patch.mockResolvedValueOnce({ data: { success: true } });
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit product/i }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "cat-uuid-2" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/i }));

    await waitFor(() => {
      expect(mockApiClient.patch).toHaveBeenCalledWith(
        "/products/product-uuid?shop_id=shop-uuid",
        expect.objectContaining({
          category_id: "cat-uuid-2",
        })
      );
    });
  });

  it("resets and reloads categories when shop changes", async () => {
    const shop1 = { id: "shop-1", name: "Shop One" };
    const shop2 = { id: "shop-2", name: "Shop Two" };
    const shop1Categories = [{ id: "cat-1", shop_id: "shop-1", name: "Snacks", is_active: true }];
    const shop2Categories = [{ id: "cat-2", shop_id: "shop-2", name: "Beverages", is_active: true }];

    mockApiClient.get.mockImplementation((url) => {
      if (url.includes("/categories?shop_id=shop-1")) {
        return Promise.resolve({ data: { data: shop1Categories } });
      }
      if (url.includes("/categories?shop_id=shop-2")) {
        return Promise.resolve({ data: { data: shop2Categories } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    mockUseShop.mockReturnValue({
      currentShop: shop1,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });

    const { rerender } = render(<ProductsPage />);

    await waitFor(() => {
      expect(mockApiClient.get).toHaveBeenCalledWith(
        "/categories?shop_id=shop-1",
        expect.any(Object)
      );
    });

    // Switch to shop 2
    mockUseShop.mockReturnValue({
      currentShop: shop2,
      currentMembership: { role: "owner" },
      hasPermission: vi.fn(() => true),
    });

    rerender(<ProductsPage />);

    await waitFor(() => {
      expect(mockApiClient.get).toHaveBeenCalledWith(
        "/categories?shop_id=shop-2",
        expect.any(Object)
      );
    });

    // Open add modal and verify shop2 categories are shown, not shop1
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    const categorySelect = screen.getByLabelText("Category");
    expect(categorySelect).toHaveTextContent("Beverages");
    expect(categorySelect).not.toHaveTextContent("Snacks");
  });

  it("displays loading state in category dropdown while fetching", async () => {
    let resolveCategories;
    const categoryPromise = new Promise((resolve) => {
      resolveCategories = resolve;
    });

    mockApiClient.get.mockImplementation((url) => {
      if (url.startsWith("/categories")) {
        return categoryPromise;
      }
      return Promise.resolve({ data: { data: [mockProduct] } });
    });

    render(<ProductsPage />);
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));

    const categorySelect = screen.getByLabelText("Category");
    expect(categorySelect).toBeDisabled();
    expect(screen.getByText("Loading categories…")).toBeInTheDocument();

    resolveCategories({ data: { data: mockCategories } });
    await waitFor(() => {
      expect(categorySelect).not.toBeDisabled();
      expect(screen.getByText("No category")).toBeInTheDocument();
    });
  });

  it("displays category error and allows retry", async () => {
    let attempt = 0;
    mockApiClient.get.mockImplementation((url) => {
      if (url.startsWith("/categories")) {
        attempt += 1;
        if (attempt === 1) {
          return Promise.reject(new Error("Network error"));
        }
        return Promise.resolve({ data: { data: mockCategories } });
      }
      return Promise.resolve({ data: { data: [mockProduct] } });
    });

    render(<ProductsPage />);
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));

    expect(await screen.findByText("Network error")).toBeInTheDocument();
    const retryBtn = screen.getByRole("button", { name: /Retry/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByText("Network error")).not.toBeInTheDocument();
      expect(screen.getByRole("option", { name: "Grains" })).toBeInTheDocument();
    });
  });

  it("displays category name in product table when matched", async () => {
    render(<ProductsPage />);
    expect(await screen.findByText("Rice")).toBeInTheDocument();
    // Since mockProduct has category_id: "cat-uuid-1", and mockCategories has name "Grains"
    expect(await screen.findByText("Grains")).toBeInTheDocument();
  });

  it("wraps long product names and identifiers inside the scrollable products table", async () => {
    const longName = "LongProductName".repeat(12);
    const longSku = "SKU".repeat(32);
    const longBarcode = "BARCODE".repeat(24);
    mockApiClient.get.mockImplementation((url) => {
      if (url.startsWith("/categories")) {
        return Promise.resolve({ data: { data: mockCategories } });
      }
      if (url.startsWith("/products")) {
        return Promise.resolve({
          data: {
            data: [{
              ...mockProduct,
              name: longName,
              sku: longSku,
              barcode: longBarcode,
            }],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(<ProductsPage />);

    expect(await screen.findByText(longName)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(table).toHaveClass("min-w-[64rem]");
    expect(table.closest(".overflow-x-auto")).toContainElement(table);
    expect(screen.getByText(longName)).toHaveClass("break-words");
    expect(screen.getByText(longSku)).toHaveClass("break-all");
    expect(screen.getByText(longBarcode)).toHaveClass("break-all");
  });
});
