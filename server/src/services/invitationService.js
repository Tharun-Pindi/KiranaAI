import crypto from 'node:crypto';
import { ApiError } from '../errors/ApiError.js';
import { findAuthUserByEmail } from './shopService.js';

export function maskEmail(email) {
  if (!email || typeof email !== 'string') return '';
  const trimmed = email.trim().toLowerCase();
  const parts = trimmed.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return trimmed;

  const [local, domain] = parts;
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export async function createShopInvitation({
  userClient,
  serviceClient,
  authAdmin,
  authClient,
  shopId,
  ownerUserId,
  email,
  permissions = {},
  clientUrl = 'http://localhost:5173',
}) {
  if (!email || typeof email !== 'string') {
    throw new ApiError(400, 'invalid_request', 'Staff email is required');
  }
  const normalizedEmail = email.trim().toLowerCase();

  // Generate cryptographically secure token
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Call create RPC with owner's authenticated userClient (never serviceClient)
  const { data: rpcData, error: rpcError } = await userClient.rpc('create_shop_invitation', {
    p_shop_id: shopId,
    p_email: normalizedEmail,
    p_token_hash: tokenHash,
    p_permissions: permissions,
    p_expires_in_hours: 168,
  });

  if (rpcError) {
    if (rpcError.message?.includes('Forbidden') || rpcError.code === '42501') {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can create invitations');
    }
    if (rpcError.message?.includes('already an active member') || rpcError.message?.includes('shop owner cannot be invited')) {
      throw new ApiError(409, 'conflict', rpcError.message || 'User is already an active member of this shop');
    }
    if (
      rpcError.message?.includes('already exists') ||
      rpcError.message?.includes('already pending') ||
      rpcError.code === '23505' ||
      rpcError.message?.includes('unique constraint')
    ) {
      throw new ApiError(409, 'conflict', 'An active pending invitation already exists for this email');
    }
    if (rpcError.message?.includes('Invalid permissions') || rpcError.code === '22023') {
      throw new ApiError(400, 'invalid_request', 'Invalid permissions schema');
    }
    throw new ApiError(500, 'invitation_create_failed', rpcError.message || 'Failed to create invitation');
  }

  const invitationId = rpcData?.invitation_id;
  const expiresAt = rpcData?.expires_at;

  // Dispatch email via Supabase Auth
  const redirectUrl = `${clientUrl}/accept-invitation?token=${rawToken}`;
  const admin = authAdmin || serviceClient?.auth?.admin;

  let dispatchError = null;
  try {
    let existingAuthUser = null;
    if (admin) {
      try {
        existingAuthUser = await findAuthUserByEmail(admin, normalizedEmail);
      } catch {
        // Proceed to attempt invite
      }
    }

    if (existingAuthUser) {
      // Existing user: send Magic Link OTP via Supabase Auth / Gmail SMTP
      const clientForAuth = authClient || userClient || serviceClient;
      const { error: otpError } = await clientForAuth.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          emailRedirectTo: redirectUrl,
          shouldCreateUser: false,
        },
      });
      if (otpError) {
        dispatchError = otpError;
      }
    } else {
      // New user: inviteUserByEmail
      if (!admin?.inviteUserByEmail) {
        throw new Error('Supabase Auth admin invitation service is unavailable');
      }
      const { error: inviteError } = await admin.inviteUserByEmail(normalizedEmail, {
        redirectTo: redirectUrl,
      });
      if (inviteError) {
        dispatchError = inviteError;
      }
    }
  } catch (err) {
    dispatchError = err;
  }

  // Compensation: If email dispatch fails, revoke the invitation immediately
  if (dispatchError) {
    try {
      await userClient.rpc('revoke_shop_invitation', {
        p_invitation_id: invitationId,
      });
    } catch {
      // Best-effort compensation
    }
    throw new ApiError(
      502,
      'email_dispatch_failed',
      'Failed to deliver invitation email. The invitation has been revoked. Please try again.',
    );
  }

  return {
    id: invitationId,
    shop_id: shopId,
    email: normalizedEmail,
    status: 'pending',
    expires_at: expiresAt,
  };
}

export async function resendShopInvitation({
  userClient,
  serviceClient,
  authAdmin,
  authClient,
  shopId,
  ownerUserId,
  invitationId,
  clientUrl = 'http://localhost:5173',
}) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Call resend RPC with owner's authenticated userClient
  const { data: rpcData, error: rpcError } = await userClient.rpc('resend_shop_invitation', {
    p_invitation_id: invitationId,
    p_new_token_hash: tokenHash,
    p_expires_in_hours: 168,
  });

  if (rpcError) {
    if (rpcError.message?.includes('Forbidden') || rpcError.code === '42501') {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can resend invitations');
    }
    if (rpcError.message?.includes('already been accepted')) {
      throw new ApiError(409, 'conflict', 'Cannot resend: invitation has already been accepted');
    }
    if (rpcError.message?.includes('revoked invitation')) {
      throw new ApiError(400, 'invalid_request', 'Cannot resend a revoked invitation: please create a new invitation');
    }
    if (rpcError.code === 'P0002') {
      throw new ApiError(404, 'invitation_not_found', 'Invitation was not found');
    }
    throw new ApiError(500, 'invitation_resend_failed', rpcError.message || 'Failed to resend invitation');
  }

  const email = rpcData?.email;
  const expiresAt = rpcData?.expires_at;
  const redirectUrl = `${clientUrl}/accept-invitation?token=${rawToken}`;
  const admin = authAdmin || serviceClient?.auth?.admin;

  let dispatchError = null;
  try {
    let existingAuthUser = null;
    if (admin) {
      try {
        existingAuthUser = await findAuthUserByEmail(admin, email);
      } catch {
        // Continue
      }
    }

    if (existingAuthUser) {
      const clientForAuth = authClient || userClient || serviceClient;
      const { error: otpError } = await clientForAuth.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: redirectUrl,
          shouldCreateUser: false,
        },
      });
      if (otpError) {
        dispatchError = otpError;
      }
    } else {
      if (!admin?.inviteUserByEmail) {
        throw new Error('Supabase Auth admin invitation service is unavailable');
      }
      const { error: inviteError } = await admin.inviteUserByEmail(email, {
        redirectTo: redirectUrl,
      });
      if (inviteError) {
        dispatchError = inviteError;
      }
    }
  } catch (err) {
    dispatchError = err;
  }

  // Compensation: condition on exact tokenHash to avoid race conditions
  if (dispatchError) {
    try {
      await userClient.rpc('compensate_resend_failure', {
        p_invitation_id: invitationId,
        p_failed_token_hash: tokenHash,
      });
    } catch {
      // Best-effort compensation
    }
    throw new ApiError(
      502,
      'email_dispatch_failed',
      'Failed to deliver invitation email. The invitation has been revoked. Please try again.',
    );
  }

  return {
    id: invitationId,
    shop_id: shopId,
    email,
    status: 'pending',
    expires_at: expiresAt,
  };
}

