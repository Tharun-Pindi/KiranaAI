import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  FileText,
  Image as ImageIcon,
  CheckCircle,
  AlertCircle,
  RotateCw,
  X,
  Download,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  validateAttachmentFile,
  optimizeAttachmentImage,
} from '../../lib/attachmentOptimizer.js';
import {
  getPurchaseReceiptAttachmentUploadUrl,
  uploadAttachmentToStorage,
  confirmPurchaseReceiptAttachment,
  listPurchaseReceiptAttachments,
  getPurchaseReceiptAttachmentDownloadUrl,
} from '../../lib/api.js';

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export default function ReceiptAttachmentsSection({
  shopId,
  purchaseId,
  receiptId,
  canUpload = true,
  canView = true,
}) {
  const [existingAttachments, setExistingAttachments] = useState([]);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [existingError, setExistingError] = useState(null);

  // File queue: array of { id, file, name, size, mimeType, status, progress, error, retrying }
  // status: 'pending' | 'optimizing' | 'uploading' | 'confirming' | 'success' | 'error'
  const [queue, setQueue] = useState([]);
  const fileInputRef = useRef(null);

  // Load existing attachments on mount / when receiptId changes
  useEffect(() => {
    if (!shopId || !purchaseId || !receiptId || !canView) return;

    let isMounted = true;
    setLoadingExisting(true);
    setExistingError(null);

    listPurchaseReceiptAttachments({ shopId, purchaseId, receiptId })
      .then((data) => {
        if (isMounted) setExistingAttachments(data || []);
      })
      .catch((err) => {
        if (isMounted) {
          setExistingError(
            err?.response?.data?.error?.message ||
              err?.message ||
              'Failed to load documents'
          );
        }
      })
      .finally(() => {
        if (isMounted) setLoadingExisting(false);
      });

    return () => {
      isMounted = false;
    };
  }, [shopId, purchaseId, receiptId, canView]);

  // Handle file selection
  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const newItems = files.map((file) => {
      const validation = validateAttachmentFile(file);
      return {
        id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        file,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        status: validation.valid ? 'pending' : 'error',
        progress: 0,
        error: validation.error || null,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);
    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Perform upload for a single item
  const uploadItem = async (item) => {
    setQueue((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? { ...it, status: 'optimizing', progress: 10, error: null }
          : it
      )
    );

    try {
      // 1. Image optimization (or pass-through for PDF)
      const optimizedFile = await optimizeAttachmentImage(item.file);
      const mimeType = optimizedFile.type || item.mimeType;
      const sizeBytes = optimizedFile.size;

      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'uploading', progress: 30 } : it
        )
      );

      // 2. Request signed upload URL from backend
      const uploadDetails = await getPurchaseReceiptAttachmentUploadUrl({
        shopId,
        purchaseId,
        receiptId,
        fileName: item.name,
        mimeType,
        sizeBytes,
      });

      const { signedUrl, token, storagePath } = uploadDetails;

      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'uploading', progress: 50 } : it
        )
      );

      // 3. Upload file directly to Supabase storage
      await uploadAttachmentToStorage({
        storagePath,
        token,
        file: optimizedFile,
        signedUrl,
        onProgress: (percent) => {
          setQueue((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? { ...it, progress: Math.min(85, 50 + Math.round(percent * 0.35)) }
                : it
            )
          );
        },
      });

      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'confirming', progress: 90 } : it
        )
      );

      // 4. Confirm attachment metadata with backend
      const confirmedRow = await confirmPurchaseReceiptAttachment({
        shopId,
        purchaseId,
        receiptId,
        storagePath,
        fileName: item.name,
        mimeType,
        sizeBytes,
      });

      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, status: 'success', progress: 100, error: null }
            : it
        )
      );

      // Add to existing attachments list
      if (confirmedRow) {
        setExistingAttachments((prev) => {
          if (prev.some((a) => a.id === confirmedRow.id)) return prev;
          return [confirmedRow, ...prev];
        });
      }
    } catch (err) {
      const errMsg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to upload document';
      setQueue((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'error', error: errMsg } : it
        )
      );
    }
  };

  // Upload all pending items
  const handleUploadAll = async () => {
    const pendingItems = queue.filter(
      (it) => it.status === 'pending' || it.status === 'error'
    );
    for (const item of pendingItems) {
      await uploadItem(item);
    }
  };

  // Remove an item from the queue
  const handleRemoveQueueItem = (id) => {
    setQueue((prev) => prev.filter((it) => it.id !== id));
  };

  // Handle download of an existing attachment
  const handleDownload = async (attachment) => {
  try {
    const downloadUrl = await getPurchaseReceiptAttachmentDownloadUrl({
      shopId,
      purchaseId,
      receiptId,
      attachmentId: attachment.id,
    });
    if (!downloadUrl) {
      throw new Error('No download URL returned');
    }
    // Fetch the signed URL
    const response = await fetch(downloadUrl);
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `Failed to download document: ${response.status} ${response.statusText}` +
          (errText ? ` - ${errText}` : '')
      );
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = attachment.file_name || 'download';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Revoke after a short delay to let the download start
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch (err) {
    alert(
      err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to retrieve document download link'
    );
  }
};

  const pendingCount = queue.filter(
    (it) => it.status === 'pending' || it.status === 'error'
  ).length;

  return (
    <div className="space-y-4 pt-4 border-t border-border">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-semibold text-primary uppercase tracking-wider">
            Receipt Documents & Invoices
          </h4>
          <p className="text-[11px] text-secondary">
            Attach vendor invoices, delivery notes, or signed bills (PDF, JPG, PNG up to 10 MB).
          </p>
        </div>

        {canUpload && (
          <div>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              multiple
              accept="application/pdf,image/jpeg,image/png"
              className="hidden"
              data-testid="receipt-attachment-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-background border border-border rounded-xl text-xs font-medium text-primary hover:bg-surface transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-accent" />
              <span>Select Files</span>
            </button>
          </div>
        )}
      </div>

      {/* Selected file queue */}
      {queue.length > 0 && (
        <div className="space-y-2 rounded-xl bg-background border border-border p-3">
          <div className="flex items-center justify-between text-xs font-medium text-primary pb-1 border-b border-border">
            <span>Selected Files ({queue.length})</span>
            {pendingCount > 0 && canUpload && (
              <button
                type="button"
                onClick={handleUploadAll}
                className="px-2.5 py-1 bg-accent text-white rounded-lg text-xs font-medium hover:bg-emerald-700 transition-colors"
              >
                Upload Selected ({pendingCount})
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {queue.map((item) => {
              const isPdf = item.mimeType === 'application/pdf';
              return (
                <div
                  key={item.id}
                  className="p-2 rounded-lg bg-surface border border-border flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isPdf ? (
                      <FileText className="w-4 h-4 text-red-500 shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-blue-500 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-primary truncate" title={item.name}>
                        {item.name}
                      </div>
                      <div className="text-[10px] text-secondary">
                        {formatBytes(item.size)} •{' '}
                        {item.status === 'pending' && 'Ready to upload'}
                        {item.status === 'optimizing' && 'Optimizing image...'}
                        {item.status === 'uploading' && `Uploading... ${item.progress}%`}
                        {item.status === 'confirming' && 'Confirming metadata...'}
                        {item.status === 'success' && 'Uploaded successfully'}
                        {item.status === 'error' && (
                          <span className="text-red-600 font-medium">{item.error}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'uploading' ||
                    item.status === 'optimizing' ||
                    item.status === 'confirming' ? (
                      <Loader2 className="w-4 h-4 text-accent animate-spin" />
                    ) : item.status === 'success' ? (
                      <CheckCircle className="w-4 h-4 text-emerald-600" />
                    ) : item.status === 'error' ? (
                      <button
                        type="button"
                        onClick={() => uploadItem(item)}
                        className="p-1 text-accent hover:text-emerald-700"
                        title="Retry upload"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => uploadItem(item)}
                        className="px-2 py-0.5 bg-accent text-white rounded text-[11px] font-medium"
                      >
                        Upload
                      </button>
                    )}

                    {item.status !== 'uploading' &&
                      item.status !== 'optimizing' &&
                      item.status !== 'confirming' && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQueueItem(item.id)}
                          className="p-1 text-secondary hover:text-red-600"
                          title="Remove file"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Existing uploaded attachments */}
      <div className="space-y-2">
        <span className="text-xs font-medium text-primary block">
          Attached Documents ({existingAttachments.length})
        </span>

        {loadingExisting ? (
          <div className="flex items-center gap-2 text-xs text-secondary py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Loading documents...</span>
          </div>
        ) : existingError ? (
          <div className="text-xs text-red-600 flex items-center gap-1.5 py-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{existingError}</span>
          </div>
        ) : existingAttachments.length === 0 ? (
          <p className="text-xs text-secondary italic">No documents attached yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {existingAttachments.map((att) => {
              const isPdf = att.mime_type === 'application/pdf';
              return (
                <div
                  key={att.id}
                  className="p-2.5 rounded-xl border border-border bg-surface flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isPdf ? (
                      <FileText className="w-4 h-4 text-red-500 shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-blue-500 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-primary truncate" title={att.file_name}>
                        {att.file_name}
                      </div>
                      <div className="text-[10px] text-secondary">
                        {formatBytes(att.size_bytes)}
                      </div>
                    </div>
                  </div>

                  {canView && (
                    <button
                      type="button"
                      onClick={() => handleDownload(att)}
                      className="p-1.5 rounded-lg border border-border text-secondary hover:text-primary hover:bg-background transition-colors shrink-0"
                      title="Download document"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
