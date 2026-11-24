import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { ApiError } from '../errors/ApiError.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { validateBody } from '../middleware/validateBody.js';
import {
  createShop,
  getUserMemberships,
  verifyShopOwner,
  listShopStaff,
  addShopStaff,
  updateShopStaff,
  removeShopStaff,
} from '../services/shopService.js';
import {
  createShopSchema,
  addStaffSchema,
  updateStaffSchema,
  staffParamsSchema,
} from '../validators/shopValidator.js';
import {
  createInvitationSchema,
  invitationParamsSchema,
} from '../validators/invitationValidator.js';
import {
  createShopInvitation,
  listShopInvitations,
  revokeShopInvitation,
  resendShopInvitation,
} from '../services/invitationService.js';

function validateStaffParams(req, res, next) {
  const result = staffParamsSchema.safeParse(req.params);
  if (!result.success) {
    const msg = result.error.issues.map((i) => i.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  return next();
}

function validateInvitationParams(req, res, next) {
  const result = invitationParamsSchema.safeParse(req.params);
  if (!result.success) {
    const msg = result.error.issues.map((i) => i.message).join(', ');
    return next(new ApiError(400, 'invalid_request', msg));
  }
  return next();
}

export function createShopRouter({
  authClient,
  serviceClient,
  supabaseUrl,
  supabaseAnonKey,
  getUserClient,
  clientUrl = 'http://localhost:5173',
  staffInviteLimiter = (req, res, next) => next(),
  shopCreationLimiter = (req, res, next) => next(),
}) {
  const router = Router();
  const authAdmin = serviceClient?.auth?.admin || authClient?.auth?.admin;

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
    shopCreationLimiter,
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

  // ---------------------------------------------------------------------------
  // Staff Management Endpoints (Owner-only)
  // ---------------------------------------------------------------------------

  // List staff members for a shop
  router.get(
    '/:shopId/staff',
    authenticateUser(authClient),
    validateStaffParams,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId } = req.params;
      await verifyShopOwner(serviceClient, shopId, req.auth.userId);

      const staff = await listShopStaff(serviceClient, shopId, authAdmin);
      return res.json({ success: true, data: staff });
    }),
  );

  // Add a new staff member to a shop
  router.post(
    '/:shopId/staff',
    authenticateUser(authClient),
    staffInviteLimiter,
    validateStaffParams,
    validateBody(addStaffSchema),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId } = req.params;
      const userClient = resolveDbClient(req);

      const newStaff = await addShopStaff({
        userClient,
        serviceClient,
        authAdmin,
        shopId,
        ownerUserId: req.auth.userId,
        email: req.body.email,
        permissions: req.body.permissions,
        clientUrl,
      });

      return res.status(201).json({ success: true, data: newStaff });
    }),
  );

  // Update permissions of a staff member
  router.patch(
    '/:shopId/staff/:userId',
    authenticateUser(authClient),
    validateStaffParams,
    validateBody(updateStaffSchema),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId, userId: staffUserId } = req.params;
      const userClient = resolveDbClient(req);

      const updatedStaff = await updateShopStaff({
        userClient,
        serviceClient,
        authAdmin,
        shopId,
        ownerUserId: req.auth.userId,
        staffUserId,
        permissions: req.body.permissions,
      });

      return res.json({ success: true, data: updatedStaff });
    }),
  );

  // Remove a staff member from a shop
  router.delete(
    '/:shopId/staff/:userId',
    authenticateUser(authClient),
    validateStaffParams,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId, userId: staffUserId } = req.params;
      const userClient = resolveDbClient(req);

      await removeShopStaff({
        userClient,
        serviceClient,
        shopId,
        ownerUserId: req.auth.userId,
        staffUserId,
      });

      return res.json({ success: true, message: 'Staff member removed successfully' });
    }),
  );

  // --- SEC-07A Staff Invitation Endpoints ---

  // List invitations for a shop
  router.get(
    '/:shopId/invitations',
    authenticateUser(authClient),
    validateInvitationParams,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId } = req.params;
      const userClient = resolveDbClient(req);

      const invitations = await listShopInvitations({ userClient, shopId });
      return res.json({ success: true, data: invitations });
    }),
  );

  // Create an invitation for a shop
  router.post(
    '/:shopId/invitations',
    authenticateUser(authClient),
    staffInviteLimiter,
    validateInvitationParams,
    validateBody(createInvitationSchema),
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId } = req.params;
      const userClient = resolveDbClient(req);

      const invitation = await createShopInvitation({
        userClient,
        serviceClient,
        authAdmin,
        authClient,
        shopId,
        ownerUserId: req.auth.userId,
        email: req.body.email,
        permissions: req.body.permissions,
        clientUrl,
      });

      return res.status(201).json({ success: true, data: invitation });
    }),
  );

  // Revoke an invitation
  router.post(
    '/:shopId/invitations/:invitationId/revoke',
    authenticateUser(authClient),
    validateInvitationParams,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId, invitationId } = req.params;
      const userClient = resolveDbClient(req);

      const result = await revokeShopInvitation({
        userClient,
        shopId,
        invitationId,
      });

      return res.json({ success: true, data: result });
    }),
  );

  // Resend an invitation
  router.post(
    '/:shopId/invitations/:invitationId/resend',
    authenticateUser(authClient),
    staffInviteLimiter,
    validateInvitationParams,
    asyncHandler(async (req, res) => {
      if (!req.auth?.userId) {
        throw new ApiError(401, 'unauthorized', 'Authentication is required');
      }

      const { shopId, invitationId } = req.params;
      const userClient = resolveDbClient(req);

      const result = await resendShopInvitation({
        userClient,
        serviceClient,
        authAdmin,
        authClient,
        shopId,
        ownerUserId: req.auth.userId,
        invitationId,
        clientUrl,
      });

      return res.json({ success: true, data: result });
    }),
  );

  return router;
}
