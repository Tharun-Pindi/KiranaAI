import { ApiError } from '../errors/ApiError.js';

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: { code: 'invalid_json', message: 'Request body must be valid JSON' },
    });
  }

  if (error?.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: { code: 'payload_too_large', message: 'Request body is too large' },
    });
  }

  if (error instanceof ApiError) {
    return res.status(error.status).json({
      success: false,
      error: { code: error.code, message: error.message },
    });
  }

  console.error('Unhandled server error', {
    name: error instanceof Error ? error.name : 'UnknownError',
  });

  return res.status(500).json({
    success: false,
    error: { code: 'internal_error', message: 'An unexpected error occurred' },
  });
}
