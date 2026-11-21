/**
 * inventoryIdempotency.js
 *
 * Shared helper for frontend idempotency across all three inventory movement
 * workflows (receive, damaged, adjustment).
 *
 * Requirements & design:
 * - UUID v4 keys generated strictly via crypto.randomUUID(). Throws if unavailable;
 *   never falls back to a non-v4 or fabricated string.
 * - Pending records are persisted in browser localStorage before making any POST.
 * - Scoped by (userId, shopId, operationType).
 * - Exact request payload and idempotency key are reused on identical retries.
 * - Removed ONLY after server confirms success (response.data?.success === true)
 *   and ONLY for the exact key that was submitted (never clearing newer/different pending operations).
 * - Preserved on network errors, timeouts, server 5xx, or any unconfirmed outcome.
 * - Never retries automatically.
 * - Handles malformed or inaccessible storage safely without silently replacing unresolved operations.
 * - Deterministic payload comparison: recursive key sorting, distinguishes omitted vs null fields,
 *   ignores property insertion order.
 * - Cross-tab concurrency protection via Web Locks API (`navigator.locks`) with ifAvailable: true.
 *   In-memory mutex fallback when Web Locks API is unavailable (tab-isolated; does not claim cross-tab safety).
 */

import apiClient from './api.js';

const STORAGE_PREFIX = 'kirana_inv_idem';

// Lowercase UUID v4 format regex
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Returns the localStorage key for a given scope.
 * Example: "kirana_inv_idem::user-123::shop-456::receive"
 */
export function storageKey(userId, shopId, operationType) {
  return `${STORAGE_PREFIX}::${userId}::${shopId}::${operationType}`;
}

/**
 * Returns a canonical JSON string for a value.
 * - Recursively sorts object property keys so insertion order is ignored.
 * - Preserves null values as `"key":null`.
 * - Omits undefined properties so they match omitted fields.
 * - Distinguishes omitted/undefined from explicit null (`{"a":null}` !== `{}`).
 */
export function canonicalise(val) {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return '[' + val.map(canonicalise).join(',') + ']';
  }
  const keys = Object.keys(val).sort();
  const parts = [];
  for (const k of keys) {
    if (val[k] !== undefined) {
      parts.push(JSON.stringify(k) + ':' + canonicalise(val[k]));
    }
  }
  return '{' + parts.join(',') + '}';
}

/**
 * Deep-equal comparison via canonical JSON representations.
 */
export function payloadsEqual(a, b) {
  return canonicalise(a) === canonicalise(b);
}

/**
 * Returns a lowercase UUID v4 string using Web Crypto API.
 * Throws if crypto.randomUUID is unavailable or produces an invalid v4 UUID.
 * Never generates a non-v4 or fabricated fallback.
 */
export function generateIdempotencyKey() {
  if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') {
    throw new Error(
      'crypto.randomUUID() is not available in this environment. ' +
        'Cannot generate a UUID v4 idempotency key.'
    );
  }
  const key = crypto.randomUUID().toLowerCase();
  if (!UUID_V4_REGEX.test(key)) {
    throw new Error(`crypto.randomUUID() produced an invalid UUID v4: "${key}"`);
  }
  return key;
}

/**
 * Reads the pending record for the given scope from localStorage.
 * Returns:
 * - null if no record exists
 * - { key: string, payload: object } if a valid record exists
 * - { malformed: true, raw: string } if storage contains corrupted data
 * - { inaccessible: true, error: Error } if storage cannot be accessed
 */
export function readPending(userId, shopId, operationType) {
  if (!userId || !shopId || !operationType) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId, shopId, operationType));
    if (!raw) return null;

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (parseErr) {
      return { malformed: true, raw, error: parseErr };
    }

    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.key === 'string' &&
      UUID_V4_REGEX.test(parsed.key) &&
      parsed.payload !== undefined &&
      parsed.payload !== null &&
      typeof parsed.payload === 'object'
    ) {
      return parsed;
    }

    return { malformed: true, raw, parsed };
  } catch (err) {
    return { inaccessible: true, error: err };
  }
}

/**
 * Persists a pending record { key, payload } to localStorage.
 * Returns true if written successfully, false if storage threw.
 */
