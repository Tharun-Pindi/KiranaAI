import { z } from 'zod';

// ---------------------------------------------------------------------------
// Purchase receipt attachment request validators
// ---------------------------------------------------------------------------
// These schemas validate the shape of JSON payloads sent to the backend for
// uploading and confirming receipt attachments. They **do not** constitute
// proof of authorization – the service must still verify the related purchase,
// receipt, and storage object independently.
// ---------------------------------------------------------------------------

// UUID validation for the shop identifier
const shopIdSchema = z.string().uuid({ message: 'shop_id must be a valid UUID' });

// Allowed MIME types for receipt documents
const mimeTypeSchema = z.enum([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

// Positive integer size limit (10 MiB)
const sizeBytesSchema = z
  .number({ invalid_type_error: 'size_bytes must be a number' })
  .int({ message: 'size_bytes must be an integer' })
  .positive({ message: 'size_bytes must be a positive integer' })
  .max(10_485_760, { message: 'size_bytes must not exceed 10,485,760 bytes' });

// Trimmed, non‑empty file name (max 255 characters)
const fileNameSchema = z
  .string({ required_error: 'file_name is required' })
  .trim()
  .min(1, { message: 'file_name must not be empty' })
  .max(255, { message: 'file_name cannot exceed 255 characters' });

// Trimmed, non‑empty storage path (max 500 characters) – only used on confirm
const storagePathSchema = z
  .string({ required_error: 'storage_path is required' })
  .trim()
  .min(1, { message: 'storage_path must not be empty' })
  .max(500, { message: 'storage_path cannot exceed 500 characters' });

/**
 * Schema for the initial upload request.
 * Fields:
 *   - shop_id: UUID of the shop performing the upload
 *   - file_name: original file name supplied by the client
 *   - mime_type: one of the allowed MIME types
 *   - size_bytes: file size in bytes (≤ 10 MiB)
 */
export const purchaseReceiptAttachmentUploadSchema = z
  .object({
    shop_id: shopIdSchema,
    file_name: fileNameSchema,
    mime_type: mimeTypeSchema,
    size_bytes: sizeBytesSchema,
  })
  .strict();

/**
 * Schema for confirming a completed upload.
 * Includes the storage_path returned by the upload service.
 */
export const purchaseReceiptAttachmentConfirmSchema = z
  .object({
    shop_id: shopIdSchema,
    storage_path: storagePathSchema,
    file_name: fileNameSchema,
    mime_type: mimeTypeSchema,
    size_bytes: sizeBytesSchema,
  })
  .strict();
