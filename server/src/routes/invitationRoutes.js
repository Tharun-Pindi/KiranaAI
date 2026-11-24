import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import {
  verifyInvitationSchema,
  acceptInvitationSchema,
} from '../validators/invitationValidator.js';
import {
  verifyInvitationToken,
  acceptShopInvitation,
} from '../services/invitationService.js';

export function createInvitationRouter({
  authClient,
  serviceClient,
  supabaseUrl,
  supabaseAnonKey,
  getUserClient,
  invitationVerifyLimiter = (req, res, next) => next(),
  invitationAcceptLimiter = (req, res, next) => next(),
}) {
  const router = Router();

  function resolveDbClient(req) {
    const authHeader = req.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    const token = match ? match[1] : null;

    if (!token) {
      throw new ApiError(401, 'unauthorized', 'A valid bearer token is required');
    }

    if (getUserClient) {
      const userClient = getUserClient(token);
      if (userClient) return userClient;
    }

    if (supabaseUrl && supabaseAnonKey) {
      return createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      });
    }

    throw new ApiError(
      503,
      'database_client_unavailable',
      'User database client configuration is unavailable',
    );
  }

  // Middleware: prevent caching on sensitive invitation endpoints
  const noCache = (req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    next();
  };

  // POST /api/v1/invitations/verify
  router.post(
    '/verify',
    noCache,
    invitationVerifyLimiter,
    validateBody(verifyInvitationSchema),
    asyncHandler(async (req, res) => {
      const { token } = req.body;
      const result = await verifyInvitationToken({ serviceClient, token });
      return res.json({ success: true, data: result });
    }),
  );

  // POST /api/v1/invitations/accept
  router.post(
    '/accept',
    noCache,
    authenticateUser(authClient),
    invitationAcceptLimiter,
    validateBody(acceptInvitationSchema),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { token } = req.body;
      const userClient = resolveDbClient(req);

      const result = await acceptShopInvitation({ userClient, token });
      return res.json({ success: true, data: result });
    }),
  );

  return router;
}