export function writePending(userId, shopId, operationType, key, payload) {
  if (!userId || !shopId || !operationType) return false;
  try {
    localStorage.setItem(
      storageKey(userId, shopId, operationType),
      JSON.stringify({ key, payload })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears the pending record from localStorage for the given scope ONLY if the
 * stored record's key matches `expectedKey` (or if no expectedKey is specified).
 * Prevents accidentally wiping out a newer or different pending operation.
 */
export function clearPending(userId, shopId, operationType, expectedKey = null) {
  if (!userId || !shopId || !operationType) return;
  try {
    const k = storageKey(userId, shopId, operationType);
    if (expectedKey) {
      const current = readPending(userId, shopId, operationType);
      if (current && current.key !== expectedKey) {
        // A different pending record exists; do NOT clear it
        return;
      }
    }
    localStorage.removeItem(k);
  } catch {
    // Ignore storage deletion errors
  }
}

// ---------------------------------------------------------------------------
// Concurrency locking: Web Locks API required for production safety
// ---------------------------------------------------------------------------

const _inFlight = new Map();

function lockKey(userId, shopId, operationType) {
  return `${userId}::${shopId}::${operationType}`;
}

function acquireLock(userId, shopId, operationType) {
  const k = lockKey(userId, shopId, operationType);
  if (_inFlight.get(k)) return false;
  _inFlight.set(k, true);
  return true;
}

function releaseLock(userId, shopId, operationType) {
  _inFlight.delete(lockKey(userId, shopId, operationType));
}

export { _inFlight };

/**
 * Executes `action` inside a scoped lock.
 * Uses the Web Locks API (`navigator.locks`) when available for cross-tab concurrency protection.
 * If `navigator.locks` is unavailable, falls back to a per-tab in-memory mutex (_inFlight).
 * In all cases, the entire asynchronous operation executes inside the lock callback so the lock
 * remains held until completion, cleanup occurs reliably in finally, and errors propagate.
 */
async function withScopeLock(userId, shopId, operationType, action) {
  const hasWebLocks =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.locks) &&
    typeof navigator.locks.request === 'function';

  if (hasWebLocks) {
    const name = `kirana_lock::${lockKey(userId, shopId, operationType)}`;

    return await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        return {
          status: 'error',
          error: new Error('Submission already in progress in another tab'),
        };
      }
      // Also acquire in-memory lock for same-tab redundancy
      if (!acquireLock(userId, shopId, operationType)) {
        return { status: 'error', error: new Error('Submission already in progress') };
      }
      try {
        return await action();
      } finally {
        releaseLock(userId, shopId, operationType);
      }
    });
  }

  // Fallback: per-tab mutex when Web Locks API is unavailable
  if (!acquireLock(userId, shopId, operationType)) {
    return { status: 'error', error: new Error('Submission already in progress') };
  }
  try {
    return await action();
  } finally {
    releaseLock(userId, shopId, operationType);
  }
}

// ---------------------------------------------------------------------------
// Core submission functions
// ---------------------------------------------------------------------------

/**
 * Submit an inventory movement with frontend idempotency.
 *
 * @param {object} opts
 * @param {string} opts.userId - Authenticated user ID (scoping only, never credentials)
 * @param {string} opts.shopId - Active shop ID
 * @param {'receive'|'damaged'|'adjustment'} opts.operationType
 * @param {object} opts.payload - Exact movement payload
 *
 * @returns {Promise<{
 *   status: 'success' | 'blocked' | 'error',
 *   data?: any,
 *   pending?: object,
 *   malformed?: boolean,
 *   inaccessible?: boolean,
 *   error?: Error
 * }>}
 */
export async function submitWithIdempotency({ userId, shopId, operationType, payload }) {
  if (!userId || !shopId || !operationType) {
    return {
      status: 'error',
      error: new Error('userId, shopId, and operationType are required for inventory idempotency'),
    };
  }

  return await withScopeLock(userId, shopId, operationType, async () => {
    const existing = readPending(userId, shopId, operationType);

    if (existing?.inaccessible) {
      return {
        status: 'error',
        inaccessible: true,
        error: new Error('Browser storage is inaccessible. Cannot safely verify pending operations.'),
      };
    }

    if (existing?.malformed) {
      return {
        status: 'blocked',
        malformed: true,
        pending: existing,
        error: new Error('Storage contains an unresolved or corrupted operation record. Cannot overwrite.'),
      };
    }

    if (existing) {
      if (payloadsEqual(existing.payload, payload)) {
        // Identical retry: reuse original key and exact saved payload
        return await _doPost(userId, shopId, operationType, existing.key, existing.payload);
      } else {
        // Different payload while unresolved: do not overwrite, block submission
        return { status: 'blocked', pending: existing };
      }
    }

    // New operation: generate key and persist BEFORE POST
    const key = generateIdempotencyKey();
    const persisted = writePending(userId, shopId, operationType, key, payload);
    if (!persisted) {
      return {
        status: 'error',
        error: new Error('Failed to persist operation before sending. Aborting to ensure idempotency.'),
      };
    }

    return await _doPost(userId, shopId, operationType, key, payload);
  });
}

/**
 * Retries the saved pending operation using its exact persisted key and payload.
 */
export async function retryPending({ userId, shopId, operationType }) {
  if (!userId || !shopId || !operationType) {
    return {
      status: 'error',
      error: new Error('userId, shopId, and operationType are required for inventory idempotency'),
    };
  }

  return await withScopeLock(userId, shopId, operationType, async () => {
    const existing = readPending(userId, shopId, operationType);
    if (!existing || existing.malformed || existing.inaccessible) {
      return {
        status: 'error',
        error: new Error('No valid pending operation found to retry'),
      };
    }

    return await _doPost(userId, shopId, operationType, existing.key, existing.payload);
  });
}

/** Internal: executes the POST request and updates storage only on confirmed success. */
async function _doPost(userId, shopId, operationType, key, payload) {
  try {
    const response = await apiClient.post('/inventory/movements', payload, {
      headers: { 'Idempotency-Key': key },
    });

    if (response?.data?.success === true) {
      // Clear ONLY the exact record whose key was processed successfully
      clearPending(userId, shopId, operationType, key);
      return { status: 'success', data: response.data.data };
    }

    // Server responded with HTTP 200 but success !== true -> preserve pending record
    return {
      status: 'error',
      error: new Error(response?.data?.error?.message || 'Server did not confirm success'),
    };
  } catch (err) {
    // Network errors, timeouts, 4xx, 5xx -> preserve pending record
    return { status: 'error', error: err };
  }
}
