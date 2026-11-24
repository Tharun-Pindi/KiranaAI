-- =====================================================================
-- Migration: 013_staff_invitations.sql
-- Description: SEC-07A Staff Invitation Consent Lifecycle & Hardened RPCs
-- =====================================================================

BEGIN;

-----------------------------------------------------------------
-- 1. Helper: validate_staff_permissions
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_staff_permissions(p_perms jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
    v_section text;
    v_sec_val jsonb;
    v_field text;
    v_val jsonb;
BEGIN
    IF p_perms IS NULL OR jsonb_typeof(p_perms) <> 'object' THEN
        RETURN FALSE;
    END IF;

    FOR v_section, v_sec_val IN SELECT * FROM jsonb_each(p_perms)
    LOOP
        IF v_section NOT IN ('products', 'inventory', 'sales', 'purchases', 'suppliers') THEN
            RETURN FALSE;
        END IF;

        IF jsonb_typeof(v_sec_val) <> 'object' THEN
            RETURN FALSE;
        END IF;

        FOR v_field, v_val IN SELECT * FROM jsonb_each(v_sec_val)
        LOOP
            IF jsonb_typeof(v_val) <> 'boolean' THEN
                RETURN FALSE;
            END IF;

            CASE v_section
                WHEN 'products' THEN
                    IF v_field NOT IN ('manage') THEN RETURN FALSE; END IF;
                WHEN 'inventory' THEN
                    IF v_field NOT IN ('view', 'receive', 'adjust', 'damage', 'reconcile') THEN RETURN FALSE; END IF;
                WHEN 'sales' THEN
                    IF v_field NOT IN ('view', 'create', 'return') THEN RETURN FALSE; END IF;
                WHEN 'purchases' THEN
                    IF v_field NOT IN ('view', 'create', 'return') THEN RETURN FALSE; END IF;
                WHEN 'suppliers' THEN
                    IF v_field NOT IN ('manage') THEN RETURN FALSE; END IF;
                ELSE
                    RETURN FALSE;
            END CASE;
        END LOOP;
    END LOOP;

    RETURN TRUE;
END;
$$;

-----------------------------------------------------------------
-- 2. Table: shop_invitations
-----------------------------------------------------------------

CREATE TABLE public.shop_invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    email text NOT NULL,
    token_hash text NOT NULL,
    permissions jsonb NOT NULL DEFAULT '{}'::jsonb
        CONSTRAINT shop_invitations_permissions_object CHECK (jsonb_typeof(permissions) = 'object'),
    status text NOT NULL DEFAULT 'pending'
        CONSTRAINT shop_invitations_status_check CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    expires_at timestamptz NOT NULL,
    invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    accepted_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

    CONSTRAINT shop_invitations_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT shop_invitations_token_hash_format CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT shop_invitations_email_format CHECK (
        char_length(btrim(email)) BETWEEN 3 AND 254
        AND email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
        AND email = lower(btrim(email))
    ),
    CONSTRAINT shop_invitations_lifecycle_consistency CHECK (
        (status = 'pending'  AND accepted_by IS NULL     AND accepted_at IS NULL     AND revoked_at IS NULL) OR
        (status = 'accepted' AND accepted_by IS NOT NULL AND accepted_at IS NOT NULL AND revoked_at IS NULL) OR
        (status = 'revoked'  AND accepted_by IS NULL     AND accepted_at IS NULL     AND revoked_at IS NOT NULL) OR
        (status = 'expired'  AND accepted_by IS NULL     AND accepted_at IS NULL     AND revoked_at IS NULL)
    )
);

CREATE INDEX idx_shop_invitations_shop_id ON public.shop_invitations(shop_id);
CREATE INDEX idx_shop_invitations_email ON public.shop_invitations(email);
CREATE INDEX idx_shop_invitations_status ON public.shop_invitations(status);

CREATE UNIQUE INDEX idx_shop_invitations_active_pending
    ON public.shop_invitations (shop_id, email)
    WHERE (status = 'pending');

