// Import randomUUID for UUID generation and path validation helpers
import { randomUUID } from "crypto";
import { ApiError } from "../errors/ApiError.js";

// Allowed MIME types and max size (consistent with validators)
const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_SIZE = 10_485_760; // 10 MiB

/** Helper to verify purchase and receipt belong to shop */
async function verifyPurchaseAndReceipt(client, shopId, purchaseId, receiptId) {
  // Verify purchase
  const { data: purchase, error: purchaseError } = await client
    .from("purchases")
    .select("id, shop_id")
    .eq("shop_id", shopId)
    .eq("id", purchaseId)
    .maybeSingle();

  if (purchaseError) {
    throw new ApiError(500, "database_error", "Failed to verify purchase");
  }
  if (!purchase) {
    throw new ApiError(404, "purchase_not_found", "Purchase not found");
  }

  // Verify receipt
  const { data: receipt, error: receiptError } = await client
    .from("purchase_receipts")
    .select("id, purchase_id, shop_id")
    .eq("shop_id", shopId)
    .eq("purchase_id", purchaseId)
    .eq("id", receiptId)
    .maybeSingle();

  if (receiptError) {
    throw new ApiError(500, "database_error", "Failed to verify receipt");
  }
  if (!receipt) {
    throw new ApiError(404, "receipt_not_found", "Purchase receipt not found");
  }

  // All good – return nothing
}

/**
 * Create a signed upload URL for a receipt attachment.
 */
export async function createPurchaseReceiptAttachmentUploadUrl(
  serviceClient,
  storage,
  { shopId, purchaseId, receiptId, fileName, mimeType, sizeBytes },
) {
  // Basic validation
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new ApiError(400, "invalid_mime_type", "Unsupported MIME type");
  }
  // Validate sizeBytes: must be integer, >0, <=MAX_SIZE
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_SIZE) {
    throw new ApiError(400, "invalid_size", "File size must be a positive integer ≤ 10 MiB");
  }
  // Validate fileName: non‑empty string, trimmed, max 255 chars
  if (typeof fileName !== "string" || fileName.trim() === "" || fileName.length > 255) {
    throw new ApiError(400, "invalid_file_name", "File name must be a non-empty string of at most 255 characters");
  }

  // Verify purchase/receipt relationship
  await verifyPurchaseAndReceipt(serviceClient, shopId, purchaseId, receiptId);

  // Generate a safe storage path – we keep the original fileName but replace
  // any path separators to avoid directory traversal.
  const safeFileName = fileName.replace(/[\\/]/g, "_");
  const path = `${shopId}/${purchaseId}/${receiptId}/${randomUUID()}-${safeFileName}`;

  // Generate signed upload URL via storage provider
  const { signedUrl, token } = await storage.generateUploadUrl(path);

  return { signedUrl, token, storagePath: path };
}

/**
 * Confirm an uploaded receipt attachment.
 */
