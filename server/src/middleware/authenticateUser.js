import { ApiError } from '../errors/ApiError.js';

export function authenticateUser(authClient) {
  return async (req, res, next) => {
    const authorization = req.get('authorization');
    const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);

    if (!match) {
      return next(
        new ApiError(401, 'unauthorized', 'A valid bearer token is required'),
      );
    }

    let result;
    try {
      result = await authClient.auth.getUser(match[1]);
    } catch {
      return next(
        new ApiError(
          503,
          'authentication_unavailable',
          'Authentication service is unavailable',
        ),
      );
    }

    if (result.error || !result.data?.user?.id) {
      return next(
        new ApiError(401, 'unauthorized', 'The bearer token is invalid'),
      );
    }

    req.auth = Object.freeze({ userId: result.data.user.id });
    return next();
  };
}
