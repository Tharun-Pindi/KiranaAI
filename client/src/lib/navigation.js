/* global URL */

/**
 * Navigation and URL Sanitization Utilities
 * SEC-08: Prevents Open Redirects, Unsafe Schemes, and URL Parsing Confusion.
 */

/**
 * Sanitizes a redirect destination to ensure it is a safe, internal, same-origin relative path.
 *
 * Enforces:
 * 1. Must be a non-empty string starting with exactly one forward slash '/'.
 * 2. Rejects protocol-relative URLs ('//...').
 * 3. Rejects any string containing backslashes ('\') to prevent browser host/path parsing bypasses.
 * 4. Rejects control characters (0x00-0x1F, 0x7F) to prevent header injection or parsing anomalies.
 * 5. Rejects unsafe schemes (e.g. javascript:, data:, vbscript:).
 * 6. Validates against WHATWG URL parser to ensure the resolved origin matches the current origin.
 * 7. Preserves valid internal pathname, query parameters, and hash fragments.
 * 8. Returns the fallback (default '/') for any missing, invalid, or external value.
 *
 * @param {unknown} target - The candidate redirect path or URL.
 * @param {string} [fallback='/'] - Safe fallback path if target is invalid.
 * @returns {string} The sanitized relative path or the fallback.
 */
export function sanitizeRedirectUrl(target, fallback = '/') {
  if (!target || typeof target !== 'string') {
    return fallback;
  }

  // Reject ASCII control characters (0x00 to 0x1F and 0x7F) before any trimming
  if (/[\u0000-\u001F\u007F]/.test(target)) {
    return fallback;
  }

  const trimmed = target.trim();
  if (!trimmed) {
    return fallback;
  }

  // Must begin with a single forward slash.
  // Reject protocol-relative URLs ('//') and any URL containing a backslash ('\').
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }

  try {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';

    const parsed = new URL(trimmed, baseOrigin);

    // Must resolve to the exact same origin as the application
    if (parsed.origin !== baseOrigin) {
      return fallback;
    }

    // Protocol must strictly be http or https
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }

    // Resolved pathname must be an internal relative path starting with '/' and not '//'
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
      return fallback;
    }

    // Reconstruct the internal path preserving pathname, search query, and hash fragment
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}