CREATE TRIGGER trg_shop_invitations_updated_at
    BEFORE UPDATE ON public.shop_invitations
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-----------------------------------------------------------------
-- 3. Hardened RPC: create_shop_invitation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_shop_invitation(
    p_shop_id uuid,
    p_email text,
    p_token_hash text,
    p_permissions jsonb,
    p_expires_in_hours integer DEFAULT 168
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
    v_norm_email text;
    v_invitation_id uuid;
    v_expires_at timestamptz;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id AND owner_id = v_caller_id) THEN
        RAISE EXCEPTION 'Forbidden: only shop owner can create invitations' USING ERRCODE = '42501';
    END IF;

    v_norm_email := lower(btrim(p_email));
    IF v_norm_email IS NULL
       OR char_length(v_norm_email) < 3
       OR char_length(v_norm_email) > 254
       OR v_norm_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
        RAISE EXCEPTION 'Invalid email format' USING ERRCODE = '22023';
    END IF;

    IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
        RAISE EXCEPTION 'Invalid token hash format: must be 64 lowercase hex characters' USING ERRCODE = '22023';
    END IF;

    IF p_expires_in_hours IS NULL OR p_expires_in_hours < 1 OR p_expires_in_hours > 336 THEN
        RAISE EXCEPTION 'Expiration out of bounds: must be between 1 and 336 hours' USING ERRCODE = '22023';
    END IF;

    IF NOT public.validate_staff_permissions(COALESCE(p_permissions, '{}'::jsonb)) THEN
        RAISE EXCEPTION 'Invalid permissions schema' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.shop_members sm
        JOIN auth.users u ON sm.user_id = u.id
        WHERE sm.shop_id = p_shop_id AND lower(btrim(u.email)) = v_norm_email
    ) THEN
        RAISE EXCEPTION 'User is already an active member of this shop' USING ERRCODE = '23505';
    END IF;

    -- Eagerly expire stale pending records
    UPDATE public.shop_invitations
    SET status = 'expired'
    WHERE shop_id = p_shop_id
      AND email = v_norm_email
      AND status = 'pending'
      AND expires_at <= pg_catalog.now();

    IF EXISTS (
        SELECT 1 FROM public.shop_invitations
        WHERE shop_id = p_shop_id
          AND email = v_norm_email
          AND status = 'pending'
          AND expires_at > pg_catalog.now()
    ) THEN
        RAISE EXCEPTION 'An active pending invitation already exists for this email' USING ERRCODE = '23505';
    END IF;

    v_expires_at := pg_catalog.now() + (p_expires_in_hours || ' hours')::interval;

    INSERT INTO public.shop_invitations (
        shop_id, email, token_hash, permissions, status, expires_at, invited_by
    ) VALUES (
        p_shop_id, v_norm_email, p_token_hash, COALESCE(p_permissions, '{}'::jsonb), 'pending', v_expires_at, v_caller_id
    ) RETURNING id INTO v_invitation_id;

    RETURN jsonb_build_object(
        'success', true,
        'invitation_id', v_invitation_id,
        'expires_at', v_expires_at
    );
END;
$$;

