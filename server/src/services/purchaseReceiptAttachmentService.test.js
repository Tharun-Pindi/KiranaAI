// Vitest tests for purchaseReceiptAttachmentService
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createPurchaseReceiptAttachmentUploadUrl,
  confirmPurchaseReceiptAttachment,
  listPurchaseReceiptAttachments,
  createPurchaseReceiptAttachmentDownloadUrl,
} from "./purchaseReceiptAttachmentService.js";
import { ApiError } from "../errors/ApiError.js";

// Define max size constant for test validations
const MAX_SIZE = 10_485_760; // 10 MiB

// Helper to build a mock Supabase client with per‑test behaviour
function makeMockClient(handlers = {}) {
  const client = {
    from: vi.fn((table) => {
      const handler = handlers[table] || {};
      const chain = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        insert: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
      };

      if (handler.select) chain.select = vi.fn(handler.select).mockReturnThis();
      if (handler.eq) chain.eq = vi.fn(handler.eq).mockReturnThis();
      if (handler.maybeSingle) chain.maybeSingle = vi.fn(handler.maybeSingle);
      if (handler.insert) chain.insert = vi.fn(handler.insert).mockReturnThis();
      if (handler.single) chain.single = vi.fn(handler.single);

      return chain;
    }),
  };

  return client;
}

// Mock storage provider
function makeMockStorage(overrides = {}) {
  return {
    generateUploadUrl: vi.fn().mockResolvedValue({ signedUrl: "signedUrl", token: "token" }),
    getObjectMetadata: vi.fn().mockResolvedValue({ sizeBytes: 1234, mimeType: "application/pdf" }),
    generateDownloadUrl: vi.fn().mockResolvedValue("downloadUrl"),
    ...overrides,
  };
}

const VALID_IDS = {
  shopId: "11111111-1111-1111-1111-111111111111",
  purchaseId: "22222222-2222-2222-2222-222222222222",
  receiptId: "33333333-3333-3333-3333-333333333333",
};

describe("createPurchaseReceiptAttachmentUploadUrl", () => {
  let storage;
  let client;

  beforeEach(() => {
    storage = makeMockStorage();
    client = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipts: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.receiptId, purchase_id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
    });
  });

  const mimeCases = [
    { mime: "application/pdf", name: "pdf" },
    { mime: "image/jpeg", name: "jpeg" },
    { mime: "image/png", name: "png" },
  ];

  mimeCases.forEach(({ mime, name }) => {
    it(`accepts valid ${name} request`, async () => {
      const result = await createPurchaseReceiptAttachmentUploadUrl(
        client,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: `file.${name}`,
          mimeType: mime,
          sizeBytes: 1024,
        }
      );
      expect(result).toMatchObject({ signedUrl: "signedUrl", token: "token" });
      // Path must contain all IDs and a UUID segment
      expect(result.storagePath).toMatch(
        new RegExp(`^${VALID_IDS.shopId}/${VALID_IDS.purchaseId}/${VALID_IDS.receiptId}/[0-9a-f-]+-file\\.${name}$`, "i")
      );
      expect(storage.generateUploadUrl).toHaveBeenCalledOnce();
    });
  });

  it("rejects unsupported MIME type", async () => {
    await expect(
      createPurchaseReceiptAttachmentUploadUrl(
        client,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: "file.txt",
          mimeType: "text/plain",
          sizeBytes: 1024,
        }
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("rejects zero, negative, fractional and over‑limit sizes", async () => {
    const badSizes = [0, -10, 0.5, MAX_SIZE + 1];
    for (const sz of badSizes) {
      await expect(
        createPurchaseReceiptAttachmentUploadUrl(
          client,
          storage,
          {
            shopId: VALID_IDS.shopId,
            purchaseId: VALID_IDS.purchaseId,
            receiptId: VALID_IDS.receiptId,
            fileName: "file.pdf",
            mimeType: "application/pdf",
            sizeBytes: sz,
          }
        )
      ).rejects.toBeInstanceOf(ApiError);
    }
  });

  it("rejects empty or non‑string fileName", async () => {
    await expect(
      createPurchaseReceiptAttachmentUploadUrl(
        client,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: "",
          mimeType: "application/pdf",
          sizeBytes: 1024,
        }
      )
    ).rejects.toBeInstanceOf(ApiError);

    await expect(
      createPurchaseReceiptAttachmentUploadUrl(
        client,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: 123,
          mimeType: "application/pdf",
          sizeBytes: 1024,
        }
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("fails when purchase verification fails", async () => {
    const failClient = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    });
    await expect(
      createPurchaseReceiptAttachmentUploadUrl(
        failClient,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: "file.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
        }
      )
    ).rejects.toBeInstanceOf(ApiError);
    expect(storage.generateUploadUrl).not.toHaveBeenCalled();
  });

  it("fails when receipt verification fails", async () => {
    const failClient = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipts: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    });
    await expect(
      createPurchaseReceiptAttachmentUploadUrl(
        failClient,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          fileName: "file.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
        }
      )
    ).rejects.toBeInstanceOf(ApiError);
    expect(storage.generateUploadUrl).not.toHaveBeenCalled();
  });
});

