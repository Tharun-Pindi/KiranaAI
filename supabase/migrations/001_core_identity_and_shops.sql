
-- Migration 001: Core Identity and Shops
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Creates:
--   profiles
--   shops
--   shop_members
--
-- Includes:
--   Auth profile creation
--   Shop creation RPC
--   Owner-only staff management
--   RLS policies
--   Restricted table and function privileges
--   Updated-at and owner-immutability triggers
--
-- IMPORTANT:
-- Run this migration once in the intended Supabase project.
-- Do not run against a database where these objects already exist.

-----------------------------------------------------------------
-- 1. Core tables
-----------------------------------------------------------------

-- 1.1 Profiles
CREATE TABLE public.profiles (
    id uuid PRIMARY KEY
        REFERENCES auth.users(id) ON DELETE CASCADE,

    full_name text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.2 Shops
CREATE TABLE public.shops (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    name text NOT NULL
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),

    owner_id uuid NOT NULL
        REFERENCES public.profiles(id) ON DELETE RESTRICT,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.3 Shop memberships
CREATE TABLE public.shop_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE CASCADE,

    user_id uuid NOT NULL
        REFERENCES public.profiles(id) ON DELETE CASCADE,

    role text NOT NULL
        CHECK (role IN ('owner', 'staff')),

    permissions jsonb NOT NULL DEFAULT '{}'::jsonb
        CONSTRAINT shop_members_permissions_object
        CHECK (jsonb_typeof(permissions) = 'object'),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT shop_members_shop_user_unique
        UNIQUE (shop_id, user_id)
);

-- The unique constraint above indexes (shop_id, user_id).
-- This additional index supports lookups by user_id.
CREATE INDEX idx_shop_members_user_id
    ON public.shop_members(user_id);

-----------------------------------------------------------------
-- 2. Updated-at trigger
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_shops_updated_at
    BEFORE UPDATE ON public.shops
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_shop_members_updated_at
    BEFORE UPDATE ON public.shop_members
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-----------------------------------------------------------------
-- 3. Automatic profile creation for new auth users
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        full_name,
        phone
    )
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'phone', '')
    );

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_auth_user_profile
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_auth_user();

-- Backfill profiles for existing auth users.
INSERT INTO public.profiles (id, full_name, phone)
SELECT
    u.id,
    COALESCE(u.raw_user_meta_data ->> 'full_name', ''),
    COALESCE(u.raw_user_meta_data ->> 'phone', '')
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

-----------------------------------------------------------------
-- 4. Prevent shop ownership changes
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_shop_owner_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Shop ownership cannot be changed';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_shops_owner_immutable
    BEFORE UPDATE ON public.shops
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_shop_owner_change();

-----------------------------------------------------------------
-- 5. Security helper functions
-----------------------------------------------------------------

-- Check whether the authenticated user owns the shop.
-- SECURITY DEFINER avoids recursive RLS evaluation.

CREATE OR REPLACE FUNCTION public.is_shop_owner(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.shops AS s
        WHERE s.id = p_shop_id
          AND s.owner_id = auth.uid()
    );
$$;

-- Check whether the authenticated user belongs to the shop.

CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = auth.uid()
    );
$$;

-----------------------------------------------------------------
-- 6. Secure shop creation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_shop(p_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id uuid := auth.uid();
    v_shop_id uuid;
    v_name text;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required to create a shop';
    END IF;

    IF p_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_name)) = 0 THEN
        RAISE EXCEPTION 'Shop name must not be empty';
    END IF;

    v_name := pg_catalog.btrim(p_name);

    IF pg_catalog.length(v_name) > 120 THEN
        RAISE EXCEPTION 'Shop name cannot exceed 120 characters';
    END IF;

    -- Both inserts execute atomically within this function call.
    INSERT INTO public.shops (name, owner_id)
    VALUES (v_name, v_user_id)
    RETURNING id INTO v_shop_id;

    INSERT INTO public.shop_members (
        shop_id,
        user_id,
        role,
        permissions
    )
    VALUES (
        v_shop_id,
        v_user_id,
        'owner',
        '{}'::jsonb
    );

    RETURN v_shop_id;
END;
$$;

-----------------------------------------------------------------
-- 7. Owner-only staff management
-----------------------------------------------------------------