-----------------------------------------------------------------
-- 4. Hardened RPC: accept_shop_invitation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.accept_shop_invitation(
    p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
    v_caller_email text;
    v_email_confirmed_at timestamptz;
    v_norm_caller_email text;
    v_inv_id uuid;
    v_shop_id uuid;
    v_inv_email text;
    v_permissions jsonb;
    v_status text;
    v_expires_at timestamptz;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    SELECT email, email_confirmed_at
    INTO v_caller_email, v_email_confirmed_at
    FROM auth.users
    WHERE id = v_caller_id;

    IF v_caller_email IS NULL THEN
        RAISE EXCEPTION 'User profile not found in auth identity store' USING ERRCODE = '28000';
    END IF;

    IF v_email_confirmed_at IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'email_unconfirmed',
            'message', 'Please confirm your email address before accepting the invitation.'
        );
    END IF;

    IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'invitation_invalid',
            'message', 'Invalid invitation token format.'
        );
    END IF;

    -- Lock invitation row
    SELECT id, shop_id, email, permissions, status, expires_at
    INTO v_inv_id, v_shop_id, v_inv_email, v_permissions, v_status, v_expires_at
    FROM public.shop_invitations
    WHERE token_hash = p_token_hash
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'invitation_invalid',
            'message', 'Invitation not found or invalid.'
        );
    END IF;

    IF v_status = 'revoked' THEN
        RETURN jsonb_build_object('success', false, 'code', 'invitation_revoked', 'message', 'This invitation has been revoked by the store owner.');
    ELSIF v_status = 'accepted' THEN
        RETURN jsonb_build_object('success', false, 'code', 'invitation_already_accepted', 'message', 'This invitation has already been accepted.');
    ELSIF v_status = 'expired' THEN
        RETURN jsonb_build_object('success', false, 'code', 'invitation_expired', 'message', 'This invitation has expired.');
    ELSIF v_status <> 'pending' THEN
        RETURN jsonb_build_object('success', false, 'code', 'invitation_invalid', 'message', 'Invalid invitation state.');
    END IF;

    -- Expired check with committable transition
    IF v_expires_at <= pg_catalog.now() THEN
        UPDATE public.shop_invitations SET status = 'expired' WHERE id = v_inv_id;
        RETURN jsonb_build_object('success', false, 'code', 'invitation_expired', 'message', 'This invitation has expired.');
    END IF;

    -- Verify authenticated email matches invitation
    v_norm_caller_email := lower(btrim(v_caller_email));
    IF v_norm_caller_email <> v_inv_email THEN
        RETURN jsonb_build_object('success', false, 'code', 'email_mismatch', 'message', 'This invitation was issued to a different email address.');
    END IF;

    -- Check if caller is already the shop owner
    IF EXISTS (SELECT 1 FROM public.shops WHERE id = v_shop_id AND owner_id = v_caller_id) THEN
        UPDATE public.shop_invitations
        SET status = 'revoked', revoked_at = pg_catalog.now()
        WHERE id = v_inv_id;

        RETURN jsonb_build_object(
            'success', false,
            'code', 'already_owner',
            'message', 'Shop owners cannot accept staff invitations for their own shop.'
        );
    END IF;

    -- Check if caller is already an active member (Prevent overwriting existing permissions/role)
    IF EXISTS (SELECT 1 FROM public.shop_members WHERE shop_id = v_shop_id AND user_id = v_caller_id) THEN
        UPDATE public.shop_invitations
        SET status = 'revoked', revoked_at = pg_catalog.now()
        WHERE id = v_inv_id;

        RETURN jsonb_build_object(
            'success', false,
            'code', 'already_member',
            'message', 'You are already an active member of this shop. Existing permissions remain unchanged.'
        );
    END IF;

    -- Ensure public profile exists
    INSERT INTO public.profiles (id) VALUES (v_caller_id) ON CONFLICT (id) DO NOTHING;

    -- Create new active staff membership
    INSERT INTO public.shop_members (
        shop_id, user_id, role, permissions
    ) VALUES (
        v_shop_id, v_caller_id, 'staff', v_permissions
    );

    -- Transition invitation to accepted
    UPDATE public.shop_invitations
    SET status = 'accepted', accepted_by = v_caller_id, accepted_at = pg_catalog.now()
    WHERE id = v_inv_id;

    RETURN jsonb_build_object(
        'success', true,
        'shop_id', v_shop_id,
        'role', 'staff'
    );
END;
$$;