describe("confirmPurchaseReceiptAttachment", () => {
  let storage;
  let client;
  const storagePath = `${VALID_IDS.shopId}/${VALID_IDS.purchaseId}/${VALID_IDS.receiptId}/${"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}-file.pdf`;

  beforeEach(() => {
    storage = makeMockStorage({
      getObjectMetadata: vi.fn().mockResolvedValue({ sizeBytes: 2048, mimeType: "application/pdf" }),
    });
    client = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipts: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.receiptId, purchase_id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipt_attachments: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: "new-id", storage_path: storagePath }, error: null }),
      },
    });
  });

  it("inserts metadata and returns inserted row", async () => {
    const result = await confirmPurchaseReceiptAttachment(
      client,
      storage,
      {
        shopId: VALID_IDS.shopId,
        purchaseId: VALID_IDS.purchaseId,
        receiptId: VALID_IDS.receiptId,
        storagePath,
        fileName: "file.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
      },
      "actor-uid"
    );
    expect(result).toMatchObject({ storage_path: storagePath });
    expect(storage.getObjectMetadata).toHaveBeenCalledOnce();
  });

  it("returns existing attachment when already present", async () => {
    const existing = { id: "exists", storage_path: storagePath };
    const dupClient = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipts: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.receiptId, purchase_id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipt_attachments: {
        maybeSingle: vi.fn().mockResolvedValue({ data: existing, error: null }),
      },
    });
    const result = await confirmPurchaseReceiptAttachment(
      dupClient,
      storage,
      {
        shopId: VALID_IDS.shopId,
        purchaseId: VALID_IDS.purchaseId,
        receiptId: VALID_IDS.receiptId,
        storagePath,
        fileName: "file.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
      },
      "actor-uid"
    );
    expect(result).toBe(existing);
    expect(storage.getObjectMetadata).toHaveBeenCalledOnce();
  });

  it("rejects malformed storagePath segments", async () => {
    const badPath = "bad/segments/path.pdf";
    await expect(
      confirmPurchaseReceiptAttachment(
        client,
        storage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          storagePath: badPath,
          fileName: "file.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
        },
        "actor-uid"
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("rejects when storage object missing", async () => {
    const missingStorage = makeMockStorage({ getObjectMetadata: vi.fn().mockResolvedValue(null) });
    await expect(
      confirmPurchaseReceiptAttachment(
        client,
        missingStorage,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          storagePath,
          fileName: "file.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
        },
        "actor-uid"
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("rejects size or MIME mismatches", async () => {
    const mismatched = makeMockStorage({
      getObjectMetadata: vi.fn().mockResolvedValue({ sizeBytes: 1234, mimeType: "image/jpeg" }),
    });
    await expect(
      confirmPurchaseReceiptAttachment(
        client,
        mismatched,
        {
          shopId: VALID_IDS.shopId,
          purchaseId: VALID_IDS.purchaseId,
          receiptId: VALID_IDS.receiptId,
          storagePath,
          fileName: "file.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
        },
        "actor-uid"
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("handles unique‑constraint race and returns existing row", async () => {
    const existing = { id: "race-id", storage_path: storagePath };
    const raceClient = makeMockClient({
      purchases: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipts: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: VALID_IDS.receiptId, purchase_id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId }, error: null }),
      },
      purchase_receipt_attachments: {
        // First existence check returns null, second after duplicate returns existing
        maybeSingle: vi
          .fn()
          .mockResolvedValueOnce({ data: null, error: null })
          .mockResolvedValueOnce({ data: existing, error: null }),
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        // Simulate duplicate error on insert
        single: vi.fn().mockResolvedValue({ data: null, error: { message: "duplicate key" } }),
      },
    });

    const result = await confirmPurchaseReceiptAttachment(
      raceClient,
      storage,
      {
        shopId: VALID_IDS.shopId,
        purchaseId: VALID_IDS.purchaseId,
        receiptId: VALID_IDS.receiptId,
        storagePath,
        fileName: "file.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
      },
      "actor-uid"
    );
    expect(result).toBe(existing);
  });
});

describe("listPurchaseReceiptAttachments", () => {
  let client;
  const fakeRows = [
    { id: "1", shop_id: VALID_IDS.shopId, purchase_id: VALID_IDS.purchaseId, receipt_id: VALID_IDS.receiptId, file_name: "a.pdf", mime_type: "application/pdf", size_bytes: 100, uploaded_by: "u1", created_at: "now" },
  ];

  beforeEach(() => {
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      then: vi.fn((onFulfilled, onRejected) =>
        Promise.resolve({ data: fakeRows, error: null }).then(onFulfilled, onRejected)
      ),
    };

    client = {
      from: vi.fn((table) => {
        if (table === "purchases") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: VALID_IDS.purchaseId, shop_id: VALID_IDS.shopId },
              error: null,
            }),
          };
        }

        if (table === "purchase_receipts") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: VALID_IDS.receiptId,
                purchase_id: VALID_IDS.purchaseId,
                shop_id: VALID_IDS.shopId,
              },
              error: null,
            }),
          };
        }

        if (table === "purchase_receipt_attachments") {
          return chain;
        }

        return makeMockClient().from(table);
      }),
    };
  });

  it("returns rows without storage_path", async () => {
    const rows = await listPurchaseReceiptAttachments(client, VALID_IDS);
    expect(rows).toEqual(fakeRows);
    rows.forEach((r) => {
      expect(r).not.toHaveProperty("storage_path");
    });
  });
});

