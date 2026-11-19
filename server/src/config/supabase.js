import { createClient } from '@supabase/supabase-js';

export function createSupabaseClients({
  supabaseUrl,
  supabaseAnonKey,
  supabaseServiceRoleKey,
}) {
  const authOptions = {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  };

  const authClient = createClient(
    supabaseUrl,
    supabaseAnonKey,
    authOptions,
  );

  const serviceClient = createClient(
    supabaseUrl,
    supabaseServiceRoleKey,
    authOptions,
  );

  // Create a Supabase client scoped to the authenticated user's JWT.
  // Database RLS policies will therefore apply to read operations.
  function getUserClient(accessToken) {
    if (!accessToken || typeof accessToken !== 'string') {
      throw new Error('A valid access token is required');
    }

    return createClient(supabaseUrl, supabaseAnonKey, {
      ...authOptions,
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  return {
    authClient,
    serviceClient,
    getUserClient,
  };
}