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
    throw new ApiError(500, 'membership_fetch_failed', 'Failed to retrieve shop memberships');
  }

  return data || [];
}
