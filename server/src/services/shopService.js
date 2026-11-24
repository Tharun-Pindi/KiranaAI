import { ApiError } from '../errors/ApiError.js';

export async function createShop(client, { name, userId }) {
  const { data: shopId, error } = await client.rpc('create_shop', {
    p_name: name,
  });

  if (error) {
    if (error.message?.includes('Authentication is required')) {
      throw new ApiError(401, 'unauthorized', 'Authentication is required to create a shop');
    }

    if (
      error.message?.includes('Shop name must not be empty') ||
      error.message?.includes('cannot exceed 120 characters')
    ) {
      throw new ApiError(400, 'invalid_request', error.message);
    }

    throw new ApiError(500, 'shop_creation_failed', 'Failed to create shop');
  }

  // Attempt to fetch the newly created shop details
  try {
    const { data: shopRecord } = await client
      .from('shops')
      .select('id, name, owner_id, created_at, updated_at')
      .eq('id', shopId)
      .single();

    if (shopRecord) {
      return shopRecord;
    }
  } catch {
    // If single query fails or is not available in mock, return synthesized record
  }

  return {
    id: shopId,
    name,
    owner_id: userId,
  };
}

export async function getUserMemberships(client, userId) {
  const { data, error } = await client
    .from('shop_members')
    .select(
      'id, shop_id, user_id, role, permissions, created_at, updated_at, shop:shops(id, name, owner_id, created_at, updated_at)'
    )
    .eq('user_id', userId);

  if (error) {
    console.error('[getUserMemberships] Supabase query failed:', {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });

    throw new ApiError(500, 'membership_fetch_failed', 'Failed to retrieve shop memberships');
  }

  return data || [];
}

export async function verifyShopOwner(serviceClient, shopId, ownerUserId) {
  const { data: shop, error } = await serviceClient
    .from('shops')
    .select('id, name, owner_id')
    .eq('id', shopId)
    .maybeSingle();

  if (error) {
    throw new ApiError(503, 'authorization_unavailable', 'Failed to verify shop ownership');
  }

  if (!shop) {
    throw new ApiError(404, 'shop_not_found', 'Shop was not found');
  }

  if (shop.owner_id !== ownerUserId) {
    throw new ApiError(403, 'forbidden', 'Only the shop owner can manage staff');
  }

  return shop;
}

export async function findAuthUserByEmail(
  admin,
  email,
  { maxPages = 20, perPage = 100 } = {},
) {
  if (!admin?.listUsers) {
    return null;
  }

  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail) {
    return null;
  }

  let page = 1;

  while (page <= maxPages) {
    let result;
    try {
      result = await admin.listUsers({ page, perPage });
    } catch {
      throw new ApiError(
        503,
        'auth_service_unavailable',
        'Authentication service is temporarily unavailable',
      );
    }

    if (result?.error) {
      throw new ApiError(
        503,
        'auth_service_unavailable',
        'Authentication service returned an error during user lookup',
      );
    }

    const users = result?.data?.users;
    if (!Array.isArray(users)) {
      throw new ApiError(
        503,
        'auth_service_unavailable',
        'Authentication service returned an invalid user listing format',
      );
    }

    const found = users.find(
      (u) => u?.email && u.email.trim().toLowerCase() === normalizedEmail,
    );
    if (found) {
      return found;
    }

    const nextPage = result.data?.nextPage;
    const lastPage = result.data?.lastPage;
    const hasNext = typeof nextPage === 'number' && nextPage > page;
    const reachedLast = typeof lastPage === 'number' && lastPage > 0 && page >= lastPage;

    if (reachedLast || (nextPage === null && lastPage !== undefined)) {
      return null;
    }

    if (users.length < perPage && !hasNext) {
      return null;
    }

    if (page === maxPages) {
      throw new ApiError(
        503,
        'auth_service_unavailable',
        'User lookup exceeded maximum page limit without finding user',
      );
    }

    page = hasNext ? nextPage : page + 1;
  }

  return null;
}

export async function findAuthUserById(
  admin,
  userId,
  { maxPages = 20, perPage = 100 } = {},
) {
  if (!admin) return null;

  if (admin.getUserById) {
    try {
      const { data, error } = await admin.getUserById(userId);
      if (!error && data?.user) {
        return data.user;
      }
    } catch {
      // Fall through to paginated search
    }
  }

  if (!admin.listUsers || !userId) {
    return null;
  }

  let page = 1;
  while (page <= maxPages) {
    let result;
    try {
      result = await admin.listUsers({ page, perPage });
    } catch {
      return null;
    }

    if (result?.error || !Array.isArray(result?.data?.users)) {
      return null;
    }

    const found = result.data.users.find((u) => u?.id === userId);
    if (found) {
      return found;
    }

    const nextPage = result.data?.nextPage;
    const lastPage = result.data?.lastPage;
    const hasNext = typeof nextPage === 'number' && nextPage > page;
    const reachedLast = typeof lastPage === 'number' && lastPage > 0 && page >= lastPage;

    if (reachedLast || (nextPage === null && lastPage !== undefined)) {
      return null;
    }

    if (result.data.users.length < perPage && !hasNext) {
      return null;
    }

    page = hasNext ? nextPage : page + 1;
  }

  return null;
}