-----------------------------------------------------------------
-- 5. Hardened RPC: revoke_shop_invitation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.revoke_shop_invitation(
    p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
    v_status text;
    v_owner_id uuid;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    SELECT i.status, s.owner_id
    INTO v_status, v_owner_id
    FROM public.shop_invitations i
    JOIN public.shops s ON i.shop_id = s.id
    WHERE i.id = p_invitation_id
    FOR UPDATE OF i;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_owner_id <> v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: only shop owner can revoke invitations' USING ERRCODE = '42501';
    END IF;

    IF v_status <> 'pending' THEN
        RAISE EXCEPTION 'Cannot revoke invitation: current status is %', v_status USING ERRCODE = '22023';
    END IF;

    UPDATE public.shop_invitations
    SET status = 'revoked', revoked_at = pg_catalog.now()
    WHERE id = p_invitation_id;

    RETURN jsonb_build_object('success', true, 'invitation_id', p_invitation_id, 'status', 'revoked');
END;
$$;

-----------------------------------------------------------------
-- 6. Hardened RPC: resend_shop_invitation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resend_shop_invitation(
    p_invitation_id uuid,
    p_new_token_hash text,
    p_expires_in_hours integer DEFAULT 168
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
    v_status text;
    v_email text;
    v_shop_id uuid;
    v_owner_id uuid;
    v_expires_at timestamptz;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    IF p_new_token_hash IS NULL OR p_new_token_hash !~ '^[a-f0-9]{64}$' THEN
        RAISE EXCEPTION 'Invalid token hash format: must be 64 lowercase hex characters' USING ERRCODE = '22023';
    END IF;

    IF p_expires_in_hours IS NULL OR p_expires_in_hours < 1 OR p_expires_in_hours > 336 THEN
        RAISE EXCEPTION 'Expiration out of bounds: must be between 1 and 336 hours' USING ERRCODE = '22023';
    END IF;

    SELECT i.status, i.email, i.shop_id, s.owner_id
    INTO v_status, v_email, v_shop_id, v_owner_id
    FROM public.shop_invitations i
    JOIN public.shops s ON i.shop_id = s.id
    WHERE i.id = p_invitation_id
    FOR UPDATE OF i;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_owner_id <> v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: only shop owner can resend invitations' USING ERRCODE = '42501';
    END IF;

    IF v_status = 'accepted' THEN
        RAISE EXCEPTION 'Cannot resend: invitation has already been accepted' USING ERRCODE = '22023';
    END IF;

    IF v_status = 'revoked' THEN
        RAISE EXCEPTION 'Cannot resend a revoked invitation: please create a new invitation' USING ERRCODE = '22023';
    END IF;

    v_expires_at := pg_catalog.now() + (p_expires_in_hours || ' hours')::interval;

    UPDATE public.shop_invitations
    SET token_hash = p_new_token_hash, expires_at = v_expires_at, status = 'pending'
    WHERE id = p_invitation_id;

    RETURN jsonb_build_object(
        'success', true,
        'invitation_id', p_invitation_id,
        'email', v_email,
        'shop_id', v_shop_id,
        'expires_at', v_expires_at
    );
END;
$$;

-----------------------------------------------------------------
-- 7. Hardened RPC: compensate_resend_failure
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compensate_resend_failure(
    p_invitation_id uuid,
    p_failed_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
    v_owner_id uuid;
    v_updated boolean := false;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    SELECT s.owner_id INTO v_owner_id
    FROM public.shop_invitations i
    JOIN public.shops s ON i.shop_id = s.id
    WHERE i.id = p_invitation_id;

    IF NOT FOUND OR v_owner_id <> v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: not authorized to compensate invitation' USING ERRCODE = '42501';
    END IF;

    -- Compensate only if the token hash matches the failed dispatch
    UPDATE public.shop_invitations
    SET status = 'revoked', revoked_at = pg_catalog.now()
    WHERE id = p_invitation_id
      AND token_hash = p_failed_token_hash
      AND status = 'pending';

    IF FOUND THEN
        v_updated := true;
    END IF;

    RETURN jsonb_build_object('success', true, 'invitation_id', p_invitation_id, 'compensated', v_updated);
END;
$$;

-----------------------------------------------------------------
-- 8. Hardened RPC: list_shop_invitations
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_shop_invitations(p_shop_id uuid)
RETURNS TABLE (
    id uuid,
    shop_id uuid,
    email text,
    permissions jsonb,
    status text,
    expires_at timestamptz,
    invited_by uuid,
    accepted_by uuid,
    accepted_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz,
    updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_id uuid;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authenticated session required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.shops WHERE shops.id = p_shop_id AND shops.owner_id = v_caller_id) THEN
        RAISE EXCEPTION 'Forbidden: only shop owner can view invitations' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        si.id, si.shop_id, si.email, si.permissions, si.status, si.expires_at,
        si.invited_by, si.accepted_by, si.accepted_at, si.revoked_at, si.created_at, si.updated_at
    FROM public.shop_invitations si
    WHERE si.shop_id = p_shop_id
    ORDER BY si.created_at DESC;
END;
$$;

-----------------------------------------------------------------
-- 9. Function Ownership and Privileges
-----------------------------------------------------------------

-- Explicit function ownership to postgres
ALTER FUNCTION public.validate_staff_permissions(jsonb) OWNER TO postgres;
ALTER FUNCTION public.create_shop_invitation(uuid, text, text, jsonb, integer) OWNER TO postgres;
ALTER FUNCTION public.accept_shop_invitation(text) OWNER TO postgres;
ALTER FUNCTION public.revoke_shop_invitation(uuid) OWNER TO postgres;
ALTER FUNCTION public.resend_shop_invitation(uuid, text, integer) OWNER TO postgres;
ALTER FUNCTION public.compensate_resend_failure(uuid, text) OWNER TO postgres;
ALTER FUNCTION public.list_shop_invitations(uuid) OWNER TO postgres;

-- Revoke all table access
ALTER TABLE public.shop_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_invitations FROM PUBLIC, anon, authenticated;

-- Revoke execute from PUBLIC, anon, authenticated on all routines
REVOKE ALL ON FUNCTION public.validate_staff_permissions(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_shop_invitation(uuid, text, text, jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_shop_invitation(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_shop_invitation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resend_shop_invitation(uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compensate_resend_failure(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_shop_invitations(uuid) FROM PUBLIC, anon, authenticated;

-- Minimal grants to authenticated for user-facing RPCs
GRANT EXECUTE ON FUNCTION public.create_shop_invitation(uuid, text, text, jsonb, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_shop_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_shop_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resend_shop_invitation(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compensate_resend_failure(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_shop_invitations(uuid) TO authenticated;

COMMIT;

-----------------------------------------------------------------
-- Privilege Verification Queries (Read-only static verification)
-----------------------------------------------------------------
-- 1. Verify validate_staff_permissions has no EXECUTE grants for PUBLIC, anon, or authenticated:
--    SELECT grantee, privilege_type
--    FROM information_schema.routine_privileges
--    WHERE routine_schema = 'public' AND routine_name = 'validate_staff_permissions';
--    -- Expected: Only postgres/service_role
--
-- 2. Verify anon has NO EXECUTE on any invitation routine:
--    SELECT routine_name, grantee, privilege_type
--    FROM information_schema.routine_privileges
--    WHERE routine_schema = 'public'
--      AND routine_name IN (
--        'create_shop_invitation', 'accept_shop_invitation', 'revoke_shop_invitation',
--        'resend_shop_invitation', 'compensate_resend_failure', 'list_shop_invitations',
--        'validate_staff_permissions'
--      )
--      AND grantee IN ('anon', 'PUBLIC');
--    -- Expected: 0 rows
--
-- 3. Verify public.shop_invitations has NO direct table grants for authenticated or anon:
--    SELECT grantee, privilege_type
--    FROM information_schema.table_privileges
--    WHERE table_schema = 'public' AND table_name = 'shop_invitations'
--      AND grantee IN ('authenticated', 'anon', 'PUBLIC');
--    -- Expected: 0 rows