export async function confirmPurchaseReceiptAttachment(
  serviceClient,
  storage,
  { shopId, purchaseId, receiptId, storagePath, fileName, mimeType, sizeBytes },
  actorUserId,
) {
    // Validate MIME type
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new ApiError(400, "invalid_mime_type", "Unsupported MIME type");
  }

  // Validate file size
  if (
    typeof sizeBytes !== "number" ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    sizeBytes > MAX_SIZE
  ) {
    throw new ApiError(400, "invalid_size", "File size must be a positive integer ≤ 10 MiB");
  }

  // Validate file name
  if (
    typeof fileName !== "string" ||
    fileName.trim() === "" ||
    fileName.length > 255
  ) {
    throw new ApiError(
      400,
      "invalid_file_name",
      "File name must be a non-empty string of at most 255 characters"
    );
  }



  // Verify purchase/receipt relationship again
  await verifyPurchaseAndReceipt(serviceClient, shopId, purchaseId, receiptId);

  // Strict storagePath validation
  if (typeof storagePath !== "string" || storagePath.trim() === "") {
    throw new ApiError(400, "invalid_storage_path", "storagePath must be a non‑empty string");
  }
  const segments = storagePath.split("/");
  if (segments.length !== 4) {
    throw new ApiError(400, "invalid_storage_path", "Storage path must have exactly four segments");
  }
  const [segShop, segPurchase, segReceipt, segFile] = segments;
  if (segShop !== shopId || segPurchase !== purchaseId || segReceipt !== receiptId) {
    throw new ApiError(400, "invalid_storage_path", "Storage path segments do not match supplied IDs");
  }
  // Verify the final segment contains a UUID followed by a hyphen and filename
  const uuidFileRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-.+$/i;
  if (!uuidFileRegex.test(segFile)) {
    throw new ApiError(400, "invalid_storage_path", "Final segment of storage path is malformed");
  }

  // Retrieve actual metadata from storage
  const meta = await storage.getObjectMetadata(storagePath);
  if (!meta) {
    throw new ApiError(404, "object_not_found", "Uploaded object not found in storage");
  }
  const { sizeBytes: actualSize, mimeType: actualMime } = meta;
  if (actualSize === null || actualMime === null) {
    throw new ApiError(500, "metadata_missing", "Storage object missing size or MIME metadata");
  }
  if (actualSize !== sizeBytes) {
    throw new ApiError(400, "size_mismatch", "Provided size does not match stored object size");
  }
  if (actualMime !== mimeType) {
    throw new ApiError(400, "mime_mismatch", "Provided MIME type does not match stored object MIME type");
  }

  // Idempotent check – see if a matching attachment already exists
  const { data: existing, error: existingError } = await serviceClient
    .from("purchase_receipt_attachments")
    .select("*")
    .eq("shop_id", shopId)
    .eq("purchase_id", purchaseId)
    .eq("receipt_id", receiptId)
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (existingError) {
    throw new ApiError(500, "database_error", "Failed to query existing attachment");
  }
  if (existing) {
    return existing;
  }

  // Insert attachment metadata – generate a UUID for the row
  const attachmentId = randomUUID();
  const { data, error } = await serviceClient
    .from("purchase_receipt_attachments")
    .insert({
      id: attachmentId,
      shop_id: shopId,
      purchase_id: purchaseId,
      receipt_id: receiptId,
      storage_path: storagePath,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      uploaded_by: actorUserId,
    })
    .select("*")
    .single();

  if (error) {
    // If the error is a unique‑constraint violation, attempt to fetch the existing row.
    const msg = (error.message || "").toLowerCase();
    if (msg.includes("unique constraint") || msg.includes("duplicate")) {
      const { data: raceExisting } = await serviceClient
        .from("purchase_receipt_attachments")
        .select("*")
        .eq("shop_id", shopId)
        .eq("purchase_id", purchaseId)
        .eq("receipt_id", receiptId)
        .eq("storage_path", storagePath)
        .maybeSingle();
      if (raceExisting) {
        return raceExisting;
      }
    }
    throw new ApiError(500, "database_error", "Failed to insert receipt attachment");
  }

  return data;
}

/**
 * List attachments for a given receipt.
 */
export async function listPurchaseReceiptAttachments(serviceClient, { shopId, purchaseId, receiptId }) {
  // Verify relationship first
  await verifyPurchaseAndReceipt(serviceClient, shopId, purchaseId, receiptId);

  const { data, error } = await serviceClient
    .from("purchase_receipt_attachments")
    .select("id, shop_id, purchase_id, receipt_id, file_name, mime_type, size_bytes, uploaded_by, created_at")
    .eq("shop_id", shopId)
    .eq("purchase_id", purchaseId)
    .eq("receipt_id", receiptId);

  if (error) {
    throw new ApiError(500, "database_error", "Failed to list receipt attachments");
  }
  return data || [];
}

/**
 * Create a signed download URL for an attachment.
 */
export async function createPurchaseReceiptAttachmentDownloadUrl(
  serviceClient,
  storage,
  { shopId, purchaseId, receiptId, attachmentId },
) {
  // Find the attachment and verify it belongs to the supplied IDs
  const { data: attachment, error } = await serviceClient
    .from("purchase_receipt_attachments")
    .select("storage_path")
    .eq("shop_id", shopId)
    .eq("purchase_id", purchaseId)
    .eq("receipt_id", receiptId)
    .eq("id", attachmentId)
    .maybeSingle();

  if (error) {
    throw new ApiError(500, "database_error", "Failed to retrieve attachment");
  }
  if (!attachment) {
    throw new ApiError(404, "attachment_not_found", "Attachment not found");
  }

  const signedUrl = await storage.generateDownloadUrl(attachment.storage_path);
  return signedUrl;
}
