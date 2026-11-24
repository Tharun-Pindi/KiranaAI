/* global URL */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { sanitizeRedirectUrl } from './navigation.js';

describe('sanitizeRedirectUrl', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    // Ensure window.location.origin is defined in jsdom
    delete window.location;
    window.location = new URL('http://localhost:5173/login');
  });

  afterEach(() => {
    window.location = originalLocation;
  });

  describe('default fallback handling', () => {
    it('returns default fallback "/" when target is null, undefined, or empty', () => {
      expect(sanitizeRedirectUrl(null)).toBe('/');
      expect(sanitizeRedirectUrl(undefined)).toBe('/');
      expect(sanitizeRedirectUrl('')).toBe('/');
      expect(sanitizeRedirectUrl('   ')).toBe('/');
    });

    it('returns default fallback "/" when target is not a string', () => {
      expect(sanitizeRedirectUrl(123)).toBe('/');
      expect(sanitizeRedirectUrl(true)).toBe('/');
      expect(sanitizeRedirectUrl({})).toBe('/');
      expect(sanitizeRedirectUrl([])).toBe('/');
    });

    it('returns custom fallback when specified for invalid input', () => {
      expect(sanitizeRedirectUrl(null, '/dashboard')).toBe('/dashboard');
      expect(sanitizeRedirectUrl('https://evil.example', '/fallback')).toBe('/fallback');
      expect(sanitizeRedirectUrl('', null)).toBe(null);
    });
  });

  describe('rejection of malicious and external URLs', () => {
    it('rejects absolute external URLs with http and https schemes', () => {
      expect(sanitizeRedirectUrl('https://external.example')).toBe('/');
      expect(sanitizeRedirectUrl('http://external.example')).toBe('/');
      expect(sanitizeRedirectUrl('https://evil.com/phishing')).toBe('/');
      expect(sanitizeRedirectUrl('http://evil.com?target=kirana')).toBe('/');
      expect(sanitizeRedirectUrl('https://localhost:5173.attacker.com')).toBe('/');
    });

    it('rejects protocol-relative URLs (//...)', () => {
      expect(sanitizeRedirectUrl('//external.example')).toBe('/');
      expect(sanitizeRedirectUrl('//external.example/path')).toBe('/');
      expect(sanitizeRedirectUrl('///external.example')).toBe('/');
      expect(sanitizeRedirectUrl('////external.example')).toBe('/');
      expect(sanitizeRedirectUrl('//localhost:5173')).toBe('/');
    });

    it('rejects backslash-based origin bypasses (/\\... and \\\\...)', () => {
      expect(sanitizeRedirectUrl('/\\external.example')).toBe('/');
      expect(sanitizeRedirectUrl('/\\evil.com')).toBe('/');
      expect(sanitizeRedirectUrl('/\\\\external.example')).toBe('/');
      expect(sanitizeRedirectUrl('\\\\external.example')).toBe('/');
      expect(sanitizeRedirectUrl('\\external.example')).toBe('/');
      expect(sanitizeRedirectUrl('/inventory\\evil.com')).toBe('/');
      expect(sanitizeRedirectUrl('/sales/..\\evil.com')).toBe('/');
    });

    it('rejects unsafe schemes', () => {
      expect(sanitizeRedirectUrl('javascript:alert(1)')).toBe('/');
      expect(sanitizeRedirectUrl('javascript:void(0)')).toBe('/');
      expect(sanitizeRedirectUrl('data:text/html,<script>alert(1)</script>')).toBe('/');
      expect(sanitizeRedirectUrl('vbscript:msgbox')).toBe('/');
      expect(sanitizeRedirectUrl('file:///etc/passwd')).toBe('/');
      expect(sanitizeRedirectUrl('ftp://evil.com')).toBe('/');
      expect(sanitizeRedirectUrl('mailto:admin@kirana.store')).toBe('/');
      expect(sanitizeRedirectUrl('blob:http://localhost:5173/uuid')).toBe('/');
    });

    it('rejects control characters, newlines, and null bytes', () => {
      expect(sanitizeRedirectUrl('/inventory\r\nHeader: Injection')).toBe('/');
      expect(sanitizeRedirectUrl('/inventory\n/evil')).toBe('/');
      expect(sanitizeRedirectUrl('/inventory\u0000/evil')).toBe('/');
      expect(sanitizeRedirectUrl('/inventory\t')).toBe('/');
    });

    it('rejects relative URLs that do not begin with a forward slash', () => {
      expect(sanitizeRedirectUrl('inventory')).toBe('/');
      expect(sanitizeRedirectUrl('foo/bar')).toBe('/');
      expect(sanitizeRedirectUrl('../inventory')).toBe('/');
      expect(sanitizeRedirectUrl('.')).toBe('/');
      expect(sanitizeRedirectUrl('..')).toBe('/');
    });
  });

  describe('preservation of valid internal routes', () => {
    it('preserves root path', () => {
      expect(sanitizeRedirectUrl('/')).toBe('/');
    });

    it('preserves internal paths', () => {
      expect(sanitizeRedirectUrl('/inventory')).toBe('/inventory');
      expect(sanitizeRedirectUrl('/sales')).toBe('/sales');
      expect(sanitizeRedirectUrl('/purchases')).toBe('/purchases');
      expect(sanitizeRedirectUrl('/suppliers')).toBe('/suppliers');
      expect(sanitizeRedirectUrl('/staff')).toBe('/staff');
      expect(sanitizeRedirectUrl('/onboarding')).toBe('/onboarding');
      expect(sanitizeRedirectUrl('/reset-password')).toBe('/reset-password');
    });

    it('preserves query parameters on internal routes (e.g. staff invitation token)', () => {
      const inviteUrl = '/accept-invitation?token=d1b2c3d4e5f64a1b8c2d3e4f5a6b7c01';
      expect(sanitizeRedirectUrl(inviteUrl)).toBe(inviteUrl);

      const complexQuery = '/inventory?category=beverages&sort=asc&page=2';
      expect(sanitizeRedirectUrl(complexQuery)).toBe(complexQuery);

      const rootWithQuery = '/?shop=d1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01';
      expect(sanitizeRedirectUrl(rootWithQuery)).toBe(rootWithQuery);
    });

    it('preserves hash fragments alongside query parameters', () => {
      const urlWithHash = '/inventory?category=dairy#stock-levels';
      expect(sanitizeRedirectUrl(urlWithHash)).toBe(urlWithHash);

      const urlWithOnlyHash = '/sales#today';
      expect(sanitizeRedirectUrl(urlWithOnlyHash)).toBe(urlWithOnlyHash);
    });

    it('trims leading and trailing whitespace from valid paths', () => {
      expect(sanitizeRedirectUrl('  /inventory  ')).toBe('/inventory');
      expect(sanitizeRedirectUrl('  /accept-invitation?token=123  ')).toBe(
        '/accept-invitation?token=123'
      );
    });
  });
});