describe("createPurchaseReceiptAttachmentDownloadUrl", () => {
  let client;
  const attachment = { storage_path: "path/to/object" };
  beforeEach(() => {
    client = makeMockClient({
      purchase_receipt_attachments: {
        maybeSingle: vi.fn().mockResolvedValue({ data: attachment, error: null }),
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
      },
    });
  });

  it("returns signed download URL", async () => {
    const storage = makeMockStorage();
    const url = await createPurchaseReceiptAttachmentDownloadUrl(
      client,
      storage,
      { shopId: VALID_IDS.shopId, purchaseId: VALID_IDS.purchaseId, receiptId: VALID_IDS.receiptId, attachmentId: "att-id" }
    );
    expect(url).toBe("downloadUrl");
    expect(storage.generateDownloadUrl).toHaveBeenCalledOnce();
  });

  it("throws when attachment missing", async () => {
    const missingClient = makeMockClient({
      purchase_receipt_attachments: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
      },
    });
    const storage = makeMockStorage();
    await expect(
      createPurchaseReceiptAttachmentDownloadUrl(
        missingClient,
        storage,
        { shopId: VALID_IDS.shopId, purchaseId: VALID_IDS.purchaseId, receiptId: VALID_IDS.receiptId, attachmentId: "att-id" }
      )
    ).rejects.toBeInstanceOf(ApiError);
  });
});
