-- Migration 003: Inventory and Batch Management
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Run once, after Migration 002.
--
-- Stock consistency contract:
--   public.product_batches.current_available_quantity is the source of truth.
--   Product on-hand quantity is SUM(current_available_quantity) across its
--   batches; valuation is SUM(quantity * unit_purchase_cost). Low stock is
--   compared with public.products.min_stock_level. No stock column is added
--   to public.products.
--
--   public.apply_stock_movement() performs stock changes atomically. It locks
--   affected batches FOR UPDATE in FEFO order (expires_on ASC NULLS LAST, id),
--   calculates before/after quantities itself, and inserts one movement per
--   affected batch. Insufficient stock raises an exception, rolling back all
--   changes made by that function call. Sale deductions exclude expired
--   batches; other deductions may target them for returns or write-offs.
--
--   The RPC is executable only by service_role. The trusted backend must pass
--   p_actor_user_id derived from a verified bearer token, never from request
--   body data. The function checks shop ownership or staff membership and the
--   required staff permission. A service_role JWT cannot prove actor identity.
--   Clients have no direct write privileges on either inventory table.

-----------------------------------------------------------------
-- 1. Product batches
-----------------------------------------------------------------

CREATE TABLE public.product_batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL,
    product_id uuid NOT NULL,

    batch_reference text NOT NULL,

    manufactured_on date,
    expires_on date,

    unit_purchase_cost numeric(12, 2) NOT NULL
        CONSTRAINT product_batches_unit_purchase_cost_nonnegative
        CHECK (unit_purchase_cost >= 0),

    initial_received_quantity numeric(14, 3) NOT NULL
        CONSTRAINT product_batches_initial_quantity_nonnegative
        CHECK (initial_received_quantity >= 0),

    current_available_quantity numeric(14, 3) NOT NULL
        CONSTRAINT product_batches_current_quantity_nonnegative
        CHECK (current_available_quantity >= 0),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT product_batches_id_shop_product_unique
        UNIQUE (id, shop_id, product_id),

    CONSTRAINT product_batches_shop_fk
        FOREIGN KEY (shop_id)
        REFERENCES public.shops(id)
        ON DELETE RESTRICT,

    CONSTRAINT product_batches_product_shop_fk
        FOREIGN KEY (product_id, shop_id)
        REFERENCES public.products(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT product_batches_reference_not_empty
        CHECK (
            batch_reference = btrim(batch_reference)
            AND char_length(batch_reference) BETWEEN 1 AND 120
        ),

    CONSTRAINT product_batches_dates_valid
        CHECK (
            manufactured_on IS NULL
            OR expires_on IS NULL
            OR manufactured_on <= expires_on
        )
);

-- The reference is unique per product and shop, case-insensitively.
CREATE UNIQUE INDEX idx_product_batches_shop_product_reference
    ON public.product_batches(shop_id, product_id, lower(batch_reference));

-- Supports shop/product FEFO selection, including batches without expiry.
CREATE INDEX idx_product_batches_fefo
    ON public.product_batches(
        shop_id,
        product_id,
        expires_on ASC NULLS LAST,
        id
    )
    WHERE current_available_quantity > 0;

CREATE TRIGGER trg_product_batches_updated_at
    BEFORE UPDATE ON public.product_batches
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.product_batches IS
    'Canonical inventory balances by shop, product and batch. Product stock is the sum of current_available_quantity; inventory valuation uses each batch unit_purchase_cost.';

COMMENT ON COLUMN public.product_batches.initial_received_quantity IS
    'Quantity received when this batch record was first created; subsequent receipts and deductions are represented in stock_movements.';

-----------------------------------------------------------------
-- 2. Stock movements
-----------------------------------------------------------------

