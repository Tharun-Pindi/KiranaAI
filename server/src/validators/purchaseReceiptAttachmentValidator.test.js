import { describe, it, expect } from "vitest";
import {
  purchaseReceiptAttachmentUploadSchema,
  purchaseReceiptAttachmentConfirmSchema,
} from "./purchaseReceiptAttachmentValidator.js";

// Helper to generate a valid UUID (static for test stability)
const VALID_UUID = "123e4567-e89b-12d3-a456-426614174000";

// Helper to create a long string of specified length
function repeatChar(char, length) {
  return Array.from({ length }, () => char).join("");
}

describe("purchaseReceiptAttachmentUploadSchema", () => {
  it("accepts valid PDF, JPEG and PNG payloads", () => {
    const base = {
      shop_id: VALID_UUID,
      file_name: "receipt.pdf",
      mime_type: "application/pdf",
      size_bytes: 1,
    };
    const pdf = purchaseReceiptAttachmentUploadSchema.safeParse(base);
    expect(pdf.success).toBe(true);

    const jpeg = purchaseReceiptAttachmentUploadSchema.safeParse({
      ...base,
      file_name: "image.jpeg",
      mime_type: "image/jpeg",
    });
    expect(jpeg.success).toBe(true);

    const png = purchaseReceiptAttachmentUploadSchema.safeParse({
      ...base,
      file_name: "photo.png",
      mime_type: "image/png",
    });
    expect(png.success).toBe(true);
  });

  it("accepts exactly 10,485,760 bytes", () => {
    const payload = {
      shop_id: VALID_UUID,
      file_name: "big.pdf",
      mime_type: "application/pdf",
      size_bytes: 10_485_760,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(true);
  });

  it("rejects files larger than 10,485,760 bytes", () => {
    const payload = {
      shop_id: VALID_UUID,
      file_name: "too-big.pdf",
      mime_type: "application/pdf",
      size_bytes: 10_485_761,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects unsupported MIME types", () => {
    const payload = {
      shop_id: VALID_UUID,
      file_name: "doc.txt",
      mime_type: "text/plain",
      size_bytes: 100,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects invalid shop UUIDs", () => {
    const payload = {
      shop_id: "not-a-uuid",
      file_name: "receipt.pdf",
      mime_type: "application/pdf",
      size_bytes: 100,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects empty or whitespace-only filenames", () => {
    const payload = {
      shop_id: VALID_UUID,
      file_name: "   ",
      mime_type: "application/pdf",
      size_bytes: 100,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects filenames longer than 255 characters", () => {
    const longName = repeatChar("a", 256) + ".pdf";
    const payload = {
      shop_id: VALID_UUID,
      file_name: longName,
      mime_type: "application/pdf",
      size_bytes: 100,
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects unexpected fields", () => {
    const payload = {
      shop_id: VALID_UUID,
      file_name: "receipt.pdf",
      mime_type: "application/pdf",
      size_bytes: 100,
      extra: "not allowed",
    };
    const res = purchaseReceiptAttachmentUploadSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });
});

describe("purchaseReceiptAttachmentConfirmSchema", () => {
  const baseValid = {
    shop_id: VALID_UUID,
    storage_path: "uploads/receipt.pdf",
    file_name: "receipt.pdf",
    mime_type: "application/pdf",
    size_bytes: 1000,
  };

  it("accepts a valid confirmation payload", () => {
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(baseValid);
    expect(res.success).toBe(true);
  });

  it("rejects an invalid UUID", () => {
    const payload = { ...baseValid, shop_id: "bad-uuid" };
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects an empty storage path", () => {
    const payload = { ...baseValid, storage_path: "   " };
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects storage paths longer than 500 characters", () => {
    const longPath = repeatChar("a", 501);
    const payload = { ...baseValid, storage_path: longPath };
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects unsupported MIME types", () => {
    const payload = { ...baseValid, mime_type: "text/plain" };
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });

  it("rejects invalid file sizes: zero, negative, fractional, over‑limit", () => {
    const zero = { ...baseValid, size_bytes: 0 };
    const negative = { ...baseValid, size_bytes: -5 };
    const fractional = { ...baseValid, size_bytes: 1.5 };
    const over = { ...baseValid, size_bytes: 10_485_761 };
    expect(purchaseReceiptAttachmentConfirmSchema.safeParse(zero).success).toBe(false);
    expect(purchaseReceiptAttachmentConfirmSchema.safeParse(negative).success).toBe(false);
    expect(purchaseReceiptAttachmentConfirmSchema.safeParse(fractional).success).toBe(false);
    expect(purchaseReceiptAttachmentConfirmSchema.safeParse(over).success).toBe(false);
  });

  it("rejects unexpected fields", () => {
    const payload = { ...baseValid, extra: "unexpected" };
    const res = purchaseReceiptAttachmentConfirmSchema.safeParse(payload);
    expect(res.success).toBe(false);
  });
});
