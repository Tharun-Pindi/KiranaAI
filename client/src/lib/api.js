import axios from 'axios';
import { supabase } from './supabase.js';
import { sanitizeRedirectUrl } from './navigation.js';

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  async (config) => {
    try {
      if (supabase?.auth?.getSession) {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (token) {
          config.headers = config.headers || {};
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    } catch {
      // Proceed without token if session retrieval fails
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response && error.response.status === 401) {
      if (typeof window !== 'undefined' && window.location) {
        const currentPath = window.location.pathname;
        const isAuthPage =
          currentPath === '/login' ||
          currentPath === '/register' ||
          currentPath === '/accept-invitation' ||
          currentPath === '/reset-password';

        if (!isAuthPage) {
          try {
            if (supabase?.auth?.signOut) {
              await supabase.auth.signOut();
            }
          } catch {
            // Ignore sign-out error on cleanup
          }

          const searchParams =
            typeof window.URLSearchParams !== 'undefined'
              ? new window.URLSearchParams(window.location.search)
              : null;
          if (searchParams && !searchParams.has('redirect')) {
            const rawTarget = currentPath + (window.location.search || '');
            const safeTarget = sanitizeRedirectUrl(rawTarget, null);
            if (safeTarget && safeTarget !== '/') {
              const redirectUrl = `/login?redirect=${encodeURIComponent(safeTarget)}`;
              window.location.href = redirectUrl;
            } else {
              window.location.href = '/login';
            }
          } else {
            window.location.href = '/login';
          }
        }
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;

// -----------------------------------------------------------------------------
// Purchase Receipt Attachment API Functions (Phase 7A.3)
// -----------------------------------------------------------------------------

/**
 * 1. Request a signed upload URL from backend for a receipt attachment.
 * @param {object} params
 * @param {string} params.shopId
 * @param {string} params.purchaseId
 * @param {string} params.receiptId
 * @param {string} params.fileName
 * @param {string} params.mimeType
 * @param {number} params.sizeBytes
 * @returns {Promise<{ signedUrl: string, token: string, storagePath: string }>}
 */
export async function getPurchaseReceiptAttachmentUploadUrl({
  shopId,
  purchaseId,
  receiptId,
  fileName,
  mimeType,
  sizeBytes,
}) {
  const response = await apiClient.post(
    `/purchases/${purchaseId}/receipts/${receiptId}/attachments/upload-url`,
    {
      shop_id: shopId,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
    }
  );
  return response.data?.data;
}

/**
 * 2. Upload file directly to Supabase Storage using signed URL and token.
 * Uses supabase.storage.from('purchase-receipts').uploadToSignedUrl or PUT with token.
 * @param {object} params
 * @param {string} params.storagePath
 * @param {string} params.token
 * @param {Blob|File} params.file
 * @param {string} params.signedUrl
 * @param {function} [params.onProgress]
 * @returns {Promise<void>}
 */
export async function uploadAttachmentToStorage({
  storagePath,
  token,
  file,
  signedUrl,
  onProgress,
}) {
  // If supabase client is available with storage.from('purchase-receipts').uploadToSignedUrl:
  if (supabase?.storage?.from) {
    const { error } = await supabase.storage
      .from('purchase-receipts')
      .uploadToSignedUrl(storagePath, token, file, {
        contentType: file.type,
        upsert: true,
      });

    if (error) {
      throw new Error(error.message || 'Storage upload failed');
    }
    return;
  }

  // Fallback direct HTTP PUT using the signedUrl if supabase client isn't configured with storage
  const uploadUrl = signedUrl.includes('token=')
    ? signedUrl
    : `${signedUrl}${signedUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;

  await axios.put(uploadUrl, file, {
    headers: {
      'Content-Type': file.type,
      'x-upsert': 'true',
    },
    onUploadProgress: (progressEvent) => {
      if (onProgress && progressEvent.total) {
        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onProgress(percent);
      }
    },
  });
}

/**
 * 3. Confirm uploaded attachment metadata with backend to persist database record.
 * @param {object} params
 * @param {string} params.shopId
 * @param {string} params.purchaseId
 * @param {string} params.receiptId
 * @param {string} params.storagePath
 * @param {string} params.fileName
 * @param {string} params.mimeType
 * @param {number} params.sizeBytes
 * @returns {Promise<object>}
 */
export async function confirmPurchaseReceiptAttachment({
  shopId,
  purchaseId,
  receiptId,
  storagePath,
  fileName,
  mimeType,
  sizeBytes,
}) {
  const response = await apiClient.post(
    `/purchases/${purchaseId}/receipts/${receiptId}/attachments/confirm`,
    {
      shop_id: shopId,
      storage_path: storagePath,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
    }
  );
  return response.data?.data;
}

/**
 * 4. List attachments for a purchase receipt.
 * @param {object} params
 * @param {string} params.shopId
 * @param {string} params.purchaseId
 * @param {string} params.receiptId
 * @returns {Promise<Array<object>>}
 */
export async function listPurchaseReceiptAttachments({
  shopId,
  purchaseId,
  receiptId,
}) {
  const response = await apiClient.get(
    `/purchases/${purchaseId}/receipts/${receiptId}/attachments?shop_id=${shopId}`
  );
  return response.data?.data || [];
}

/**
 * 5. Request a signed download URL for an attachment.
 * @param {object} params
 * @param {string} params.shopId
 * @param {string} params.purchaseId
 * @param {string} params.receiptId
 * @param {string} params.attachmentId
 * @returns {Promise<string>}
 */
export async function getPurchaseReceiptAttachmentDownloadUrl({
  shopId,
  purchaseId,
  receiptId,
  attachmentId,
}) {
  const response = await apiClient.post(
    `/purchases/${purchaseId}/receipts/${receiptId}/attachments/${attachmentId}/download-url?shop_id=${shopId}`
  );
  return response.data?.data?.download_url;
}