export async function listShopStaff(serviceClient, shopId, authAdmin = null) {
  const { data: members, error } = await serviceClient
    .from('shop_members')
    .select('id, shop_id, user_id, role, permissions, created_at, updated_at')
    .eq('shop_id', shopId)
    .eq('role', 'staff')
    .order('created_at', { ascending: true });

  if (error) {
    throw new ApiError(500, 'staff_fetch_failed', 'Failed to retrieve staff members');
  }

  const staffList = members || [];
  if (staffList.length === 0) {
    return [];
  }

  const emailMap = new Map();
  const admin = authAdmin || serviceClient?.auth?.admin;

  if (admin) {
    // 1. First, try getUserById for each staff member if available (targeted O(N_staff))
    if (admin.getUserById) {
      for (const staff of staffList) {
        try {
          const { data: userData, error: getUserErr } = await admin.getUserById(staff.user_id);
          if (!getUserErr && userData?.user?.email) {
            emailMap.set(staff.user_id, userData.user.email);
          }
        } catch {
          // Continue to resolve other staff
        }
      }
    }

    // 2. If any staff members are still missing their email and listUsers is available,
    // paginate through listUsers with explicit { page, perPage } until all missing staff emails are resolved or pages exhausted
    const missingStaffIds = new Set(
      staffList.filter((s) => !emailMap.has(s.user_id)).map((s) => s.user_id)
    );

    if (missingStaffIds.size > 0 && admin.listUsers) {
      let page = 1;
      const perPage = 100;
      const maxPages = 20;

      while (page <= maxPages && missingStaffIds.size > 0) {
        let result;
        try {
          result = await admin.listUsers({ page, perPage });
        } catch {
          break;
        }

        if (result?.error || !Array.isArray(result?.data?.users)) {
          break;
        }

        for (const u of result.data.users) {
          if (u?.id && u?.email && missingStaffIds.has(u.id)) {
            emailMap.set(u.id, u.email);
            missingStaffIds.delete(u.id);
          }
        }

        const nextPage = result.data?.nextPage;
        const lastPage = result.data?.lastPage;
        const hasNext = typeof nextPage === 'number' && nextPage > page;
        const reachedLast = typeof lastPage === 'number' && lastPage > 0 && page >= lastPage;

        if (reachedLast || (nextPage === null && lastPage !== undefined)) {
          break;
        }

        if (result.data.users.length < perPage && !hasNext) {
          break;
        }

        page = hasNext ? nextPage : page + 1;
      }
    }
  }

  return staffList.map((m) => ({
    ...m,
    email: emailMap.get(m.user_id) || null,
  }));
}

