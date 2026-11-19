import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateAttachmentFile,
  optimizeAttachmentImage,
  MAX_FILE_SIZE_BYTES,
} from './attachmentOptimizer.js';

describe('attachmentOptimizer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('validateAttachmentFile', () => {
    it('accepts valid PDF file within size limit', () => {
      const file = new File(['dummy pdf content'], 'invoice.pdf', {
        type: 'application/pdf',
      });
      const result = validateAttachmentFile(file);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('accepts valid JPEG and PNG files', () => {
      const jpeg = new File(['jpeg data'], 'receipt.jpg', {
        type: 'image/jpeg',
      });
      const png = new File(['png data'], 'receipt.png', {
        type: 'image/png',
      });

      expect(validateAttachmentFile(jpeg).valid).toBe(true);
      expect(validateAttachmentFile(png).valid).toBe(true);
    });

    it('rejects unsupported file extensions/MIME types', () => {
      const txt = new File(['hello'], 'doc.txt', { type: 'text/plain' });
      const docx = new File(['docx'], 'receipt.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

      const resTxt = validateAttachmentFile(txt);
      expect(resTxt.valid).toBe(false);
      expect(resTxt.error).toMatch(/Unsupported format/);

      const resDocx = validateAttachmentFile(docx);
      expect(resDocx.valid).toBe(false);
    });

    it('rejects empty files', () => {
      const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
      const res = validateAttachmentFile(empty);
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/is empty/);
    });

    it('rejects files larger than 10 MB', () => {
      // Create a mock large file
      const largeFile = new File(['a'], 'huge.pdf', { type: 'application/pdf' });
      Object.defineProperty(largeFile, 'size', {
        value: MAX_FILE_SIZE_BYTES + 1,
      });

      const res = validateAttachmentFile(largeFile);
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/exceeds the maximum 10 MB limit/);
    });
  });

  describe('optimizeAttachmentImage', () => {
    it('preserves PDF files without modification or rasterization', async () => {
      const originalPdf = new File(['%PDF-1.4 test'], 'original.pdf', {
        type: 'application/pdf',
      });
      const optimized = await optimizeAttachmentImage(originalPdf);
      expect(optimized).toBe(originalPdf);
      expect(optimized.name).toBe('original.pdf');
      expect(optimized.type).toBe('application/pdf');
    });

    it('falls back safely to original image if compression fails or canvas unsupported', async () => {
      const img = new File(['fake-jpg-content'], 'receipt.jpg', {
        type: 'image/jpeg',
      });
      const res = await optimizeAttachmentImage(img);
      expect(res).toBeDefined();
      expect(res.name).toBe('receipt.jpg');
      expect(res.type).toBe('image/jpeg');
    });

    it('compresses image when Image onload triggers and canvas produces blob', async () => {
      // Mock Image and canvas in jsdom
      const origImage = global.Image;
      const origCreateElement = document.createElement.bind(document);

      global.Image = class {
        constructor() {
          setTimeout(() => {
            this.width = 3000;
            this.height = 1500;
            this.onload?.();
          }, 10);
        }
      };

      const mockBlob = new Blob(['compressed-data'], { type: 'image/jpeg' });
      vi.spyOn(document, 'createElement').mockImplementation((tag) => {
        if (tag === 'canvas') {
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              fillStyle: '',
              fillRect: vi.fn(),
              drawImage: vi.fn(),
            }),
            toBlob: (cb) => cb(mockBlob),
          };
        }
        return origCreateElement(tag);
      });

      const file = new File(['very long uncompressed original string data here'], 'big.jpg', {
        type: 'image/jpeg',
      });
      Object.defineProperty(file, 'size', { value: 5000 });

      const optimized = await optimizeAttachmentImage(file);
      expect(optimized).toBeDefined();
      expect(optimized.name).toBe('big.jpg');

      // Cleanup
      global.Image = origImage;
      vi.restoreAllMocks();
    });

    it('throws if original file exceeds 10 MB and compression fails', async () => {
      const largeImg = new File(['a'], 'huge.jpg', { type: 'image/jpeg' });
      Object.defineProperty(largeImg, 'size', {
        value: MAX_FILE_SIZE_BYTES + 100,
      });

      await expect(optimizeAttachmentImage(largeImg)).rejects.toThrow();
    });
  });
});
