import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateIdempotencyKey,
  canonicalise,
  payloadsEqual,
  storageKey,
  readPending,
  writePending,
  clearPending,
  submitWithIdempotency,
  retryPending,
  UUID_V4_REGEX,
  _inFlight,
} from './inventoryIdempotency.js';
import apiClient from './api.js';

describe('inventoryIdempotency shared helper', () => {
  const userId = 'user-abc-123';
  const shopId = 'shop-xyz-789';
  const operationType = 'receive';

  const samplePayload = {
    shop_id: shopId,
    product_id: 'prod-001',
    movement_type: 'stock_received',
    quantity_change: 25,
    batch_reference: 'BATCH-2026-A',
    unit_cost: 150.5,
    manufactured_on: '2026-01-01',
    expires_on: '2026-12-31',
    reason: 'Restock shipment',
  };

  beforeEach(() => {
    localStorage.clear();
    _inFlight.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    _inFlight.clear();
    vi.restoreAllMocks();
  });

  describe('generateIdempotencyKey() and UUID validation', () => {
    it('generates a valid lowercase UUID v4 matching the standard format', () => {
      const key = generateIdempotencyKey();
      expect(key).toMatch(UUID_V4_REGEX);
      expect(key).toBe(key.toLowerCase());
    });

    it('generates unique keys on successive calls', () => {
      const key1 = generateIdempotencyKey();
      const key2 = generateIdempotencyKey();
      expect(key1).not.toBe(key2);
      expect(key1).toMatch(UUID_V4_REGEX);
      expect(key2).toMatch(UUID_V4_REGEX);
    });

    it('throws if crypto.randomUUID is not available, never fabricating a fallback', () => {
      const originalRandomUUID = crypto.randomUUID;
      try {
        crypto.randomUUID = undefined;
        expect(() => generateIdempotencyKey()).toThrow(
          /crypto\.randomUUID\(\) is not available/
        );
      } finally {
        crypto.randomUUID = originalRandomUUID;
      }
    });

    it('throws if crypto.randomUUID returns a non-v4 key', () => {
      const originalRandomUUID = crypto.randomUUID;
      try {
        crypto.randomUUID = () => 'invalid-uuid-string';
        expect(() => generateIdempotencyKey()).toThrow(/invalid UUID v4/);
      } finally {
        crypto.randomUUID = originalRandomUUID;
      }
    });
  });

  describe('deterministic payload canonicalisation and equality', () => {
    it('treats objects with different key insertion order as identical', () => {
      const objA = { b: 2, a: 1, c: { y: 20, x: 10 } };
      const objB = { a: 1, c: { x: 10, y: 20 }, b: 2 };
      expect(payloadsEqual(objA, objB)).toBe(true);
      expect(canonicalise(objA)).toBe(canonicalise(objB));
    });

    it('distinguishes omitted fields from explicit null fields', () => {
      const withNull = { shop_id: 's1', unit_cost: null };
      const omitted = { shop_id: 's1' };
      const withUndefined = { shop_id: 's1', unit_cost: undefined };

      expect(payloadsEqual(withNull, omitted)).toBe(false);
      expect(payloadsEqual(withNull, withUndefined)).toBe(false);
      // undefined and omitted are equivalent
      expect(payloadsEqual(omitted, withUndefined)).toBe(true);
    });

    it('properly canonicalises arrays and nested structures', () => {
      const arr1 = [{ b: 1, a: 2 }, { d: 4, c: 3 }];
      const arr2 = [{ a: 2, b: 1 }, { c: 3, d: 4 }];
      expect(payloadsEqual(arr1, arr2)).toBe(true);
    });
  });

  describe('storage scoping and isolation', () => {
    it('scopes records by userId, shopId, and operationType', () => {
      const key = storageKey(userId, shopId, operationType);
      expect(key).toBe(`kirana_inv_idem::${userId}::${shopId}::${operationType}`);
    });

    it('isolates operations between different users, shops, and operation types', () => {
      const key1 = generateIdempotencyKey();
      const key2 = generateIdempotencyKey();
      const key3 = generateIdempotencyKey();

      writePending('user-1', 'shop-1', 'receive', key1, { test: 1 });
      writePending('user-2', 'shop-1', 'receive', key2, { test: 2 });
      writePending('user-1', 'shop-2', 'receive', key3, { test: 3 });

      expect(readPending('user-1', 'shop-1', 'receive')?.key).toBe(key1);
      expect(readPending('user-2', 'shop-1', 'receive')?.key).toBe(key2);
      expect(readPending('user-1', 'shop-2', 'receive')?.key).toBe(key3);

      // Operation types are isolated within the same user and shop
      expect(readPending('user-1', 'shop-1', 'damaged')).toBeNull();
      expect(readPending('user-1', 'shop-1', 'adjustment')).toBeNull();
    });

    it('safely handles missing scope parameters', () => {
      expect(readPending(null, shopId, operationType)).toBeNull();
      expect(readPending(userId, null, operationType)).toBeNull();
      expect(readPending(userId, shopId, null)).toBeNull();

      expect(writePending(null, shopId, operationType, 'key', {})).toBe(false);
      expect(writePending(userId, null, operationType, 'key', {})).toBe(false);
      expect(writePending(userId, shopId, null, 'key', {})).toBe(false);
    });
  });

  describe('handling malformed and inaccessible storage', () => {
    it('detects corrupted JSON in storage and returns malformed descriptor without crashing', () => {
      const rawKey = storageKey(userId, shopId, operationType);
      localStorage.setItem(rawKey, '{ invalid json corrupted');

      const result = readPending(userId, shopId, operationType);
      expect(result).not.toBeNull();
      expect(result.malformed).toBe(true);
      expect(result.raw).toBe('{ invalid json corrupted');
    });

    it('detects invalid record shape (missing key or payload) and flags as malformed', () => {
      const rawKey = storageKey(userId, shopId, operationType);
      localStorage.setItem(rawKey, JSON.stringify({ key: 'not-a-uuid', payload: null }));

      const result = readPending(userId, shopId, operationType);
      expect(result.malformed).toBe(true);
    });

    it('handles inaccessible localStorage safely when getItem throws', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
        throw new Error('Access denied by browser security');
      });

      const result = readPending(userId, shopId, operationType);
      expect(result.inaccessible).toBe(true);
      expect(result.error.message).toContain('Access denied');
    });

    it('blocks submitWithIdempotency if storage contains a malformed record, never silently replacing it', async () => {
      const rawKey = storageKey(userId, shopId, operationType);
      localStorage.setItem(rawKey, '{ corrupted unresolved operation');

      const postSpy = vi.spyOn(apiClient, 'post');
      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('blocked');
      expect(res.malformed).toBe(true);
      expect(postSpy).not.toHaveBeenCalled();
      // Storage raw corrupted record was preserved, NOT overwritten
      expect(localStorage.getItem(rawKey)).toBe('{ corrupted unresolved operation');
    });

    it('aborts submission if localStorage.setItem fails, preventing unpersisted requests', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
        throw new Error('QuotaExceededError');
      });

      const postSpy = vi.spyOn(apiClient, 'post');
      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('error');
      expect(res.error.message).toContain('Failed to persist');
      expect(postSpy).not.toHaveBeenCalled();
    });
  });

  describe('submitWithIdempotency lifecycle and guarantees', () => {
    it('1 & 2: generates and persists UUID v4 before sending POST with correct Idempotency-Key header', async () => {
      let recordAtTimeOfPost = null;
      const postSpy = vi.spyOn(apiClient, 'post').mockImplementationOnce(async (url, payload, config) => {
        recordAtTimeOfPost = readPending(userId, shopId, operationType);
        return { data: { success: true, data: [{ id: 'mov-1' }] } };
      });

      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('success');
      expect(res.data).toEqual([{ id: 'mov-1' }]);

      // Verify record existed IN STORAGE when POST was called
      expect(recordAtTimeOfPost).not.toBeNull();
      expect(recordAtTimeOfPost.key).toMatch(UUID_V4_REGEX);
      expect(recordAtTimeOfPost.payload).toEqual(samplePayload);

      // Verify POST headers
      expect(postSpy).toHaveBeenCalledWith(
        '/inventory/movements',
        samplePayload,
        {
          headers: {
            'Idempotency-Key': recordAtTimeOfPost.key,
          },
        }
      );
    });

    it('7: clears the pending record only after confirmed success (success === true)', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { id: 'mov-success' } },
      });

      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('success');
      // Record must be cleared from storage
      expect(readPending(userId, shopId, operationType)).toBeNull();
    });

    it('5: preserves pending operation on network failure / timeout', async () => {
      vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network Error: Connection timed out'));

      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('error');
      expect(res.error.message).toContain('Network Error');

      // Pending record is preserved in storage
      const preserved = readPending(userId, shopId, operationType);
      expect(preserved).not.toBeNull();
      expect(preserved.key).toMatch(UUID_V4_REGEX);
      expect(preserved.payload).toEqual(samplePayload);
    });

    it('6: preserves pending operation on HTTP 500 internal server error', async () => {
      const serverError = new Error('Request failed with status code 500');
      serverError.response = { status: 500, data: { error: { message: 'Database transaction error' } } };
      vi.spyOn(apiClient, 'post').mockRejectedValueOnce(serverError);

      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('error');

      // Pending record is preserved
      const preserved = readPending(userId, shopId, operationType);
      expect(preserved).not.toBeNull();
      expect(preserved.key).toMatch(UUID_V4_REGEX);
    });

    it('preserves pending operation if HTTP 200 returned but success !== true', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: false, error: { message: 'Stock calculation failed' } },
      });

      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      expect(res.status).toBe('error');
      // Preserved because success was not confirmed
      expect(readPending(userId, shopId, operationType)).not.toBeNull();
    });

    it('3: reuses original key and exact stored payload on identical retry', async () => {
      // First attempt fails with network error
      vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network error'));
      await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      const saved = readPending(userId, shopId, operationType);
      const originalKey = saved.key;

      // Second attempt with identical payload (even if object property order differs)
      const identicalPayloadDifferentOrder = {
        reason: samplePayload.reason,
        expires_on: samplePayload.expires_on,
        manufactured_on: samplePayload.manufactured_on,
        unit_cost: samplePayload.unit_cost,
        batch_reference: samplePayload.batch_reference,
        quantity_change: samplePayload.quantity_change,
        movement_type: samplePayload.movement_type,
        product_id: samplePayload.product_id,
        shop_id: samplePayload.shop_id,
      };

      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { id: 'mov-retried' } },
      });

      const retryRes = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: identicalPayloadDifferentOrder,
      });

      expect(retryRes.status).toBe('success');
      expect(postSpy).toHaveBeenCalledWith(
        '/inventory/movements',
        samplePayload,
        {
          headers: { 'Idempotency-Key': originalKey },
        }
      );
      // Cleared after confirmed success
      expect(readPending(userId, shopId, operationType)).toBeNull();
    });

    it('4: blocks submission if payload differs while an unresolved operation exists', async () => {
      // Create pending operation in storage
      const initialKey = generateIdempotencyKey();
      writePending(userId, shopId, operationType, initialKey, samplePayload);

      const postSpy = vi.spyOn(apiClient, 'post');

      // Attempt to submit with a different quantity
      const differentPayload = { ...samplePayload, quantity_change: 99 };
      const res = await submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: differentPayload,
      });

      expect(res.status).toBe('blocked');
      expect(res.pending.key).toBe(initialKey);
      expect(res.pending.payload.quantity_change).toBe(25);
      // Backend POST was NOT called
      expect(postSpy).not.toHaveBeenCalled();
      // Storage was NOT overwritten
      expect(readPending(userId, shopId, operationType).key).toBe(initialKey);
    });

    it('11: in-memory concurrency lock prevents double submission on rapid repeated calls', async () => {
      let resolvePost;
      const delayedPromise = new Promise((resolve) => {
        resolvePost = resolve;
      });

      const postSpy = vi.spyOn(apiClient, 'post').mockReturnValueOnce(delayedPromise);

      // Fire two submissions simultaneously
      const call1 = submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      const call2 = submitWithIdempotency({
        userId,
        shopId,
        operationType,
        payload: samplePayload,
      });

      const [res1, res2] = await Promise.all([
        call1,
        (async () => {
          // Immediately check res2
          const r2 = await call2;
          // Now resolve the in-flight post for call1
          resolvePost({ data: { success: true, data: { id: 'mov-1' } } });
          return r2;
        })(),
      ]);

      // Call 1 succeeded
      expect(res1.status).toBe('success');
      // Call 2 was rejected by the mutex lock as already in-progress
      expect(res2.status).toBe('error');
      expect(res2.error.message).toContain('Submission already in progress');
      // apiClient.post was called only once
      expect(postSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('retryPending()', () => {
    it('retries the exact saved pending payload and key from storage', async () => {
      const savedKey = generateIdempotencyKey();
      writePending(userId, shopId, operationType, savedKey, samplePayload);

      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { id: 'mov-retry-success' } },
      });

      const res = await retryPending({ userId, shopId, operationType });
      expect(res.status).toBe('success');
      expect(postSpy).toHaveBeenCalledWith(
        '/inventory/movements',
        samplePayload,
        {
          headers: { 'Idempotency-Key': savedKey },
        }
      );
      expect(readPending(userId, shopId, operationType)).toBeNull();
    });

    it('returns error if no pending operation exists', async () => {
      const postSpy = vi.spyOn(apiClient, 'post');
      const res = await retryPending({ userId, shopId, operationType });
      expect(res.status).toBe('error');
      expect(res.error.message).toContain('No valid pending operation found');
      expect(postSpy).not.toHaveBeenCalled();
    });
  });

  describe('cross-tab Web Locks, fallback, contention, and cleanup', () => {
    it('executes the async operation inside navigator.locks.request callback keeping lock held', async () => {
      let lockHeldDuringAction = false;
      const originalLocks = navigator.locks;
      try {
        navigator.locks = {
          request: vi.fn().mockImplementation(async (name, options, callback) => {
            const fakeLock = { name };
            const result = await callback(fakeLock);
            return result;
          }),
        };

        const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async () => {
          // Verify in-memory lock is held while action runs
          lockHeldDuringAction = _inFlight.has(`${userId}::${shopId}::${operationType}`);
          return { data: { success: true, data: { id: 'mov-1' } } };
        });

        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('success');
        expect(lockHeldDuringAction).toBe(true);
        expect(postSpy).toHaveBeenCalledTimes(1);
        // Cleaned up after completion
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('blocks concurrent cross-tab submission when navigator.locks returns null (lock contention)', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = {
          request: vi.fn().mockImplementation(async (name, options, callback) => {
            // Another tab holds lock -> callback receives null with ifAvailable: true
            return callback(null);
          }),
        };

        const postSpy = vi.spyOn(apiClient, 'post');
        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('error');
        expect(res.error.message).toContain('another tab');
        expect(postSpy).not.toHaveBeenCalled();
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('propagates errors thrown inside Web Locks callback and ensures lock cleanup in finally', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = {
          request: vi.fn().mockImplementation(async (name, options, callback) => {
            return await callback({ name });
          }),
        };

        vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network drop'));

        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('error');
        expect(res.error.message).toBe('Network drop');
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('falls back to per-tab mutex when navigator.locks is unavailable: allows submission', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = undefined;
        let lockHeldDuringPost = false;

        const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async () => {
          lockHeldDuringPost = _inFlight.has(`${userId}::${shopId}::${operationType}`);
          return { data: { success: true, data: { id: 'mov-fb-1' } } };
        });

        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('success');
        expect(lockHeldDuringPost).toBe(true);
        expect(postSpy).toHaveBeenCalledTimes(1);
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('falls back to per-tab mutex when navigator.locks is unavailable: blocks contention in same tab', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = undefined;

        // Manually acquire lock as if an operation is currently in flight
        _inFlight.set(`${userId}::${shopId}::${operationType}`, true);

        const postSpy = vi.spyOn(apiClient, 'post');
        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('error');
        expect(res.error.message).toContain('Submission already in progress');
        expect(postSpy).not.toHaveBeenCalled();
      } finally {
        _inFlight.clear();
        navigator.locks = originalLocks;
      }
    });

    it('falls back to per-tab mutex for retryPending when navigator.locks is unavailable', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = undefined;
        const savedKey = generateIdempotencyKey();
        writePending(userId, shopId, operationType, savedKey, samplePayload);

        const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
          data: { success: true, data: { id: 'retry-fb-1' } },
        });

        const res = await retryPending({
          userId,
          shopId,
          operationType,
        });

        expect(res.status).toBe('success');
        expect(postSpy).toHaveBeenCalledTimes(1);
        expect(readPending(userId, shopId, operationType)).toBeNull();
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('propagates errors and cleans up fallback mutex when action throws in fallback mode', async () => {
      const originalLocks = navigator.locks;
      try {
        navigator.locks = undefined;
        vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Server timeout in fallback'));

        const res = await submitWithIdempotency({
          userId,
          shopId,
          operationType,
          payload: samplePayload,
        });

        expect(res.status).toBe('error');
        expect(res.error.message).toBe('Server timeout in fallback');
        expect(_inFlight.has(`${userId}::${shopId}::${operationType}`)).toBe(false);
      } finally {
        navigator.locks = originalLocks;
      }
    });

    it('clearPending with expectedKey only removes matching record and never clears newer record', () => {
      const oldKey = generateIdempotencyKey();
      const newerKey = generateIdempotencyKey();

      // Write newerKey into storage
      writePending(userId, shopId, operationType, newerKey, samplePayload);

      // Attempt to clear with oldKey (as if an older in-flight request just finished late)
      clearPending(userId, shopId, operationType, oldKey);

      // The newer record must STILL exist!
      const current = readPending(userId, shopId, operationType);
      expect(current).not.toBeNull();
      expect(current.key).toBe(newerKey);

      // Clearing with matching newerKey removes it
      clearPending(userId, shopId, operationType, newerKey);
      expect(readPending(userId, shopId, operationType)).toBeNull();
    });
  });
});