CREATE TABLE public.stock_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_batch_id uuid,

    movement_type text NOT NULL
        CONSTRAINT stock_movements_type_valid
        CHECK (
            movement_type IN (
                'stock_received',
                'sale_deduction',
                'manual_adjustment',
                'damaged_stock',
                'customer_return',
                'supplier_return',
                'stock_reconciliation'
            )
        ),

    quantity_change numeric(14, 3) NOT NULL
        CONSTRAINT stock_movements_quantity_change_nonzero
        CHECK (quantity_change <> 0),

    previous_quantity numeric(14, 3) NOT NULL
        CONSTRAINT stock_movements_previous_quantity_nonnegative
        CHECK (previous_quantity >= 0),

    resulting_quantity numeric(14, 3) NOT NULL
        CONSTRAINT stock_movements_resulting_quantity_nonnegative
        CHECK (resulting_quantity >= 0),

    unit_cost numeric(12, 2)
        CONSTRAINT stock_movements_unit_cost_nonnegative
        CHECK (unit_cost IS NULL OR unit_cost >= 0),

    reference_type text,
    reference_id uuid,

    reason text,
    created_by uuid,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT stock_movements_shop_fk
        FOREIGN KEY (shop_id)
        REFERENCES public.shops(id)
        ON DELETE RESTRICT,

    CONSTRAINT stock_movements_product_shop_fk
        FOREIGN KEY (product_id, shop_id)
        REFERENCES public.products(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT stock_movements_batch_product_shop_fk
        FOREIGN KEY (product_batch_id, shop_id, product_id)
        REFERENCES public.product_batches(id, shop_id, product_id)
        ON DELETE RESTRICT,

    CONSTRAINT stock_movements_quantity_snapshot_consistent
        CHECK (resulting_quantity = previous_quantity + quantity_change),

    CONSTRAINT stock_movements_type_sign_valid
        CHECK (
            (
                movement_type IN ('stock_received', 'customer_return')
                AND quantity_change > 0
            )
            OR (
                movement_type IN (
                    'sale_deduction',
                    'damaged_stock',
                    'supplier_return'
                )
                AND quantity_change < 0
            )
            OR movement_type IN ('manual_adjustment', 'stock_reconciliation')
        ),

    CONSTRAINT stock_movements_reference_pair
        CHECK (
            (reference_type IS NULL AND reference_id IS NULL)
            OR
            (reference_type IS NOT NULL AND reference_id IS NOT NULL)
        )
);

CREATE INDEX idx_stock_movements_shop_created_at
    ON public.stock_movements(shop_id, created_at DESC, id DESC);

CREATE INDEX idx_stock_movements_shop_product_created_at
    ON public.stock_movements(shop_id, product_id, created_at DESC, id DESC);

CREATE INDEX idx_stock_movements_batch_created_at
    ON public.stock_movements(product_batch_id, created_at DESC, id DESC)
    WHERE product_batch_id IS NOT NULL;

COMMENT ON TABLE public.stock_movements IS
    'Append-only audit history of inventory changes. Record each batch allocation separately; product-level movements may omit product_batch_id and use product-total snapshots.';

COMMENT ON COLUMN public.stock_movements.previous_quantity IS
    'Quantity immediately before the movement: batch-level when product_batch_id is set, otherwise product-level.';

COMMENT ON COLUMN public.stock_movements.resulting_quantity IS
    'Quantity immediately after the movement: batch-level when product_batch_id is set, otherwise product-level.';

COMMENT ON COLUMN public.stock_movements.created_by IS
    'Actor profile UUID captured for audit; intentionally not a foreign key so profile deletion cannot mutate append-only history.';

-----------------------------------------------------------------
-- 3. Preserve movement history
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_stock_movement_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION
        'Stock movements are append-only; record a compensating movement instead';
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_stock_movements_append_only
    BEFORE UPDATE OR DELETE ON public.stock_movements
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_stock_movement_mutation();

-----------------------------------------------------------------
-- 4. Atomic stock movement RPC
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.apply_stock_movement(
    p_shop_id uuid,
    p_product_id uuid,
    p_movement_type text,
    p_quantity_change numeric,
    p_actor_user_id uuid,
    p_product_batch_id uuid DEFAULT NULL,
    p_batch_reference text DEFAULT NULL,
    p_manufactured_on date DEFAULT NULL,
    p_expires_on date DEFAULT NULL,
    p_unit_cost numeric DEFAULT NULL,
    p_reference_type text DEFAULT NULL,
    p_reference_id uuid DEFAULT NULL,
    p_reason text DEFAULT NULL
)
RETURNS SETOF public.stock_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_authenticated_user_id uuid;
    v_shop_owner_id uuid;
    v_is_owner boolean;
    v_staff_permissions jsonb;
    v_permission_path text[];
    v_permission_granted boolean;
    v_product_default_cost numeric(12, 2);
    v_batch public.product_batches%ROWTYPE;
    v_movement public.stock_movements%ROWTYPE;
    v_previous_quantity numeric(14, 3);
    v_resulting_quantity numeric(14, 3);
    v_remaining_quantity numeric(14, 3);
    v_applied_quantity numeric(14, 3);
    v_effective_unit_cost numeric(12, 2);
