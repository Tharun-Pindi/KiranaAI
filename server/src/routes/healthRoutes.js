import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

function matchesCronSecret(providedSecret, configuredSecret) {
  if (typeof providedSecret !== 'string' || typeof configuredSecret !== 'string') {
    return false;
  }

  const provided = Buffer.from(providedSecret, 'utf8');
  const expected = Buffer.from(configuredSecret, 'utf8');
  return (
    provided.length === expected.length &&
    timingSafeEqual(provided, expected)
  );
}

export function createHealthRouter({ serviceClient, cronSecret }) {
  const router = Router();

  router.get(
    '/db',
    asyncHandler(async (req, res) => {
      if (!cronSecret) {
        return res.status(503).json({
          success: false,
          error: {
            code: 'health_check_unavailable',
            message: 'Database health check is not configured',
          },
        });
      }

      if (!matchesCronSecret(req.get('x-cron-secret'), cronSecret)) {
        return res.status(401).json({
          success: false,
          error: {
            code: 'unauthorized',
            message: 'A valid cron secret is required',
          },
        });
      }

      const { error } = await serviceClient
        .from('shops')
        .select('id')
        .limit(1)
        .maybeSingle();

      if (error) {
        throw new ApiError(
          503,
          'database_unavailable',
          'Database health check failed',
        );
      }

      return res.status(200).json({ success: true, database: 'reachable' });
    }),
  );

  return router;
}
