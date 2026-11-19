import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import { createShop, getUserMemberships } from '../services/shopService.js';
import { createShopSchema } from '../validators/shopValidator.js';

export function createShopRouter({
  authClient,
  serviceClient,
  supabaseUrl,
  supabaseAnonKey,
  getUserClient,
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
      if (userClient) {
        return userClient;
      }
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

  // Create a new shop
  router.post(
    '/',
    authenticateUser(authClient),
    validateBody(createShopSchema),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const client = resolveDbClient(req);

      const data = await createShop(client, {
        name: req.body.name,
        userId: req.auth.userId,
      });

      return res.status(201).json({ success: true, data });
    }),
  );

  // Retrieve authenticated user's shop memberships
  router.get(
    '/memberships',
    authenticateUser(authClient),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const data = await getUserMemberships(serviceClient, req.auth.userId);
      return res.json({ success: true, data });
    }),
  );

  // Retrieve authenticated user's shops
  router.get(
    '/',
    authenticateUser(authClient),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const memberships = await getUserMemberships(serviceClient, req.auth.userId);
      const shops = memberships.map((m) => m.shop).filter(Boolean);
      return res.json({ success: true, data: shops });
    }),
  );

  return router;
}
