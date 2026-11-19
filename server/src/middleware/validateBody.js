import { ApiError } from '../errors/ApiError.js';

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      return next(
        new ApiError(400, 'invalid_request', 'Request body is invalid'),
      );
    }

    req.body = result.data;
    return next();
  };
}
