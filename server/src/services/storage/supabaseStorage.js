// supabaseStorage.js – Supabase Storage provider for purchase receipt attachments
// ---------------------------------------------------------------
// This module exports a factory function that receives an already
// configured Supabase service‑role client (`serviceClient`). It returns
// three async helpers used by the purchase receipt workflow.
// • generateUploadUrl(storagePath)
//   Returns an object `{ signedUrl, token }` for a client‑side upload.
// • verifyObjectExists(storagePath)
//   Checks that the object exists in the private bucket using a directory
//   listing (avoids downloading the whole file). Returns true/false.
// • generateDownloadUrl(storagePath, expiresInSec = 300)
//   Returns a signed URL that can be used to download the object.
// • getObjectMetadata(storagePath)
//   Returns metadata (sizeBytes, mimeType) for an existing object or null.
//
// All helpers operate on the private bucket `purchase-receipts` and wrap
// any Supabase errors in the project's `ApiError` class for consistent
// error handling.
// ---------------------------------------------------------------

import { ApiError } from "../../errors/ApiError.js";

/**
 * Factory for a Supabase Storage helper.
 * @param {import("@supabase/supabase-js").SupabaseClient} serviceClient – Supabase service‑role client.
 * @returns {{
 *   generateUploadUrl: (path: string) => Promise<{signedUrl:string, token:string}>,
 *   verifyObjectExists: (path: string) => Promise<boolean>,
 *   generateDownloadUrl: (path: string, expiresInSec?: number) => Promise<string>,
 *   getObjectMetadata: (path: string) => Promise<{sizeBytes:number|null,mimeType:string|null}|null>
 * }}
 */
export function createSupabaseStorage(serviceClient) {
  if (!serviceClient) {
    throw new ApiError(500, "SUPABASE_CLIENT_MISSING", "Supabase service client is required");
  }

  const BUCKET = "purchase-receipts";

  // Simple validation helper
  const assertPath = (storagePath) => {
    if (typeof storagePath !== "string" || storagePath.trim() === "") {
      throw new ApiError(400, "INVALID_STORAGE_PATH", "storagePath must be a non‑empty string");
    }
    return storagePath.trim();
  };

  /** Generate a signed upload URL for a given object path */
  async function generateUploadUrl(storagePath) {
    const path = assertPath(storagePath);
    try {
      const { data, error } = await serviceClient
        .storage
        .from(BUCKET)
        .createSignedUploadUrl(path);
      if (error) {
        throw error;
      }
      // data = { signedUrl, token }
      const { signedUrl, token } = data;
      if (!signedUrl || !token) {
        throw new Error("Unexpected response shape from Supabase upload URL");
      }
      return { signedUrl, token };
    } catch (err) {
      const message = err.message || "Failed to generate upload URL";
      throw new ApiError(500, "SUPABASE_UPLOAD_URL_ERROR", message);
    }
  }

  /** Verify that an object exists in storage without downloading it */
  async function verifyObjectExists(storagePath) {
    const path = assertPath(storagePath);
    // Split path into directory and filename
    const lastSlash = path.lastIndexOf("/");
    const directory = lastSlash === -1 ? "" : path.substring(0, lastSlash);
    const filename = lastSlash === -1 ? path : path.substring(lastSlash + 1);
    try {
      const { data, error } = await serviceClient
        .storage
        .from(BUCKET)
        .list(directory);
      if (error) {
        // Translate any storage error to ApiError – do not treat as missing file
        throw error;
      }
      // `data` is an array of file objects with a `name` property
      const exists = data.some((item) => item.name === filename);
      return exists;
    } catch (err) {
      const message = err.message || "Failed to verify object existence";
      throw new ApiError(500, "SUPABASE_VERIFY_ERROR", message);
    }
  }

  /** Generate a signed download URL for a given object path */
  async function generateDownloadUrl(storagePath, expiresInSec = 300) {
    const path = assertPath(storagePath);
    const expires = Number(expiresInSec);
    if (!Number.isInteger(expires) || expires <= 0) {
      throw new ApiError(400, "INVALID_EXPIRES", "expiresInSec must be a positive integer");
    }
    try {
      const { data, error } = await serviceClient
        .storage
        .from(BUCKET)
        .createSignedUrl(path, expires);
      if (error) {
        throw error;
      }
      const { signedUrl } = data;
      if (!signedUrl) {
        throw new Error("Unexpected response shape from Supabase download URL");
      }
      return signedUrl;
    } catch (err) {
      const message = err.message || "Failed to generate download URL";
      throw new ApiError(500, "SUPABASE_DOWNLOAD_URL_ERROR", message);
    }
  }

  /** Retrieve metadata for an object without downloading it.
   * Returns { sizeBytes, mimeType } (both may be null) or null if object missing.
   */
  async function getObjectMetadata(storagePath) {
    const path = assertPath(storagePath);
    const lastSlash = path.lastIndexOf("/");
    const directory = lastSlash === -1 ? "" : path.substring(0, lastSlash);
    const filename = lastSlash === -1 ? path : path.substring(lastSlash + 1);
    try {
      const { data, error } = await serviceClient
        .storage
        .from(BUCKET)
        .list(directory, { search: filename, limit: 100 });
      if (error) {
        throw error;
      }
      // Find exact match
      const obj = data.find((item) => item.name === filename);
      if (!obj) {
        return null;
      }
      // Extract size and mime from metadata fields
      const sizeBytes = obj.metadata && typeof obj.metadata.size === "number" ? obj.metadata.size : null;
      const mimeType = obj.metadata && typeof obj.metadata.mimetype === "string" ? obj.metadata.mimetype : null;
      return { sizeBytes, mimeType };
    } catch (err) {
      const message = err.message || "Failed to get object metadata";
      throw new ApiError(500, "SUPABASE_METADATA_ERROR", message);
    }
  }

  return {
    generateUploadUrl,
    verifyObjectExists,
    generateDownloadUrl,
    getObjectMetadata,
  };
}