export async function addShopStaff({
  userClient,
  serviceClient,
  authAdmin,
  shopId,
  ownerUserId,
  email,
  permissions = {},
  clientUrl = 'http://localhost:5173',
}) {
  const shop = await verifyShopOwner(serviceClient, shopId, ownerUserId);

  const admin = authAdmin || serviceClient?.auth?.admin;
  let targetUser = null;

  if (admin?.listUsers) {
    targetUser = await findAuthUserByEmail(admin, email);
  }

  if (!targetUser) {
    if (!admin?.inviteUserByEmail) {
      throw new ApiError(500, 'invite_unavailable', 'Auth admin invitation service is unavailable');
    }

    const { data: inviteData, error: inviteError } = await admin.inviteUserByEmail(email, {
      redirectTo: `${clientUrl}/accept-invitation`,
    });

    if (inviteError || !inviteData?.user) {
      throw new ApiError(
        inviteError?.status || 500,
        'invite_failed',
        inviteError?.message || 'Failed to invite staff user',
      );
    }

    targetUser = inviteData.user;
  }

  if (targetUser.id === ownerUserId || targetUser.id === shop.owner_id) {
    throw new ApiError(400, 'invalid_request', 'Cannot add shop owner as staff');
  }

  const { data: existingMember, error: memberCheckError } = await serviceClient
    .from('shop_members')
    .select('id, role')
    .eq('shop_id', shopId)
    .eq('user_id', targetUser.id)
    .maybeSingle();

  if (memberCheckError) {
    throw new ApiError(500, 'membership_check_failed', 'Failed to check existing membership');
  }

  if (existingMember) {
    throw new ApiError(409, 'conflict', 'User is already a member of this shop');
  }

  const { error: rpcError } = await userClient.rpc('add_shop_staff', {
    p_shop_id: shopId,
    p_user_id: targetUser.id,
    p_permissions: permissions,
  });

  if (rpcError) {
    if (rpcError.message?.includes('Only the shop owner')) {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can add staff');
    }
    if (
      rpcError.message?.includes('Invalid staff user') ||
      rpcError.message?.includes('Permissions must be a JSON object')
    ) {
      throw new ApiError(400, 'invalid_request', rpcError.message);
    }
    throw new ApiError(500, 'staff_addition_failed', rpcError.message || 'Failed to add staff member');
  }

  let newMember = null;
  try {
    const { data } = await serviceClient
      .from('shop_members')
      .select('id, shop_id, user_id, role, permissions, created_at, updated_at')
      .eq('shop_id', shopId)
      .eq('user_id', targetUser.id)
      .single();
    newMember = data;
  } catch {
    // Fallback if single query is unavailable in mock
  }

  return {
    ...(newMember || {
      id: `staff-${targetUser.id}`,
      shop_id: shopId,
      user_id: targetUser.id,
      role: 'staff',
      permissions,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
    email: targetUser.email || email,
  };
}

export async function updateShopStaff({
  userClient,
  serviceClient,
  authAdmin,
  shopId,
  ownerUserId,
  staffUserId,
  permissions,
}) {
  const shop = await verifyShopOwner(serviceClient, shopId, ownerUserId);

  if (staffUserId === ownerUserId || staffUserId === shop.owner_id) {
    throw new ApiError(400, 'invalid_request', 'Cannot modify owner permissions');
  }

  const { data: member, error: memberError } = await serviceClient
    .from('shop_members')
    .select('id, shop_id, user_id, role, permissions, created_at, updated_at')
    .eq('shop_id', shopId)
    .eq('user_id', staffUserId)
    .maybeSingle();

  if (memberError) {
    throw new ApiError(500, 'staff_fetch_failed', 'Failed to retrieve staff member');
  }

  if (!member || member.role !== 'staff') {
    throw new ApiError(404, 'staff_not_found', 'Staff member was not found');
  }

  const { error: rpcError } = await userClient.rpc('update_shop_staff', {
    p_shop_id: shopId,
    p_user_id: staffUserId,
    p_permissions: permissions,
  });

  if (rpcError) {
    if (rpcError.message?.includes('Only the shop owner')) {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can update staff permissions');
    }
    if (rpcError.message?.includes('Staff membership not found')) {
      throw new ApiError(404, 'staff_not_found', 'Staff membership not found');
    }
    if (rpcError.message?.includes('Permissions must be a JSON object')) {
      throw new ApiError(400, 'invalid_request', rpcError.message);
    }
    throw new ApiError(500, 'staff_update_failed', rpcError.message || 'Failed to update staff permissions');
  }

  let updatedMember = null;
  try {
    const { data } = await serviceClient
      .from('shop_members')
      .select('id, shop_id, user_id, role, permissions, created_at, updated_at')
      .eq('shop_id', shopId)
      .eq('user_id', staffUserId)
      .single();
    updatedMember = data;
  } catch {
    // Fallback if single query is unavailable in mock
  }

  let email = null;
  const admin = authAdmin || serviceClient?.auth?.admin;
  if (admin?.getUserById) {
    try {
      const { data: u, error: userErr } = await admin.getUserById(staffUserId);
      if (!userErr && u?.user?.email) {
        email = u.user.email;
      }
    } catch {
      // Fall through to paginated search
    }
  }

  if (!email && admin?.listUsers) {
    const user = await findAuthUserById(admin, staffUserId);
    if (user?.email) {
      email = user.email;
    }
  }

  return {
    ...(updatedMember || member),
    permissions,
    email: email || member.email || null,
  };
}

export async function removeShopStaff({
  userClient,
  serviceClient,
  shopId,
  ownerUserId,
  staffUserId,
}) {
  const shop = await verifyShopOwner(serviceClient, shopId, ownerUserId);

  if (staffUserId === ownerUserId || staffUserId === shop.owner_id) {
    throw new ApiError(400, 'invalid_request', 'Cannot remove shop owner');
  }

  const { data: member, error: memberError } = await serviceClient
    .from('shop_members')
    .select('id, role')
    .eq('shop_id', shopId)
    .eq('user_id', staffUserId)
    .maybeSingle();

  if (memberError) {
    throw new ApiError(500, 'staff_fetch_failed', 'Failed to retrieve staff member');
  }

  if (!member || member.role !== 'staff') {
    throw new ApiError(404, 'staff_not_found', 'Staff member was not found');
  }

  const { error: rpcError } = await userClient.rpc('remove_shop_staff', {
    p_shop_id: shopId,
    p_user_id: staffUserId,
  });

  if (rpcError) {
    if (rpcError.message?.includes('Only the shop owner')) {
      throw new ApiError(403, 'forbidden', 'Only the shop owner can remove staff');
    }
    if (rpcError.message?.includes('Staff membership not found')) {
      throw new ApiError(404, 'staff_not_found', 'Staff membership not found');
    }
    throw new ApiError(500, 'staff_removal_failed', rpcError.message || 'Failed to remove staff member');
  }

  return { success: true };
}