export async function listShopInvitations({ userClient, shopId }) {
  const { data, error } = await userClient.rpc('list_shop_invitations', {
    p_shop_id: shopId,
  });

  if (error) {
    if (error.message?.includes('Forbidden') || error.code === '42501') {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can view invitations');
    }
    throw new ApiError(500, 'invitation_list_failed', error.message || 'Failed to list invitations');
  }

  return data || [];
}

export async function revokeShopInvitation({ userClient, shopId, invitationId }) {
  const { data, error } = await userClient.rpc('revoke_shop_invitation', {
    p_invitation_id: invitationId,
  });

  if (error) {
    if (error.message?.includes('Forbidden') || error.code === '42501') {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can revoke invitations');
    }
    if (error.code === 'P0002') {
      throw new ApiError(404, 'invitation_not_found', 'Invitation was not found');
    }
    if (error.code === '22023') {
      throw new ApiError(400, 'invalid_request', error.message || 'Cannot revoke invitation in current state');
    }
    throw new ApiError(500, 'invitation_revoke_failed', error.message || 'Failed to revoke invitation');
  }

  return {
    id: invitationId,
    status: 'revoked',
  };
}

export async function verifyInvitationToken({ serviceClient, token }) {
  if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token.trim())) {
    return {
      valid: false,
      code: 'invitation_invalid',
      message: 'Invalid invitation token format',
    };
  }

  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

  const { data, error } = await serviceClient
    .from('shop_invitations')
    .select('id, shop_id, email, status, expires_at, shops(name)')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (error || !data) {
    return {
      valid: false,
      code: 'invitation_invalid',
      message: 'Invitation not found or invalid',
    };
  }

  if (data.status === 'revoked') {
    return { valid: false, code: 'invitation_revoked', message: 'This invitation has been revoked' };
  }
  if (data.status === 'accepted') {
    return { valid: false, code: 'invitation_already_accepted', message: 'This invitation has already been accepted' };
  }
  if (data.status === 'expired' || new Date(data.expires_at).getTime() <= Date.now()) {
    return { valid: false, code: 'invitation_expired', message: 'This invitation has expired' };
  }
  if (data.status !== 'pending') {
    return { valid: false, code: 'invitation_invalid', message: 'Invalid invitation state' };
  }

  return {
    valid: true,
    shopName: data.shops?.name || 'Kirana Store',
    invitedEmailMasked: maskEmail(data.email),
    expiresAt: data.expires_at,
  };
}

export async function acceptShopInvitation({ userClient, token }) {
  if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token.trim())) {
    throw new ApiError(400, 'invitation_invalid', 'Invalid invitation token format');
  }

  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

  // Call accept RPC with invitee's userClient
  const { data: rpcData, error: rpcError } = await userClient.rpc('accept_shop_invitation', {
    p_token_hash: tokenHash,
  });

  if (rpcError) {
    if (rpcError.code === '42501' || rpcError.message?.includes('Unauthorized')) {
      throw new ApiError(401, 'unauthorized', 'Authentication is required to accept invitation');
    }
    throw new ApiError(500, 'invitation_accept_failed', rpcError.message || 'Failed to accept invitation');
  }

  if (rpcData?.success === false) {
    const code = rpcData.code || 'invitation_failed';
    const message = rpcData.message || 'Unable to accept invitation';

    switch (code) {
      case 'email_mismatch':
        throw new ApiError(403, 'email_mismatch', message);
      case 'email_unconfirmed':
        throw new ApiError(403, 'email_unconfirmed', message);
      case 'already_member':
        throw new ApiError(409, 'already_member', message);
      case 'already_owner':
        throw new ApiError(409, 'already_owner', message);
      case 'invitation_already_accepted':
        throw new ApiError(409, 'invitation_already_accepted', message);
      case 'invitation_expired':
        throw new ApiError(410, 'invitation_expired', message);
      case 'invitation_revoked':
        throw new ApiError(410, 'invitation_revoked', message);
      default:
        throw new ApiError(400, code, message);
    }
  }

  return {
    shop_id: rpcData?.shop_id,
    role: rpcData?.role || 'staff',
  };
}