BEGIN
    IF p_shop_id IS NULL
       OR p_product_id IS NULL
       OR p_actor_user_id IS NULL THEN
        RAISE EXCEPTION 'Shop, product and actor are required';
    END IF;

    IF p_quantity_change IS NULL
       OR p_quantity_change = 0
       OR p_quantity_change <> pg_catalog.trunc(p_quantity_change, 3)
       OR pg_catalog.abs(p_quantity_change) >= 100000000000 THEN
        RAISE EXCEPTION 'Quantity change must be nonzero and fit numeric(14, 3)';
    END IF;

    IF p_unit_cost IS NOT NULL
       AND (
           p_unit_cost < 0
           OR p_unit_cost <> pg_catalog.trunc(p_unit_cost, 2)
           OR p_unit_cost >= 10000000000
       ) THEN
        RAISE EXCEPTION 'Unit cost must be nonnegative and fit numeric(12, 2)';
    END IF;

    IF p_movement_type IS NULL
       OR p_movement_type NOT IN (
        'stock_received',
        'sale_deduction',
        'manual_adjustment',
        'damaged_stock',
        'customer_return',
        'supplier_return',
        'stock_reconciliation'
    ) THEN
        RAISE EXCEPTION 'Unsupported stock movement type';
    END IF;

    IF p_movement_type IN ('stock_received', 'customer_return')
       AND p_quantity_change <= 0 THEN
        RAISE EXCEPTION 'This movement type requires a positive quantity change';
    END IF;

    IF p_movement_type IN (
        'sale_deduction',
        'damaged_stock',
        'supplier_return'
    ) AND p_quantity_change >= 0 THEN
        RAISE EXCEPTION 'This movement type requires a negative quantity change';
    END IF;

    IF p_movement_type = 'sale_deduction'
       AND p_product_batch_id IS NOT NULL THEN
        RAISE EXCEPTION
            'Sale deductions are allocated automatically in FEFO order';
    END IF;

    IF (p_reference_type IS NULL) <> (p_reference_id IS NULL) THEN
        RAISE EXCEPTION 'Reference type and reference ID must be provided together';
    END IF;

    IF p_reference_type IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_reference_type)) = 0 THEN
        RAISE EXCEPTION 'Reference type must not be empty';
    END IF;

    -- auth.uid() is normally NULL for service_role JWTs. If a user JWT is
    -- present, do not allow the caller to supply a different actor identity.
    v_authenticated_user_id := auth.uid();
    IF v_authenticated_user_id IS NOT NULL
       AND v_authenticated_user_id <> p_actor_user_id THEN
        RAISE EXCEPTION 'Actor does not match the authenticated user';
    END IF;

    -- Ownership is defined by shops.owner_id, not the membership role.
    SELECT s.owner_id
    INTO v_shop_owner_id
    FROM public.shops AS s
    WHERE s.id = p_shop_id
    FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shop does not exist';
    END IF;

    v_is_owner := v_shop_owner_id = p_actor_user_id;

    IF NOT v_is_owner THEN
        -- A staff membership is active while its row exists; the current schema
        -- has no separate active/status column. Lock it while checking access.
        SELECT sm.permissions
        INTO v_staff_permissions
        FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = p_actor_user_id
          AND sm.role = 'staff'
        FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Actor is neither the shop owner nor active staff';
        END IF;

        v_permission_path := CASE p_movement_type
            WHEN 'stock_received' THEN ARRAY['inventory', 'receive']::text[]
            WHEN 'sale_deduction' THEN ARRAY['sales', 'create']::text[]
            WHEN 'manual_adjustment' THEN ARRAY['inventory', 'adjust']::text[]
            WHEN 'damaged_stock' THEN ARRAY['inventory', 'damage']::text[]
            WHEN 'customer_return' THEN ARRAY['sales', 'return']::text[]
            WHEN 'supplier_return' THEN ARRAY['purchases', 'return']::text[]
            WHEN 'stock_reconciliation' THEN ARRAY['inventory', 'reconcile']::text[]
            ELSE NULL
        END;

        -- JSONB equality to the boolean literal accepts only JSON true.
        -- Missing paths, strings, numbers, arrays and other values are denied.
        v_permission_granted := COALESCE(
            (v_staff_permissions #> v_permission_path) = 'true'::jsonb,
            false
        );

        IF v_permission_granted IS NOT TRUE THEN
            RAISE EXCEPTION
                'Staff member lacks permission for this stock movement';
        END IF;
    END IF;

    -- The composite product/shop lookup prevents cross-shop product references.
    SELECT p.purchase_cost
    INTO v_product_default_cost
    FROM public.products AS p
    WHERE p.id = p_product_id
      AND p.shop_id = p_shop_id
    FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product does not belong to the requested shop';
    END IF;

    -- Authorization is complete before any batch or movement is modified.

    IF p_quantity_change > 0 THEN
        IF p_product_batch_id IS NULL THEN
            IF p_batch_reference IS NULL
               OR p_batch_reference <> pg_catalog.btrim(p_batch_reference)
               OR pg_catalog.length(p_batch_reference) NOT BETWEEN 1 AND 120 THEN
                RAISE EXCEPTION
                    'A new batch reference of 1 to 120 characters is required';
            END IF;

            v_effective_unit_cost :=
                COALESCE(p_unit_cost, v_product_default_cost);
            v_previous_quantity := 0;
            v_resulting_quantity := p_quantity_change::numeric(14, 3);

            INSERT INTO public.product_batches (
                shop_id,
                product_id,
                batch_reference,
                manufactured_on,
                expires_on,
                unit_purchase_cost,
                initial_received_quantity,
                current_available_quantity
            )
            VALUES (
                p_shop_id,
                p_product_id,
                p_batch_reference,
                p_manufactured_on,
                p_expires_on,
                v_effective_unit_cost,
                v_resulting_quantity,
                v_resulting_quantity
            )
            RETURNING * INTO v_batch;
        ELSE
            IF p_batch_reference IS NOT NULL
               OR p_manufactured_on IS NOT NULL
               OR p_expires_on IS NOT NULL THEN
                RAISE EXCEPTION
                    'Batch metadata can only be supplied when creating a batch';
            END IF;

            SELECT pb.*
            INTO v_batch
            FROM public.product_batches AS pb
            WHERE pb.id = p_product_batch_id
              AND pb.shop_id = p_shop_id
              AND pb.product_id = p_product_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Batch does not belong to the requested product and shop';
            END IF;

            IF p_unit_cost IS NOT NULL
               AND p_unit_cost <> v_batch.unit_purchase_cost THEN
                RAISE EXCEPTION
                    'A different unit cost requires a separate batch';
            END IF;

            v_previous_quantity := v_batch.current_available_quantity;
            v_resulting_quantity :=
                v_previous_quantity + p_quantity_change::numeric(14, 3);

            IF v_resulting_quantity >= 100000000000 THEN
                RAISE EXCEPTION 'Resulting quantity exceeds numeric(14, 3)';
            END IF;

            UPDATE public.product_batches AS pb
            SET current_available_quantity = v_resulting_quantity
            WHERE pb.id = v_batch.id
              AND pb.shop_id = p_shop_id
              AND pb.product_id = p_product_id
            RETURNING pb.* INTO v_batch;

            v_effective_unit_cost := v_batch.unit_purchase_cost;
        END IF;

        INSERT INTO public.stock_movements (
            shop_id,
            product_id,
            product_batch_id,
            movement_type,
            quantity_change,
            previous_quantity,
            resulting_quantity,
            unit_cost,
            reference_type,
            reference_id,
            reason,
            created_by
        )
        VALUES (
            p_shop_id,
            p_product_id,
            v_batch.id,
            p_movement_type,
            p_quantity_change::numeric(14, 3),
            v_previous_quantity,
            v_resulting_quantity,
            v_effective_unit_cost,
            p_reference_type,
            p_reference_id,
            p_reason,
            p_actor_user_id
        )
        RETURNING * INTO v_movement;

        RETURN NEXT v_movement;
        RETURN;
    END IF;

    IF p_unit_cost IS NOT NULL THEN
        RAISE EXCEPTION 'Deduction unit cost is derived from the affected batch';
    END IF;

    IF p_batch_reference IS NOT NULL
       OR p_manufactured_on IS NOT NULL
       OR p_expires_on IS NOT NULL THEN
        RAISE EXCEPTION 'Batch metadata is not valid for a deduction';
    END IF;

    v_remaining_quantity :=
        pg_catalog.abs(p_quantity_change)::numeric(14, 3);

    -- Both targeted deductions and FEFO allocations use the same lock order.
    FOR v_batch IN
        SELECT pb.*
        FROM public.product_batches AS pb
        WHERE pb.shop_id = p_shop_id
          AND pb.product_id = p_product_id
          AND pb.current_available_quantity > 0
          AND (
              p_movement_type <> 'sale_deduction'
              OR pb.expires_on IS NULL
              OR pb.expires_on >= CURRENT_DATE
          )
          AND (
              p_product_batch_id IS NULL
              OR pb.id = p_product_batch_id
          )
        ORDER BY pb.expires_on ASC NULLS LAST, pb.id
        FOR UPDATE
    LOOP
        v_applied_quantity :=
            CASE
                WHEN v_batch.current_available_quantity < v_remaining_quantity
                    THEN v_batch.current_available_quantity
                ELSE v_remaining_quantity
            END;

        v_previous_quantity := v_batch.current_available_quantity;
        v_resulting_quantity := v_previous_quantity - v_applied_quantity;

        UPDATE public.product_batches AS pb
        SET current_available_quantity = v_resulting_quantity
        WHERE pb.id = v_batch.id
          AND pb.shop_id = p_shop_id
          AND pb.product_id = p_product_id
        RETURNING pb.* INTO v_batch;

        INSERT INTO public.stock_movements (
            shop_id,
            product_id,
            product_batch_id,
            movement_type,
            quantity_change,
            previous_quantity,
            resulting_quantity,
            unit_cost,
            reference_type,
            reference_id,
            reason,
            created_by
        )
        VALUES (
            p_shop_id,
            p_product_id,
            v_batch.id,
            p_movement_type,
            -v_applied_quantity,
            v_previous_quantity,
            v_resulting_quantity,
            v_batch.unit_purchase_cost,
            p_reference_type,
            p_reference_id,
            p_reason,
            p_actor_user_id
        )
        RETURNING * INTO v_movement;

        RETURN NEXT v_movement;

        v_remaining_quantity :=
            v_remaining_quantity - v_applied_quantity;

        EXIT WHEN v_remaining_quantity = 0;
    END LOOP;

    IF v_remaining_quantity > 0 THEN
        RAISE EXCEPTION 'Insufficient inventory for the requested deduction';
    END IF;

    RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_stock_movement(
    uuid,
    uuid,
    text,
    numeric,
    uuid,
    uuid,
    text,
    date,
    date,
    numeric,
    text,
    uuid,
    text
)
    FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.apply_stock_movement(
    uuid,
    uuid,
    text,
    numeric,
    uuid,
    uuid,
    text,
    date,
    date,
    numeric,
    text,
    uuid,
    text
) IS
    'Atomically applies an authorized inventory movement. Positive movements may create a batch; deductions lock and consume selected or FEFO batches, returning one audit row per batch.';

-----------------------------------------------------------------
-- 5. Row Level Security
-----------------------------------------------------------------

ALTER TABLE public.product_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- Owners may read all inventory; staff need an explicit inventory.view grant.
CREATE POLICY product_batches_select_member
    ON public.product_batches
    FOR SELECT
    USING (
        public.is_shop_owner(product_batches.shop_id)
        OR EXISTS (
            SELECT 1
            FROM public.shop_members AS sm
            WHERE sm.shop_id = product_batches.shop_id
              AND sm.user_id = auth.uid()
              AND sm.role = 'staff'
              AND COALESCE(
                  (sm.permissions #> ARRAY['inventory', 'view']::text[])
                      = 'true'::jsonb,
                  false
              )
        )
    );

CREATE POLICY stock_movements_select_member
    ON public.stock_movements
    FOR SELECT
    USING (
        public.is_shop_owner(stock_movements.shop_id)
        OR EXISTS (
            SELECT 1
            FROM public.shop_members AS sm
            WHERE sm.shop_id = stock_movements.shop_id
              AND sm.user_id = auth.uid()
              AND sm.role = 'staff'
              AND COALESCE(
                  (sm.permissions #> ARRAY['inventory', 'view']::text[])
                      = 'true'::jsonb,
                  false
              )
        )
    );

-- No client INSERT, UPDATE or DELETE policies are defined.

-----------------------------------------------------------------
-- 6. Supabase Realtime
-----------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_publication
        WHERE pubname = 'supabase_realtime'
    ) THEN
        RAISE EXCEPTION
            'Required Supabase publication supabase_realtime does not exist';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'product_batches'
    ) THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.product_batches;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'stock_movements'
    ) THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.stock_movements;
    END IF;
END;
$$;

-----------------------------------------------------------------
-- 7. Table and function privileges
-----------------------------------------------------------------

REVOKE ALL PRIVILEGES ON TABLE public.product_batches
    FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON TABLE public.stock_movements
    FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated members may read rows allowed by the policies above.
GRANT SELECT ON TABLE public.product_batches TO authenticated;
GRANT SELECT ON TABLE public.stock_movements TO authenticated;

-- The backend can read inventory but cannot write tables directly.
-- All inventory writes must use the authorized RPC below.
GRANT SELECT ON TABLE public.product_batches TO service_role;
GRANT SELECT ON TABLE public.stock_movements TO service_role;

REVOKE ALL ON FUNCTION public.prevent_stock_movement_mutation()
    FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.apply_stock_movement(
    uuid,
    uuid,
    text,
    numeric,
    uuid,
    uuid,
    text,
    date,
    date,
    numeric,
    text,
    uuid,
    text
)
    TO service_role;

-----------------------------------------------------------------
-- End of Migration 003
-----------------------------------------------------------------