-- Add staff.
CREATE OR REPLACE FUNCTION public.add_shop_staff(
    p_shop_id uuid,
    p_user_id uuid,
    p_permissions jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_shop_owner(p_shop_id) THEN
        RAISE EXCEPTION 'Only the shop owner can add staff';
    END IF;

    IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Invalid staff user';
    END IF;

    IF p_permissions IS NULL
       OR pg_catalog.jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Permissions must be a JSON object';
    END IF;

    INSERT INTO public.shop_members (
        shop_id,
        user_id,
        role,
        permissions
    )
    VALUES (
        p_shop_id,
        p_user_id,
        'staff',
        p_permissions
    )
    ON CONFLICT (shop_id, user_id) DO NOTHING;
END;
$$;

-- Update staff permissions.
CREATE OR REPLACE FUNCTION public.update_shop_staff(
    p_shop_id uuid,
    p_user_id uuid,
    p_permissions jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_shop_owner(p_shop_id) THEN
        RAISE EXCEPTION 'Only the shop owner can update staff permissions';
    END IF;

    IF p_permissions IS NULL
       OR pg_catalog.jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Permissions must be a JSON object';
    END IF;

    UPDATE public.shop_members
    SET permissions = p_permissions
    WHERE shop_id = p_shop_id
      AND user_id = p_user_id
      AND role = 'staff';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Staff membership not found';
    END IF;
END;
$$;

-- Remove staff without allowing owner removal.
CREATE OR REPLACE FUNCTION public.remove_shop_staff(
    p_shop_id uuid,
    p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_shop_owner(p_shop_id) THEN
        RAISE EXCEPTION 'Only the shop owner can remove staff';
    END IF;

    DELETE FROM public.shop_members
    WHERE shop_id = p_shop_id
      AND user_id = p_user_id
      AND role = 'staff';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Staff membership not found';
    END IF;
END;
$$;

-----------------------------------------------------------------
-- 8. Enable Row Level Security
-----------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_members ENABLE ROW LEVEL SECURITY;

-----------------------------------------------------------------
-- 9. RLS policies: profiles
-----------------------------------------------------------------

CREATE POLICY profiles_select_own
    ON public.profiles
    FOR SELECT
    USING (auth.uid() = id);

CREATE POLICY profiles_update_own
    ON public.profiles
    FOR UPDATE
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-----------------------------------------------------------------
-- 10. RLS policies: shops
-----------------------------------------------------------------

-- Owners and staff can read shops they belong to.
CREATE POLICY shops_select_member
    ON public.shops
    FOR SELECT
    USING (public.is_shop_member(id));

-- Only owners can update their shop.
CREATE POLICY shops_update_owner
    ON public.shops
    FOR UPDATE
    USING (public.is_shop_owner(id))
    WITH CHECK (public.is_shop_owner(id));

-- Shop INSERT and DELETE are not directly granted.
-- Shop creation must use public.create_shop().

-----------------------------------------------------------------
-- 11. RLS policies: shop memberships
-----------------------------------------------------------------

-- Owners can read all memberships in their shops.
CREATE POLICY shop_members_select_owner
    ON public.shop_members
    FOR SELECT
    USING (public.is_shop_owner(shop_id));

-- Members can read their own membership.
CREATE POLICY shop_members_select_self
    ON public.shop_members
    FOR SELECT
    USING (user_id = auth.uid());

-- No direct INSERT, UPDATE or DELETE policies.
-- Staff changes must use the owner-authorized RPC functions.

-----------------------------------------------------------------
-- 12. Table privilege restrictions
-----------------------------------------------------------------

-- Remove default privileges from untrusted roles.
REVOKE ALL PRIVILEGES ON TABLE public.profiles
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.shops
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.shop_members
    FROM PUBLIC, anon, authenticated;

-- Profiles: read own row through RLS, update permitted columns.
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone)
    ON TABLE public.profiles TO authenticated;

-- Shops: read through RLS, update name only.
GRANT SELECT ON TABLE public.shops TO authenticated;
GRANT UPDATE (name)
    ON TABLE public.shops TO authenticated;

-- Memberships: read through RLS only.
GRANT SELECT ON TABLE public.shop_members TO authenticated;

-----------------------------------------------------------------
-- 13. Function privilege restrictions
-----------------------------------------------------------------

-- Trigger functions: no direct execution grants.
REVOKE ALL ON FUNCTION public.set_updated_at()
    FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.handle_new_auth_user()
    FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.prevent_shop_owner_change()
    FROM PUBLIC, anon, authenticated;

-- Helper functions: authenticated users need these for RLS evaluation.
REVOKE ALL ON FUNCTION public.is_shop_owner(uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_shop_owner(uuid)
    TO authenticated;

REVOKE ALL ON FUNCTION public.is_shop_member(uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid)
    TO authenticated;

-- RPC functions: authenticated users only.
REVOKE ALL ON FUNCTION public.create_shop(text)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_shop(text)
    TO authenticated;

REVOKE ALL ON FUNCTION public.add_shop_staff(uuid, uuid, jsonb)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.add_shop_staff(uuid, uuid, jsonb)
    TO authenticated;

REVOKE ALL ON FUNCTION public.update_shop_staff(uuid, uuid, jsonb)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.update_shop_staff(uuid, uuid, jsonb)
    TO authenticated;

REVOKE ALL ON FUNCTION public.remove_shop_staff(uuid, uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.remove_shop_staff(uuid, uuid)
    TO authenticated;

-----------------------------------------------------------------
-- End of Migration 001
-----------------------------------------------------------------
