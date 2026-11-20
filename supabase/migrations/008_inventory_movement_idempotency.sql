-- Migration 008: Inventory Movement Idempotency
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Run once, after Migration 007.
--
-- Objective:
--   Implements server-side idempotency for direct inventory movements so that
--   network retries, timeouts, and repeated submissions cannot accidentally
--   apply stock adjustments more than once.
--
-- Design & Invariants:
--   1. Strict UUID-v4 validation on idempotency keys.
--   2. Dedicated private ledger table: public.inventory_movement_idempotency.
--      RLS enabled with no client policies; direct table privileges revoked from
--      PUBLIC, anon, authenticated, and service_role.
--   3. Unique constraint on (shop_id, actor_user_id, lower(idempotency_key)).
--   4. SHA-256 fingerprint generated over all 13 core movement parameters.
--   5. Transaction-scoped advisory lock via 64-bit hashtextextended serializes
--      concurrent requests with identical (shop, actor, key).
--   6. Full authorization (actor check, shop lock, active staff permission mapping,
--      and product-shop ownership) is performed BEFORE ledger lookup so that
--      revoked permissions prevent replay.
--   7. Stored and initial execution results preserve exact emission order (FEFO)
--      using WITH ORDINALITY and outermost ORDER BY r.ord.
--   8. Mismatched fingerprint on same key raises dedicated SQLSTATE P1001.
--   9. Malformed or missing idempotency key raises dedicated SQLSTATE P1002.
--  10. Wrapper is SECURITY DEFINER with SET search_path = '' and is executable
--      only by service_role.

-----------------------------------------------------------------
-- 1. Idempotency ledger table
-----------------------------------------------------------------

