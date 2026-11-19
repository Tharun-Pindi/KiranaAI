/**
 * Image and File validation & optimization utilities for KiranaAI purchase receipt attachments.
 */

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB (10,485,760 bytes)
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_IMAGE_DIMENSION = 2000; // pixels

/**
 * Validates file type and initial size.
 * @param {File} file
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateAttachmentFile(file) {
  if (!file) {
    return { valid: false, error: 'No file provided' };
  }

  const mimeType = file.type?.toLowerCase();
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    return {
      valid: false,
      error: `Unsupported format: "${file.name}". Only PDF, JPG, and PNG files are allowed.`,
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: `File "${file.name}" is empty.`,
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File "${file.name}" exceeds the maximum 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }

  return { valid: true };
}

/**
 * Optimizes an image (JPEG or PNG) by proportionally scaling down to max dimension 2000px
 * and compressing. Preserves PNG transparency.
 * If compression fails or is not supported (e.g. non-browser environment), falls back
 * safely to the original file if it is within 10 MB limit.
 *
 * @param {File} file
 * @returns {Promise<File>}
 */
export async function optimizeAttachmentImage(file) {
  const mimeType = file.type?.toLowerCase();

  // PDFs are preserved as-is without modification
  if (mimeType === 'application/pdf') {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`PDF file "${file.name}" exceeds 10 MB.`);
    }
    return file;
  }

  // If not a JPEG or PNG, return file as-is
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') {
    return file;
  }

  // Guard for environments without full DOM/Canvas/Image decoding support (e.g., node / jsdom)
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    if (file.size <= MAX_FILE_SIZE_BYTES) {
      return file;
    }
    throw new Error(
      `File "${file.name}" exceeds 10 MB limit and cannot be optimized in this environment.`
    );
  }

  // In jsdom or headless testing environments, HTMLImageElement does not load blob URLs
  // Check if Image constructor is native and canvas has 2d context
  const testCanvas = document.createElement('canvas');
  if (typeof testCanvas.getContext !== 'function') {
    if (file.size <= MAX_FILE_SIZE_BYTES) {
      return file;
    }
    throw new Error(
      `File "${file.name}" exceeds 10 MB limit and cannot be optimized in this environment.`
    );
  }

  try {
    const optimizedBlob = await new Promise((resolve, reject) => {
      const img = new Image();
      let objectUrl;
      try {
        objectUrl = URL.createObjectURL(file);
      } catch (e) {
        return reject(e);
      }

      const timer = setTimeout(() => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        reject(new Error('Image decoding timed out'));
      }, 3000);

      img.onload = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(objectUrl);
        try {
          let { width, height } = img;
          const maxDim = MAX_IMAGE_DIMENSION;

          // Proportionally scale if exceeding max dimension
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            return reject(new Error('Canvas 2D context unavailable'));
          }

          // If JPEG, fill white background to avoid transparent black artifacts
          if (mimeType === 'image/jpeg') {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
          }

          ctx.drawImage(img, 0, 0, width, height);

          // For PNG: preserve transparency, toBlob without quality parameter
          // For JPEG: target good readability (0.82 quality)
          const outputQuality = mimeType === 'image/jpeg' ? 0.82 : undefined;

          canvas.toBlob(
            (blob) => {
              if (blob) {
                resolve(blob);
              } else {
                reject(new Error('Canvas toBlob conversion failed'));
              }
            },
            mimeType,
            outputQuality
          );
        } catch (canvasErr) {
          reject(canvasErr);
        }
      };

      img.onerror = (err) => {
        clearTimeout(timer);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        reject(err || new Error('Image loading failed'));
      };

      img.src = objectUrl;
    });

    // If the compressed image is actually larger than original, keep original
    if (optimizedBlob.size < file.size) {
      return new File([optimizedBlob], file.name, {
        type: mimeType,
        lastModified: Date.now(),
      });
    }

    // Original was smaller; keep original if within 10 MB
    if (file.size <= MAX_FILE_SIZE_BYTES) {
      return file;
    }

    return new File([optimizedBlob], file.name, {
      type: mimeType,
      lastModified: Date.now(),
    });
  } catch (err) {
    // Never silently discard the original if compression fails:
    // If the original file is within 10MB, return it safely.
    if (file.size <= MAX_FILE_SIZE_BYTES) {
      console.warn('Image optimization skipped, using original file:', err);
      return file;
    }
    throw new Error(
      `Image optimization failed for "${file.name}" and original exceeds 10 MB limit.`
    );
  }
}
