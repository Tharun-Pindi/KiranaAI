import { describe, it, expect, vi } from "vitest";
import { ApiError } from "../../errors/ApiError.js";
import { createSupabaseStorage } from "./supabaseStorage.js";

// Helper to build a mock Supabase client with configurable method behaviours
function mockSupabase({
  uploadResult = { data: { signedUrl: "https://example.com/upload", token: "abc123" }, error: null },
  listResult = { data: [], error: null },
  signedUrlResult = { data: { signedUrl: "https://example.com/download" }, error: null },
} = {}) {
  const createSignedUploadUrl = vi.fn().mockResolvedValue(uploadResult);
  const list = vi.fn().mockResolvedValue(listResult);
  const createSignedUrl = vi.fn().mockResolvedValue(signedUrlResult);
  const from = vi.fn().mockReturnValue({
    createSignedUploadUrl,
    list,
    createSignedUrl,
  });
  const storage = { from };
  return { storage, createSignedUploadUrl, list, createSignedUrl };
}

describe("supabaseStorage service", () => {
  it("throws ApiError when serviceClient is missing", () => {
    expect(() => createSupabaseStorage(undefined)).toThrowError(ApiError);
    try {
      createSupabaseStorage(undefined);
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect(e.status).toBe(500);
      expect(e.code).toBe("SUPABASE_CLIENT_MISSING");
    }
  });

  it("generateUploadUrl calls createSignedUploadUrl with exact path and returns signedUrl and token", async () => {
    const mock = mockSupabase();
    const storage = createSupabaseStorage({ storage: mock.storage });
    const result = await storage.generateUploadUrl("my/folder/file.png");
    expect(mock.createSignedUploadUrl).toHaveBeenCalledOnce();
    expect(mock.createSignedUploadUrl).toHaveBeenCalledWith("my/folder/file.png");
    expect(result).toEqual({ signedUrl: "https://example.com/upload", token: "abc123" });
  });

  it("generateUploadUrl converts Supabase errors into ApiError", async () => {
    const mock = mockSupabase({ uploadResult: { data: null, error: new Error("boom") } });
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.generateUploadUrl("path"))
      .rejects.toMatchObject({ status: 500, code: "SUPABASE_UPLOAD_URL_ERROR" });
  });

  it("verifyObjectExists returns true when list contains the exact filename", async () => {
    const mock = mockSupabase({
      listResult: { data: [{ name: "file.txt" }, { name: "other.jpg" }], error: null },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const exists = await storage.verifyObjectExists("dir/file.txt");
    expect(mock.list).toHaveBeenCalledWith("dir");
    expect(exists).toBe(true);
  });

  it("verifyObjectExists returns false when the exact filename is absent", async () => {
    const mock = mockSupabase({
      listResult: { data: [{ name: "other.txt" }], error: null },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const exists = await storage.verifyObjectExists("dir/missing.png");
    expect(exists).toBe(false);
  });

  it("verifyObjectExists throws ApiError on storage errors", async () => {
    const mock = mockSupabase({ listResult: { data: null, error: new Error("storage fail") } });
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.verifyObjectExists("any/path"))
      .rejects.toMatchObject({ status: 500, code: "SUPABASE_VERIFY_ERROR" });
  });

  it("verifyObjectExists compares exact filenames, not partial matches", async () => {
    const mock = mockSupabase({
      listResult: { data: [{ name: "file.txt.bak" }], error: null },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const exists = await storage.verifyObjectExists("file.txt");
    expect(exists).toBe(false);
  });

  it("generateDownloadUrl calls createSignedUrl with exact path and expiry and returns signedUrl", async () => {
    const mock = mockSupabase({ signedUrlResult: { data: { signedUrl: "dl-url" }, error: null } });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const url = await storage.generateDownloadUrl("some/path.pdf", 600);
    expect(mock.createSignedUrl).toHaveBeenCalledOnce();
    expect(mock.createSignedUrl).toHaveBeenCalledWith("some/path.pdf", 600);
    expect(url).toBe("dl-url");
  });

  it("generateDownloadUrl uses default expiry of 300 seconds when omitted", async () => {
    const mock = mockSupabase({ signedUrlResult: { data: { signedUrl: "default-url" }, error: null } });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const url = await storage.generateDownloadUrl("default/exp.docx");
    expect(mock.createSignedUrl).toHaveBeenCalledWith("default/exp.docx", 300);
    expect(url).toBe("default-url");
  });

  it("throws ApiError for invalid storage paths", async () => {
    const mock = mockSupabase();
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.generateUploadUrl("   ")).rejects.toMatchObject({ status: 400 });
    await expect(storage.verifyObjectExists(""))
      .rejects.toMatchObject({ status: 400 });
    await expect(storage.generateDownloadUrl(""))
      .rejects.toMatchObject({ status: 400 });
  });

  it("throws ApiError for invalid expiry values in generateDownloadUrl", async () => {
    const mock = mockSupabase();
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.generateDownloadUrl("path/file", -10))
      .rejects.toMatchObject({ status: 400, code: "INVALID_EXPIRES" });
    await expect(storage.generateDownloadUrl("path/file", 0))
      .rejects.toMatchObject({ status: 400, code: "INVALID_EXPIRES" });
    await expect(storage.generateDownloadUrl("path/file", 2.5))
      .rejects.toMatchObject({ status: 400, code: "INVALID_EXPIRES" });
  });

  // ---- New getObjectMetadata tests ----
  it("getObjectMetadata returns sizeBytes and mimeType from metadata", async () => {
    const mock = mockSupabase({
      listResult: {
        data: [{
          name: "file.txt",
          metadata: { size: 1234, mimetype: "text/plain" },
        }],
        error: null,
      },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("dir/file.txt");
    expect(mock.list).toHaveBeenCalledWith("dir", { search: "file.txt", limit: 100 });
    expect(meta).toEqual({ sizeBytes: 1234, mimeType: "text/plain" });
  });

  it("matches exact filename, not partial", async () => {
    const mock = mockSupabase({
      listResult: {
        data: [{ name: "file.txt.bak", metadata: { size: 10, mimetype: "text/plain" } }],
        error: null,
      },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("file.txt");
    expect(meta).toBeNull();
  });

  it("returns null when object does not exist", async () => {
    const mock = mockSupabase({
      listResult: { data: [], error: null },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("missing.pdf");
    expect(meta).toBeNull();
  });

  it("returns null for missing size metadata", async () => {
    const mock = mockSupabase({
      listResult: {
        data: [{ name: "file.txt", metadata: { mimetype: "text/plain" } }],
        error: null,
      },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("file.txt");
    expect(meta).toEqual({ sizeBytes: null, mimeType: "text/plain" });
  });

  it("returns null for missing MIME metadata", async () => {
    const mock = mockSupabase({
      listResult: {
        data: [{ name: "file.txt", metadata: { size: 123 } }],
        error: null,
      },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("file.txt");
    expect(meta).toEqual({ sizeBytes: 123, mimeType: null });
  });

  it("returns null for invalid metadata values", async () => {
    const mock = mockSupabase({
      listResult: {
        data: [{ name: "file.txt", metadata: { size: "big", mimetype: 123 } }],
        error: null,
      },
    });
    const storage = createSupabaseStorage({ storage: mock.storage });
    const meta = await storage.getObjectMetadata("file.txt");
    expect(meta).toEqual({ sizeBytes: null, mimeType: null });
  });

  it("converts storage errors into ApiError", async () => {
    const mock = mockSupabase({ listResult: { data: null, error: new Error("list fail") } });
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.getObjectMetadata("any/path"))
      .rejects.toMatchObject({ status: 500, code: "SUPABASE_METADATA_ERROR" });
  });

  it("rejects invalid storage paths for getObjectMetadata", async () => {
    const mock = mockSupabase();
    const storage = createSupabaseStorage({ storage: mock.storage });
    await expect(storage.getObjectMetadata("   "))
      .rejects.toMatchObject({ status: 400 });
  });
});