CREATE TABLE public.inventory_movement_idempotency (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id          uuid        NOT NULL
        REFERENCES public.shops(id) ON DELETE RESTRICT,

    actor_user_id    uuid        NOT NULL,

    idempotency_key  text        NOT NULL,

    fingerprint      text        NOT NULL,

    response_json    jsonb       NOT NULL,

    created_at       timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT inventory_movement_idempotency_key_not_empty
        CHECK (char_length(btrim(idempotency_key)) > 0),

    CONSTRAINT inventory_movement_idempotency_key_max_length
        CHECK (char_length(idempotency_key) <= 120),

    CONSTRAINT inventory_movement_idempotency_key_uuid_v4
        CHECK (idempotency_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);

COMMENT ON TABLE public.inventory_movement_idempotency IS
    'Idempotency ledger for direct inventory movements. Stores request fingerprints and serialized responses to return original results upon retry without duplicating stock changes.';

-----------------------------------------------------------------
-- 2. Unique index
-----------------------------------------------------------------

CREATE UNIQUE INDEX idx_idem_shop_actor_key
    ON public.inventory_movement_idempotency (shop_id, actor_user_id, lower(idempotency_key));

-----------------------------------------------------------------
-- 3. Row Level Security & Table Privileges
-----------------------------------------------------------------

ALTER TABLE public.inventory_movement_idempotency ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.inventory_movement_idempotency
    FROM PUBLIC, anon, authenticated, service_role;

-----------------------------------------------------------------
-- 4. Idempotent stock movement RPC wrapper
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.apply_stock_movement_idempotent(
    p_shop_id            uuid,
    p_product_id         uuid,
    p_movement_type      text,
    p_quantity_change    numeric,
    p_actor_user_id      uuid,
    p_product_batch_id   uuid,
    p_batch_reference    text,
    p_manufactured_on    date,
    p_expires_on         date,
    p_unit_cost          numeric,
    p_reference_type     text,
    p_reference_id       uuid,
    p_reason             text,
    p_idempotency_key    text
)
RETURNS SETOF public.stock_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    -- Authorization
    v_authenticated_user_id  uuid;
    v_shop_owner_id          uuid;
    v_is_owner               boolean;
    v_staff_permissions      jsonb;
    v_permission_path        text[];
    v_permission_granted     boolean;

    -- Idempotency
    v_computed_fingerprint   text;
    v_stored_fingerprint     text;
    v_stored_response        jsonb;

    -- Result capture
    v_result_json            jsonb;
BEGIN

    -- ==============================================================
    -- 0. Basic null and format guards
    -- ==============================================================

    IF p_shop_id IS NULL
       OR p_product_id IS NULL
       OR p_actor_user_id IS NULL THEN
        RAISE EXCEPTION 'shop_id, product_id and actor_user_id are required';
    END IF;

    IF p_idempotency_key IS NULL
       OR pg_catalog.btrim(p_idempotency_key) = ''
       OR pg_catalog.length(p_idempotency_key) > 120 THEN
        RAISE EXCEPTION 'idempotency_key must be a non-empty string of at most 120 characters'
            USING ERRCODE = 'P1002';
    END IF;

    IF p_idempotency_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'idempotency_key must be a lowercase UUID v4'
            USING ERRCODE = 'P1002';
    END IF;

    -- ==============================================================
    -- 1. Authorization — always performed, even on replay
    --
    --    Identical to the checks in apply_stock_movement (migration 003).
    --    A replay that arrives after a permission revocation must fail here.
    -- ==============================================================

    -- 1a. If a user JWT is present, actor must match.
    v_authenticated_user_id := auth.uid();
    IF v_authenticated_user_id IS NOT NULL
       AND v_authenticated_user_id <> p_actor_user_id THEN
        RAISE EXCEPTION 'Actor does not match the authenticated user';
    END IF;

    -- 1b. Lock and verify the shop. Uses shops.id (the actual PK).
    SELECT s.owner_id
      INTO v_shop_owner_id
      FROM public.shops AS s
     WHERE s.id = p_shop_id
       FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shop does not exist';
    END IF;

    v_is_owner := (v_shop_owner_id = p_actor_user_id);

    -- 1c. If not the owner, verify active staff membership and permission.
    IF NOT v_is_owner THEN
        -- A staff membership is active while its row exists; the current schema
        -- has no separate active/status column. Lock it while checking access.
        SELECT sm.permissions
          INTO v_staff_permissions
          FROM public.shop_members AS sm
         WHERE sm.shop_id = p_shop_id
           AND sm.user_id = p_actor_user_id
           AND sm.role    = 'staff'
           FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Actor is neither the shop owner nor active staff';
        END IF;

        -- Exact permission paths from migration 003 lines 384–391.
        v_permission_path := CASE p_movement_type
            WHEN 'stock_received'       THEN ARRAY['inventory', 'receive']::text[]
            WHEN 'sale_deduction'       THEN ARRAY['sales',     'create' ]::text[]
            WHEN 'manual_adjustment'    THEN ARRAY['inventory', 'adjust' ]::text[]
            WHEN 'damaged_stock'        THEN ARRAY['inventory', 'damage' ]::text[]
            WHEN 'customer_return'      THEN ARRAY['sales',     'return' ]::text[]
            WHEN 'supplier_return'      THEN ARRAY['purchases', 'return' ]::text[]
            WHEN 'stock_reconciliation' THEN ARRAY['inventory', 'reconcile']::text[]
            ELSE NULL
        END;

        -- Exact JSONB boolean check from migration 003.
        v_permission_granted := COALESCE(
            (v_staff_permissions #> v_permission_path) = 'true'::jsonb,
            false
        );

        IF NOT v_permission_granted THEN
            RAISE EXCEPTION 'Staff member lacks permission for this stock movement';
        END IF;
    END IF;

    -- 1d. Verify product belongs to this shop and lock its row.
    --     (Prevents cross-shop references; mirrors migration 003.)
    PERFORM 1
      FROM public.products AS p
     WHERE p.id      = p_product_id
       AND p.shop_id = p_shop_id
       FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product does not belong to the requested shop';
    END IF;

    -- ==============================================================
    -- 2. Compute fingerprint BEFORE looking up the ledger
    --    Uses canonical JSONB with all 13 original movement arguments.
    -- ==============================================================

    v_computed_fingerprint := pg_catalog.encode(
        extensions.digest(
            pg_catalog.convert_to(
                pg_catalog.jsonb_build_object(
                    'shop_id',           p_shop_id,
                    'product_id',        p_product_id,
                    'movement_type',     p_movement_type,
                    'quantity_change',   p_quantity_change,
                    'actor_user_id',     p_actor_user_id,
                    'product_batch_id',  p_product_batch_id,
                    'batch_reference',   p_batch_reference,
                    'manufactured_on',   p_manufactured_on,
                    'expires_on',        p_expires_on,
                    'unit_cost',         p_unit_cost,
                    'reference_type',    p_reference_type,
                    'reference_id',      p_reference_id,
                    'reason',            p_reason
                )::text,
                'UTF8'
            ),
            'sha256'
        ),
        'hex'
    );

    -- ==============================================================
    -- 3. Advisory lock — prevents concurrent duplicate execution for
    --    the same (shop, actor, key) triple within the same transaction.
    --    Uses 64-bit hashtextextended (requires PostgreSQL >= 14).
    --    Fully qualified with pg_catalog.* under search_path = ''.
    -- ==============================================================

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            p_shop_id::text        || ':' ||
            p_actor_user_id::text  || ':' ||
            pg_catalog.lower(p_idempotency_key),
            0
        )
    );

    -- ==============================================================
    -- 4. Ledger lookup — after authorization and after advisory lock
    -- ==============================================================

    SELECT idem.fingerprint,
           idem.response_json
      INTO v_stored_fingerprint,
           v_stored_response
      FROM public.inventory_movement_idempotency AS idem
     WHERE idem.shop_id         = p_shop_id
       AND idem.actor_user_id   = p_actor_user_id
       AND pg_catalog.lower(idem.idempotency_key) = pg_catalog.lower(p_idempotency_key)
       FOR SHARE;

    IF FOUND THEN
        -- Key already exists.

        IF v_computed_fingerprint <> v_stored_fingerprint THEN
            -- Same key, different payload -> conflict.
            -- Uses dedicated SQLSTATE P1001 to prevent collision with default P0001 exceptions.
            RAISE EXCEPTION
                'Idempotency-Key conflict: submitted payload does not match the original request (computed fingerprint % vs stored %)',
                v_computed_fingerprint, v_stored_fingerprint
                USING ERRCODE = 'P1001';
        END IF;

        -- Same key, same payload -> replay stored result preserving original FEFO order.
        -- Inner query extracts reconstructed record and ord.
        -- Outermost query applies ORDER BY r.ord to guarantee outermost emission order.
        -- (r.rec).* projects strictly the 14 stock_movements columns; jsonb_populate_record
        -- safely ignores any helper fields (such as ord) inside the JSON elements.
        RETURN QUERY
        SELECT (r.rec).*
          FROM (
              SELECT pg_catalog.jsonb_populate_record(
                         NULL::public.stock_movements,
                         a.elem
                     ) AS rec,
                     a.ord
                FROM pg_catalog.jsonb_array_elements(v_stored_response)
                     WITH ORDINALITY AS a(elem, ord)
          ) AS r
         ORDER BY r.ord;

        RETURN;
    END IF;

    -- ==============================================================
    -- 5. Execute core RPC and capture result in insertion order
    --
    --    WITH ORDINALITY captures the row number produced by the
    --    set-returning function in the exact order emitted.
    --    jsonb_agg with ORDER BY ord preserves that order in the
    --    JSON array stored in the ledger.
    -- ==============================================================

    WITH core_rows AS (
        SELECT
            sm.id,
            sm.shop_id,
            sm.product_id,
            sm.product_batch_id,
            sm.movement_type,
            sm.quantity_change,
            sm.previous_quantity,
            sm.resulting_quantity,
            sm.unit_cost,
            sm.reference_type,
            sm.reference_id,
            sm.reason,
            sm.created_by,
            sm.created_at,
            ord
        FROM public.apply_stock_movement(
            p_shop_id,
            p_product_id,
            p_movement_type,
            p_quantity_change,
            p_actor_user_id,
            p_product_batch_id,
            p_batch_reference,
            p_manufactured_on,
            p_expires_on,
            p_unit_cost,
            p_reference_type,
            p_reference_id,
            p_reason
        ) WITH ORDINALITY AS sm(
            id, shop_id, product_id, product_batch_id,
            movement_type, quantity_change, previous_quantity, resulting_quantity,
            unit_cost, reference_type, reference_id, reason, created_by, created_at,
            ord
        )
    )
    SELECT pg_catalog.jsonb_agg(
               pg_catalog.to_jsonb(r) ORDER BY r.ord
           )
      INTO v_result_json
      FROM (
          SELECT id, shop_id, product_id, product_batch_id,
                 movement_type, quantity_change, previous_quantity, resulting_quantity,
                 unit_cost, reference_type, reference_id, reason, created_by, created_at,
                 ord
            FROM core_rows
      ) AS r;

    -- Nonempty guard: ensure core RPC returned at least one movement row.
    IF v_result_json IS NULL OR pg_catalog.jsonb_array_length(v_result_json) = 0 THEN
        RAISE EXCEPTION 'Core movement returned no records';
    END IF;

    -- ==============================================================
    -- 6. Insert ledger row (atomic with the core RPC above).
    --    If this insert fails (e.g. constraint violation), the
    --    enclosing transaction rolls back — including the core RPC's
    --    batch and movement writes.
    -- ==============================================================

    INSERT INTO public.inventory_movement_idempotency (
        shop_id,
        actor_user_id,
        idempotency_key,
        fingerprint,
        response_json
    ) VALUES (
        p_shop_id,
        p_actor_user_id,
        p_idempotency_key,
        v_computed_fingerprint,
        v_result_json
    );

    -- ==============================================================
    -- 7. Return initial result, expanding JSONB back to composite rows
    --    in the exact order they were captured (FEFO batch order).
    --    Outermost ORDER BY r.ord guarantees deterministic emission ordering.
    --    (r.rec).* projects strictly the 14 stock_movements columns.
    -- ==============================================================

    RETURN QUERY
    SELECT (r.rec).*
      FROM (
          SELECT pg_catalog.jsonb_populate_record(
                     NULL::public.stock_movements,
                     a.elem
                 ) AS rec,
                 a.ord
            FROM pg_catalog.jsonb_array_elements(v_result_json)
                 WITH ORDINALITY AS a(elem, ord)
      ) AS r
     ORDER BY r.ord;

END;
$$;

-----------------------------------------------------------------
-- 5. Function privileges
-----------------------------------------------------------------

REVOKE ALL ON FUNCTION public.apply_stock_movement_idempotent(
    uuid, uuid, text, numeric, uuid,
    uuid, text, date, date, numeric,
    text, uuid, text, text
)
    FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.apply_stock_movement_idempotent(
    uuid, uuid, text, numeric, uuid,
    uuid, text, date, date, numeric,
    text, uuid, text, text
)
    TO service_role;

COMMENT ON FUNCTION public.apply_stock_movement_idempotent(
    uuid, uuid, text, numeric, uuid,
    uuid, text, date, date, numeric,
    text, uuid, text, text
) IS
    'Idempotent wrapper around apply_stock_movement. Performs full authorization before ledger lookup so that permission revocations prevent replay. Identical key + identical payload returns the stored result. Identical key + different payload raises SQLSTATE P1001.';

-----------------------------------------------------------------
-- End of Migration 008
-----------------------------------------------------------------
