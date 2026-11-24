import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

const ownerId = '1c1444fc-c664-49dc-8d81-112a6e455c7b';
const otherUserId = '8a2399fc-b124-49dc-9e81-442a6e455c99';
const staffUserId = '3d4567fc-c664-49dc-8d81-992a6e455c11';
const inviteeUserId = '7e8901fc-c664-49dc-8d81-112a6e455c33';
const shopId = 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4';

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function createTestApp({
  authenticatedUserId = ownerId,
  authenticatedUserEmail = 'owner@kirana.store',
  authenticatedUserConfirmed = true,
  customInvitations = [],
  customMembers = [],
  customUsers = [],
  inviteUserByEmailError = null,
  signInWithOtpError = null,
} = {}) {
  const invitations = [...customInvitations];
  const members = customMembers.length > 0 ? [...customMembers] : [
    {
      id: 'mem-1',
      shop_id: shopId,
      user_id: ownerId,
      role: 'owner',
      permissions: {},
      created_at: new Date().toISOString(),
    },
    {
      id: 'mem-staff-1',
      shop_id: shopId,
      user_id: staffUserId,
      role: 'staff',
      permissions: { inventory: { view: true } },
      created_at: new Date().toISOString(),
    },
  ];

  const authUsers = customUsers.length > 0 ? [...customUsers] : [
    { id: ownerId, email: 'owner@kirana.store', email_confirmed_at: '2026-01-01T00:00:00.000Z' },
    { id: staffUserId, email: 'staff@kirana.store', email_confirmed_at: '2026-01-01T00:00:00.000Z' },
    { id: otherUserId, email: 'other@kirana.store', email_confirmed_at: '2026-01-01T00:00:00.000Z' },
    { id: inviteeUserId, email: 'existing-invitee@kirana.store', email_confirmed_at: '2026-01-01T00:00:00.000Z' },
  ];

  const authClient = {
    auth: {
      getUser: vi.fn(async (token) => {
        if (token === 'invalid-token' || !token) {
          return { data: { user: null }, error: new Error('Invalid token') };
        }
        return {
          data: {
            user: {
              id: authenticatedUserId,
              email: authenticatedUserEmail,
              email_confirmed_at: authenticatedUserConfirmed
                ? '2026-01-01T00:00:00.000Z'
                : null,
            },
          },
          error: null,
        };
      }),
      signInWithOtp: vi.fn(async ({ email, options }) => {
        if (signInWithOtpError) {
          return { data: null, error: signInWithOtpError };
        }
        return { data: { email, options }, error: null };
      }),
      admin: {
        listUsers: vi.fn(async ({ page = 1, perPage = 50 } = {}) => {
          return {
            data: {
              users: authUsers,
              nextPage: null,
            },
            error: null,
          };
        }),
        getUserById: vi.fn(async (id) => {
          const found = authUsers.find((u) => u.id === id);
          return { data: found ? { user: found } : null, error: found ? null : new Error('User not found') };
        }),
        inviteUserByEmail: vi.fn(async (email, options) => {
          if (inviteUserByEmailError) {
            return { data: null, error: inviteUserByEmailError };
          }
          const invited = { id: `usr-${Date.now()}`, email };
          authUsers.push(invited);
          return { data: { user: invited, options }, error: null };
        }),
      },
    },
  };

  const userClient = {
    rpc: vi.fn(async (funcName, args) => {
      if (funcName === 'create_shop_invitation') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Forbidden: only shop owner can create invitations', code: '42501' } };
        }
        const existingActive = members.find(
          (m) => m.shop_id === args.p_shop_id && m.user_id === staffUserId
        );
        if (args.p_email === 'staff@kirana.store' && existingActive) {
          return { data: null, error: { message: 'This user is already an active member of this shop', code: 'P0001' } };
        }
        if (args.p_email === 'owner@kirana.store') {
          return { data: null, error: { message: 'The shop owner cannot be invited as staff', code: 'P0001' } };
        }
        const existingPending = invitations.find(
          (i) => i.shop_id === args.p_shop_id && i.email === args.p_email && i.status === 'pending'
        );
        if (existingPending) {
          return { data: null, error: { message: 'An active pending invitation already exists for this email address', code: 'P0001' } };
        }

        const newInv = {
          id: `inv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          shop_id: args.p_shop_id,
          email: args.p_email,
          token_hash: args.p_token_hash,
          permissions: args.p_permissions || {},
          status: 'pending',
          expires_at: new Date(Date.now() + (args.p_expires_in_hours || 168) * 3600000).toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          invited_by: authenticatedUserId,
        };
        invitations.push(newInv);
        return {
          data: {
            invitation_id: newInv.id,
            shop_id: newInv.shop_id,
            email: newInv.email,
            expires_at: newInv.expires_at,
          },
          error: null,
        };
      }

      if (funcName === 'list_shop_invitations') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Forbidden: only shop owner can list invitations', code: '42501' } };
        }
        const list = invitations
          .filter((i) => i.shop_id === args.p_shop_id)
          .map(({ token_hash: _th, ...rest }) => rest);
        return { data: list, error: null };
      }

      if (funcName === 'resend_shop_invitation') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Forbidden: only shop owner can resend invitations', code: '42501' } };
        }
        const found = invitations.find((i) => i.id === args.p_invitation_id);
        if (!found) {
          return { data: null, error: { message: 'Invitation not found', code: 'P0002' } };
        }
        if (found.status === 'accepted') {
          return { data: null, error: { message: 'Cannot resend: invitation has already been accepted', code: '22023' } };
        }
        if (found.status === 'revoked') {
          return { data: null, error: { message: 'Cannot resend a revoked invitation: please create a new invitation', code: '22023' } };
        }

        found.token_hash = args.p_new_token_hash;
        found.expires_at = new Date(Date.now() + (args.p_expires_in_hours || 168) * 3600000).toISOString();
        found.updated_at = new Date().toISOString();
        return {
          data: {
            success: true,
            invitation_id: found.id,
            email: found.email,
            shop_id: found.shop_id,
            expires_at: found.expires_at,
          },
          error: null,
        };
      }

      if (funcName === 'revoke_shop_invitation') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Forbidden: only shop owner can revoke invitations', code: '42501' } };
        }
        const found = invitations.find((i) => i.id === args.p_invitation_id);
        if (!found) {
          return { data: null, error: { message: 'Invitation not found', code: 'P0002' } };
        }
        if (found.status !== 'pending') {
          return { data: null, error: { message: `Cannot revoke invitation: current status is ${found.status}`, code: '22023' } };
        }
        found.status = 'revoked';
        found.updated_at = new Date().toISOString();
        return { data: { success: true, invitation_id: found.id, status: 'revoked' }, error: null };
      }

      if (funcName === 'compensate_resend_failure') {
        if (authenticatedUserId !== ownerId) {
          return { data: null, error: { message: 'Forbidden: not authorized to compensate invitation', code: '42501' } };
        }
        const found = invitations.find(
          (i) => i.id === args.p_invitation_id && i.token_hash === args.p_failed_token_hash && i.status === 'pending'
        );
        if (found) {
          found.status = 'revoked';
          found.updated_at = new Date().toISOString();
          return { data: { success: true, invitation_id: found.id, compensated: true }, error: null };
        }
        return { data: { success: true, invitation_id: args.p_invitation_id, compensated: false }, error: null };
      }

      if (funcName === 'accept_shop_invitation') {
        const found = invitations.find((i) => i.token_hash === args.p_token_hash);
        if (!found) {
          return { data: { success: false, code: 'invitation_invalid', message: 'Invitation not found or invalid' }, error: null };
        }
        if (found.status === 'revoked') {
          return { data: { success: false, code: 'invitation_revoked', message: 'This invitation has been revoked' }, error: null };
        }
        if (new Date(found.expires_at) < new Date() || found.status === 'expired') {
          return { data: { success: false, code: 'invitation_expired', message: 'This invitation has expired' }, error: null };
        }
        if (found.status === 'accepted') {
          return { data: { success: false, code: 'invitation_already_accepted', message: 'This invitation has already been accepted' }, error: null };
        }

        // Check caller email
        if (authenticatedUserEmail.toLowerCase() !== found.email.toLowerCase()) {
          return { data: { success: false, code: 'email_mismatch', message: 'Authenticated user email does not match invitation recipient' }, error: null };
        }
        if (!authenticatedUserConfirmed) {
          return { data: { success: false, code: 'email_unconfirmed', message: 'Please confirm your email address before accepting the invitation' }, error: null };
        }

        // Check if caller is already member or owner
        const alreadyMember = members.find(
          (m) => m.shop_id === found.shop_id && m.user_id === authenticatedUserId
        );
        if (alreadyMember) {
          found.status = 'revoked';
          return {
            data: {
              success: false,
              code: alreadyMember.role === 'owner' ? 'already_owner' : 'already_member',
              message: 'User is already a member of this shop',
            },
            error: null,
          };
        }

        // Accept and add member
        found.status = 'accepted';
        found.accepted_at = new Date().toISOString();
        const newMember = {
          id: `mem-${Date.now()}`,
          shop_id: found.shop_id,
          user_id: authenticatedUserId,
          role: 'staff',
          permissions: found.permissions,
          created_at: new Date().toISOString(),
        };
        members.push(newMember);

        return {
          data: {
            success: true,
            code: 'accepted',
            invitation_id: found.id,
            shop_id: found.shop_id,
            role: 'staff',
            permissions: found.permissions,
          },
          error: null,
        };
      }

      return { data: null, error: new Error(`Unknown RPC ${funcName}`) };
    }),
  };

  const serviceClient = {
    auth: authClient.auth,
    from: vi.fn((tableName) => {
      const filters = [];
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((col, val) => {
          filters.push({ col, val });
          return query;
        }),
        maybeSingle: vi.fn(async () => {
          if (tableName === 'shop_invitations') {
            const item = invitations.find((i) => filters.every((f) => i[f.col] === f.val));
            if (!item) return { data: null, error: null };
            return {
              data: {
                ...item,
                shops: { name: 'Kirana Store' },
              },
              error: null,
            };
          }
          if (tableName === 'shops') {
            return { data: { id: shopId, name: 'Kirana Store', owner_id: ownerId }, error: null };
          }
          return { data: null, error: null };
        }),
        single: vi.fn(async () => {
          if (tableName === 'shop_invitations') {
            const item = invitations.find((i) => filters.every((f) => i[f.col] === f.val));
            if (!item) return { data: null, error: { message: 'Invitation not found' } };
            return {
              data: {
                ...item,
                shops: { name: 'Kirana Store' },
              },
              error: null,
            };
          }
          if (tableName === 'shops') {
            return { data: { id: shopId, name: 'Kirana Store', owner_id: ownerId }, error: null };
          }
          return { data: null, error: { message: `${tableName} not found` } };
        }),
      };
      return query;
    }),
  };

  const getUserClient = vi.fn((token) => (token === 'invalid-token' ? null : userClient));

  const app = createApp({
    authClient,
    serviceClient,
    clientUrl: 'http://localhost:5173',
    supabaseUrl: 'https://test.supabase.co',
    supabaseAnonKey: 'test-anon-key',
    getUserClient,
    rateLimitConfig: { enabled: false },
  });

  return {
    app,
    authClient,
    serviceClient,
    userClient,
    invitations,
    members,
    authUsers,
  };
}

describe('SEC-07A Staff Invitation Consent Workflow', () => {
  describe('POST /api/v1/shops/:shopId/invitations (Create Invitation)', () => {
    it('creates an invitation for a new user and sends Supabase invite email with raw token', async () => {
      const { app, authClient, userClient } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'newperson@example.com',
          permissions: {
            inventory: { view: true, receive: true },
            sales: { create: true },
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.email).toBe('newperson@example.com');
      expect(res.body.data.status).toBe('pending');
      // Crucial: token_hash is NEVER exposed in the response
      expect(res.body.data.token_hash).toBeUndefined();

      // RPC call verified
      expect(userClient.rpc).toHaveBeenCalledWith('create_shop_invitation', expect.objectContaining({
        p_shop_id: shopId,
        p_email: 'newperson@example.com',
        p_permissions: {
          inventory: { view: true, receive: true },
          sales: { create: true },
        },
      }));

      // Supabase admin.inviteUserByEmail called with redirect to accept page with raw token
      expect(authClient.auth.admin.inviteUserByEmail).toHaveBeenCalledTimes(1);
      const [calledEmail, calledOptions] = authClient.auth.admin.inviteUserByEmail.mock.calls[0];
      expect(calledEmail).toBe('newperson@example.com');
      expect(calledOptions.redirectTo).toMatch(/^http:\/\/localhost:5173\/accept-invitation\?token=[a-f0-9]{64}$/);
    });

    it('creates an invitation for an existing registered user and sends OTP magic link with raw token', async () => {
      const { app, authClient } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'existing-invitee@kirana.store',
          permissions: {
            products: { manage: true },
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.email).toBe('existing-invitee@kirana.store');
      expect(res.body.data.token_hash).toBeUndefined();

      // For existing user, signInWithOtp is dispatched
      expect(authClient.auth.signInWithOtp).toHaveBeenCalledTimes(1);
      const [otpArgs] = authClient.auth.signInWithOtp.mock.calls[0];
      expect(otpArgs.email).toBe('existing-invitee@kirana.store');
      expect(otpArgs.options.emailRedirectTo).toMatch(/^http:\/\/localhost:5173\/accept-invitation\?token=[a-f0-9]{64}$/);
      expect(otpArgs.options.shouldCreateUser).toBe(false);
    });

    it('rejects invitation creation with 400 when email is invalid or missing', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'not-an-email',
          permissions: { inventory: { view: true } },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('rejects invitation creation with 400 when permissions contain invalid keys or non-boolean values', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'valid@example.com',
          permissions: {
            inventory: { view: 'yes' }, // non-boolean
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);

      const res2 = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'valid@example.com',
          permissions: {
            invalidModule: { manage: true }, // invalid module
          },
        });

      expect(res2.status).toBe(400);
      expect(res2.body.success).toBe(false);
    });

    it('rejects invitation with 403 when caller is not the shop owner', async () => {
      const { app } = createTestApp({ authenticatedUserId: otherUserId });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'staff@example.com',
          permissions: {},
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('rejects invitation creation with 401 when request is unauthenticated', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .send({
          email: 'staff@example.com',
          permissions: {},
        });

      expect(res.status).toBe(401);
    });

    it('returns 409 when invitee is already an active member of the shop', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'staff@kirana.store',
          permissions: { inventory: { view: true } },
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('conflict');
    });

    it('returns 409 when inviting the shop owner', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'owner@kirana.store',
          permissions: {},
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('conflict');
    });

    it('automatically revokes invitation and returns 502 if email dispatch fails', async () => {
      const { app, userClient, invitations } = createTestApp({
        inviteUserByEmailError: new Error('SMTP connection timed out'),
      });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token')
        .send({
          email: 'unreachable@example.com',
          permissions: { sales: { view: true } },
        });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('email_dispatch_failed');

      // Verifies automatic rollback / compensation
      expect(userClient.rpc).toHaveBeenCalledWith('revoke_shop_invitation', expect.objectContaining({
        p_invitation_id: expect.any(String),
      }));

      // Invitation in DB was marked revoked
      const inv = invitations.find((i) => i.email === 'unreachable@example.com');
      expect(inv?.status).toBe('revoked');
    });
  });

  describe('GET /api/v1/shops/:shopId/invitations (List Invitations)', () => {
    it('returns list of invitations for the shop without exposing token_hash', async () => {
      const initialInvitations = [
        {
          id: 'inv-1',
          shop_id: shopId,
          email: 'invited1@example.com',
          token_hash: 'a'.repeat(64),
          status: 'pending',
          permissions: { inventory: { view: true } },
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
        {
          id: 'inv-2',
          shop_id: shopId,
          email: 'invited2@example.com',
          token_hash: 'b'.repeat(64),
          status: 'accepted',
          permissions: { sales: { create: true } },
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
      ];

      const { app } = createTestApp({ customInvitations: initialInvitations });

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);

      // Verify token_hash is strictly absent
      res.body.data.forEach((inv) => {
        expect(inv.token_hash).toBeUndefined();
      });
    });

    it('rejects listing invitations with 403 for non-owners', async () => {
      const { app } = createTestApp({ authenticatedUserId: otherUserId });

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/invitations`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(403);
    });
  });

  describe('POST /api/v1/shops/:shopId/invitations/:id/resend (Resend Invitation)', () => {
    it('resends a pending invitation with a freshly rotated token hash and dispatches email', async () => {
      const initialInvitations = [
        {
          id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01',
          shop_id: shopId,
          email: 'resend-target@example.com',
          token_hash: 'oldhash'.padEnd(64, '0'),
          status: 'pending',
          permissions: {},
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
      ];

      const { app, authClient, userClient, invitations } = createTestApp({
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations/d1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01/resend`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token_hash).toBeUndefined();

      expect(userClient.rpc).toHaveBeenCalledWith('resend_shop_invitation', expect.objectContaining({
        p_invitation_id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01',
        p_new_token_hash: expect.any(String),
      }));

      // Hash was rotated
      const inv = invitations.find((i) => i.id === 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01');
      expect(inv.token_hash).not.toBe('oldhash'.padEnd(64, '0'));

      // Email was dispatched
      expect(authClient.auth.admin.inviteUserByEmail).toHaveBeenCalledTimes(1);
    });

    it('compensates failed resend with compensate_resend_failure using specific failed token hash', async () => {
      const initialInvitations = [
        {
          id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c02',
          shop_id: shopId,
          email: 'resend-fail@example.com',
          token_hash: 'oldhash'.padEnd(64, '0'),
          status: 'pending',
          permissions: {},
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
      ];

      const { app, userClient, invitations } = createTestApp({
        customInvitations: initialInvitations,
        inviteUserByEmailError: new Error('Failed to send resend email'),
      });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations/d1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c02/resend`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('email_dispatch_failed');

      expect(userClient.rpc).toHaveBeenCalledWith('compensate_resend_failure', expect.objectContaining({
        p_invitation_id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c02',
        p_failed_token_hash: expect.any(String),
      }));

      const inv = invitations.find((i) => i.id === 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c02');
      expect(inv.status).toBe('revoked');
    });

    it('stale resend compensation does not revoke a newer active invitation when token hash has changed', async () => {
      const staleHash = 'stalehash'.padEnd(64, '0');
      const newerHash = 'newerhash'.padEnd(64, '0');
      const initialInvitations = [
        {
          id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c99',
          shop_id: shopId,
          email: 'stale-test@example.com',
          token_hash: newerHash, // Already updated by a subsequent resend
          status: 'pending',
          permissions: {},
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
      ];

      const { userClient, invitations } = createTestApp({
        customInvitations: initialInvitations,
      });

      // Attempt stale compensation with the older failed hash
      const { data } = await userClient.rpc('compensate_resend_failure', {
        p_invitation_id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c99',
        p_failed_token_hash: staleHash,
      });

      expect(data.success).toBe(true);
      expect(data.compensated).toBe(false);

      // The invitation remains active with the newer token hash!
      const inv = invitations.find((i) => i.id === 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c99');
      expect(inv.status).toBe('pending');
      expect(inv.token_hash).toBe(newerHash);
    });

    it('rejects compensate_resend_failure if caller is not the shop owner', async () => {
      const { userClient } = createTestApp({
        authenticatedUserId: otherUserId,
      });

      const { data, error } = await userClient.rpc('compensate_resend_failure', {
        p_invitation_id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c01',
        p_failed_token_hash: 'somehash'.padEnd(64, '0'),
      });

      expect(data).toBeNull();
      expect(error.code).toBe('42501');
    });
  });

  describe('POST /api/v1/shops/:shopId/invitations/:id/revoke (Revoke Invitation)', () => {
    it('allows owner to revoke a pending invitation', async () => {
      const initialInvitations = [
        {
          id: 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c03',
          shop_id: shopId,
          email: 'revoke-target@example.com',
          token_hash: 'hash123'.padEnd(64, '0'),
          status: 'pending',
          permissions: {},
          expires_at: '2026-03-01T12:00:00.000Z',
          created_at: '2026-02-01T12:00:00.000Z',
        },
      ];

      const { app, invitations } = createTestApp({ customInvitations: initialInvitations });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/invitations/d1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c03/revoke`)
        .set('Authorization', 'Bearer verified-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const inv = invitations.find((i) => i.id === 'd1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c03');
      expect(inv.status).toBe('revoked');
    });
  });

  describe('POST /api/v1/invitations/verify (Verify Invitation Token)', () => {
    it('returns invitation details and masked email with Cache-Control: no-store', async () => {
      const rawToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-verify-1',
          shop_id: shopId,
          email: 'john.doe@company.com',
          token_hash: tokenHash,
          status: 'pending',
          permissions: { inventory: { view: true } },
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app } = createTestApp({ customInvitations: initialInvitations });

      const res = await request(app)
        .post('/api/v1/invitations/verify')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.body.success).toBe(true);
      expect(res.body.data.valid).toBe(true);
      expect(res.body.data.shopName).toBe('Kirana Store');
      expect(res.body.data.invitedEmailMasked).toBe('j***e@company.com');
      // Sensitive token_hash, internal user IDs, and permissions are NOT leaked in verify
      expect(res.body.data.token_hash).toBeUndefined();
      expect(res.body.data.id).toBeUndefined();
      expect(res.body.data.shop_id).toBeUndefined();
      expect(res.body.data.email).toBeUndefined();
      expect(res.body.data.invited_by).toBeUndefined();
      expect(res.body.data.permissions).toBeUndefined();
    });

    it('returns 400 when token is malformed', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/api/v1/invitations/verify')
        .send({ token: 'nonexistent-token' });

      expect(res.status).toBe(400); // fails regex validation
    });

    it('returns valid: false when token is expired or revoked', async () => {
      const rawToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-verify-expired',
          shop_id: shopId,
          email: 'expired@company.com',
          token_hash: tokenHash,
          status: 'expired',
          permissions: {},
          expires_at: new Date(Date.now() - 1000).toISOString(),
          created_at: new Date(Date.now() - 86400000).toISOString(),
        },
      ];

      const { app } = createTestApp({ customInvitations: initialInvitations });

      const res = await request(app)
        .post('/api/v1/invitations/verify')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(false);
      expect(res.body.data.code).toBe('invitation_expired');
    });
  });

  describe('POST /api/v1/invitations/accept (Accept Invitation)', () => {
    it('accepts invitation, creates shop membership, and returns 200 with Cache-Control: no-store', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-accept-1',
          shop_id: shopId,
          email: 'newworker@kirana.store',
          token_hash: tokenHash,
          status: 'pending',
          permissions: {
            inventory: { view: true, receive: true },
            sales: { create: true },
          },
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const newWorkerId = 'worker-1111-2222-3333-444455556666';
      const { app, members, invitations } = createTestApp({
        authenticatedUserId: newWorkerId,
        authenticatedUserEmail: 'newworker@kirana.store',
        authenticatedUserConfirmed: true,
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer invitee-token')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.body.success).toBe(true);
      expect(res.body.data.shop_id).toBe(shopId);
      expect(res.body.data.role).toBe('staff');

      // Status transitioned to accepted
      const inv = invitations.find((i) => i.id === 'inv-accept-1');
      expect(inv.status).toBe('accepted');

      // Member row exists
      const createdMember = members.find((m) => m.user_id === newWorkerId);
      expect(createdMember).toBeDefined();
      expect(createdMember.role).toBe('staff');
    });

    it('rejects with 403 when authenticated user email does not match invitation email', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-mismatch',
          shop_id: shopId,
          email: 'target@kirana.store',
          token_hash: tokenHash,
          status: 'pending',
          permissions: {},
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app } = createTestApp({
        authenticatedUserId: 'attacker-id',
        authenticatedUserEmail: 'attacker@kirana.store',
        authenticatedUserConfirmed: true,
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer verified-token')
        .send({ token: rawToken });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('email_mismatch');
    });

    it('rejects with 403 when authenticated user email is not confirmed', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-unconfirmed',
          shop_id: shopId,
          email: 'unconfirmed@kirana.store',
          token_hash: tokenHash,
          status: 'pending',
          permissions: {},
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app } = createTestApp({
        authenticatedUserId: 'unconfirmed-id',
        authenticatedUserEmail: 'unconfirmed@kirana.store',
        authenticatedUserConfirmed: false,
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer verified-token')
        .send({ token: rawToken });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('email_unconfirmed');
    });

    it('rejects with 409 when user is already a member of the shop without altering permissions', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-already-member',
          shop_id: shopId,
          email: 'staff@kirana.store',
          token_hash: tokenHash,
          status: 'pending',
          permissions: { sales: { create: true } },
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app, members } = createTestApp({
        authenticatedUserId: staffUserId,
        authenticatedUserEmail: 'staff@kirana.store',
        authenticatedUserConfirmed: true,
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer verified-token')
        .send({ token: rawToken });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('already_member');

      // Member permissions preserved without alteration
      const member = members.find((m) => m.user_id === staffUserId);
      expect(member.permissions).toEqual({ inventory: { view: true } });
    });

    it('rejects with 410 when token is expired or already revoked', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-revoked',
          shop_id: shopId,
          email: 'worker@kirana.store',
          token_hash: tokenHash,
          status: 'revoked',
          permissions: {},
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app } = createTestApp({
        authenticatedUserId: 'worker-id',
        authenticatedUserEmail: 'worker@kirana.store',
        authenticatedUserConfirmed: true,
        customInvitations: initialInvitations,
      });

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer verified-token')
        .send({ token: rawToken });

      expect(res.status).toBe(410);
      expect(res.body.error.code).toBe('invitation_revoked');
    });

    it('rejects double acceptance and prevents duplicate memberships', async () => {
      const rawToken = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const tokenHash = hashToken(rawToken);

      const initialInvitations = [
        {
          id: 'inv-already-accepted',
          shop_id: shopId,
          email: 'worker@kirana.store',
          token_hash: tokenHash,
          status: 'accepted',
          permissions: { inventory: { view: true } },
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ];

      const { app, members } = createTestApp({
        authenticatedUserId: 'worker-id',
        authenticatedUserEmail: 'worker@kirana.store',
        authenticatedUserConfirmed: true,
        customInvitations: initialInvitations,
      });

      const initialMemberCount = members.length;

      const res = await request(app)
        .post('/api/v1/invitations/accept')
        .set('Authorization', 'Bearer verified-token')
        .send({ token: rawToken });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('invitation_already_accepted');

      // Membership count unchanged; no duplicate created
      expect(members.length).toBe(initialMemberCount);
    });
  });
});
