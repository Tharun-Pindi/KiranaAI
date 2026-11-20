import { describe, expect, it, vi } from 'vitest';
import { validateIdempotencyKey } from './validateIdempotencyKey.js';
import { ApiError } from '../errors/ApiError.js';

describe('validateIdempotencyKey middleware', () => {
  const validKey = 'a1111111-1111-4111-8111-111111111111';

  it('stores valid lowercase UUID v4 as req.idempotencyKey and calls next', () => {
    const req = {
      headers: {
        'idempotency-key': validKey,
      },
    };
    const res = {};
    const next = vi.fn();

    validateIdempotencyKey(req, res, next);

    expect(req.idempotencyKey).toBe(validKey);
    expect(next).toHaveBeenCalledWith();
  });

  it.each([
    ['missing header', undefined],
    ['empty string', ''],
    ['whitespace only', '   '],
    ['leading whitespace', '  ' + validKey],
    ['trailing whitespace', validKey + '  '],
    ['internal whitespace', validKey.slice(0, 8) + ' ' + validKey.slice(9)],
    ['uppercase UUID', 'A1111111-1111-4111-8111-111111111111'],
    ['mixed case UUID', 'a1111111-1111-4111-8111-11111111111A'],
    ['non-UUID string', 'not-a-uuid'],
    ['UUID v1', 'a1111111-1111-1111-8111-111111111111'],
    ['invalid variant', 'a1111111-1111-4111-c111-111111111111'],
    ['oversized', validKey + '-extra'],
    ['non-string object', { id: validKey }],
    ['non-string array', [validKey]],
    ['non-string number', 12345],
  ])('rejects %s with ApiError(400, invalid_idempotency_key)', (desc, headerValue) => {
    const req = {
      headers: {
        'idempotency-key': headerValue,
      },
    };
    const res = {};
    const next = vi.fn();

    validateIdempotencyKey(req, res, next);

    expect(req.idempotencyKey).toBeUndefined();
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'ApiError',
        status: 400,
        code: 'invalid_idempotency_key',
      }),
    );
  });

  it('does not read idempotency key from request body', () => {
    const req = {
      headers: {},
      body: {
        idempotency_key: validKey,
        idempotencyKey: validKey,
      },
    };
    const res = {};
    const next = vi.fn();

    validateIdempotencyKey(req, res, next);

    expect(req.idempotencyKey).toBeUndefined();
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'ApiError',
        status: 400,
        code: 'invalid_idempotency_key',
      }),
    );
  });
});
