import { ApiError } from '../errors/ApiError.js';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function validateIdempotencyKey(req, res, next) {
  const idempotencyKey = req.headers['idempotency-key'];

  if (typeof idempotencyKey !== 'string' || !UUID_V4_REGEX.test(idempotencyKey)) {
    return next(
      new ApiError(
        400,
        'invalid_idempotency_key',
        'Idempotency-Key header must be a valid lowercase UUID v4',
      ),
    );
  }

  req.idempotencyKey = idempotencyKey;
  return next();
}
