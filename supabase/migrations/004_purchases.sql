-- Migration 004: Purchase Management
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Run once, after Migration 003.
--
-- Creates:
--   purchases
--   purchase_items
--   purchase_receipts
--   purchase_receipt_items
--
-- Includes:
--   Composite shop-isolation foreign keys
--   Status checks (ordered, partially_received, received, cancelled)
--   Historical pricing immutability
--   Idempotent atomic multi-item purchase receipt RPC with payload fingerprinting and advisory locks
--   Atomic multi-item purchase creation RPC
--   Row Level Security policies (purchases.view for staff, full for owner)
--   Strict table and function privileges
--   Updated-at triggers

-----------------------------------------------------------------
-- 1. Purchases
-----------------------------------------------------------------

CREATE TABLE public.purchases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE RESTRICT,

    supplier_id uuid NOT NULL,

    purchase_order_number text NOT NULL,

    status text NOT NULL DEFAULT 'ordered'
        CONSTRAINT purchases_status_valid
        CHECK (status IN ('ordered', 'partially_received', 'received', 'cancelled')),

    total_amount numeric(12, 2) NOT NULL DEFAULT 0
        CONSTRAINT purchases_total_amount_nonnegative
        CHECK (total_amount >= 0),

    notes text,

    ordered_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT purchases_id_shop_unique
        UNIQUE (id, shop_id),

    CONSTRAINT purchases_supplier_shop_fk
        FOREIGN KEY (supplier_id, shop_id)
        REFERENCES public.suppliers(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT purchases_order_number_format
        CHECK (
            purchase_order_number = btrim(purchase_order_number)
            AND char_length(purchase_order_number) BETWEEN 1 AND 60
        )
);

-- Purchase order number is unique per shop (case-insensitive)
CREATE UNIQUE INDEX idx_purchases_shop_order_number
    ON public.purchases(shop_id, lower(purchase_order_number));

CREATE INDEX idx_purchases_shop_id
    ON public.purchases(shop_id);

CREATE INDEX idx_purchases_shop_supplier
    ON public.purchases(shop_id, supplier_id);

CREATE INDEX idx_purchases_shop_status
    ON public.purchases(shop_id, status);

CREATE INDEX idx_purchases_shop_ordered_at
    ON public.purchases(shop_id, ordered_at DESC);

CREATE TRIGGER trg_purchases_updated_at
    BEFORE UPDATE ON public.purchases
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.purchases IS
    'Header records for purchase orders, tracking vendor, status, order totals, and timestamps with shop isolation.';

-----------------------------------------------------------------
-- 2. Purchase items
-----------------------------------------------------------------

CREATE TABLE public.purchase_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    purchase_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    product_id uuid NOT NULL,

    ordered_quantity numeric(14, 3) NOT NULL
        CONSTRAINT purchase_items_ordered_quantity_positive
        CHECK (ordered_quantity > 0),

    received_quantity numeric(14, 3) NOT NULL DEFAULT 0
        CONSTRAINT purchase_items_received_quantity_nonnegative
        CHECK (received_quantity >= 0),

    unit_cost numeric(12, 2) NOT NULL
        CONSTRAINT purchase_items_unit_cost_nonnegative
        CHECK (unit_cost >= 0),

    line_total numeric(12, 2) NOT NULL
        CONSTRAINT purchase_items_line_total_nonnegative
        CHECK (line_total >= 0),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT purchase_items_id_shop_unique
        UNIQUE (id, shop_id),

    CONSTRAINT purchase_items_id_purchase_shop_unique
        UNIQUE (id, purchase_id, shop_id),

    CONSTRAINT purchase_items_purchase_shop_fk
        FOREIGN KEY (purchase_id, shop_id)
        REFERENCES public.purchases(id, shop_id)
        ON DELETE CASCADE,

    CONSTRAINT purchase_items_product_shop_fk
        FOREIGN KEY (product_id, shop_id)
        REFERENCES public.products(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT purchase_items_purchase_product_unique
        UNIQUE (purchase_id, product_id),

    CONSTRAINT purchase_items_received_lte_ordered
        CHECK (received_quantity <= ordered_quantity)
);

CREATE INDEX idx_purchase_items_shop_id
    ON public.purchase_items(shop_id);

CREATE INDEX idx_purchase_items_purchase_id
    ON public.purchase_items(purchase_id);

CREATE INDEX idx_purchase_items_product_id
    ON public.purchase_items(product_id);

CREATE TRIGGER trg_purchase_items_updated_at
    BEFORE UPDATE ON public.purchase_items
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.purchase_items IS
    'Line items for purchase orders, capturing historical purchase cost, ordered/received quantities, and line totals.';

-----------------------------------------------------------------
-- 3. Purchase receipts
-----------------------------------------------------------------

CREATE TABLE public.purchase_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    purchase_id uuid NOT NULL,
    shop_id uuid NOT NULL,

    idempotency_key text NOT NULL,
    request_fingerprint text NOT NULL,
    notes text,
    received_by uuid NOT NULL,

    received_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT purchase_receipts_id_shop_unique
        UNIQUE (id, shop_id),

    CONSTRAINT purchase_receipts_purchase_shop_fk
        FOREIGN KEY (purchase_id, shop_id)
        REFERENCES public.purchases(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT purchase_receipts_idempotency_key_format
        CHECK (
            idempotency_key = btrim(idempotency_key)
            AND char_length(idempotency_key) BETWEEN 1 AND 120
        )
);

-- Idempotency key is unique per shop
CREATE UNIQUE INDEX idx_purchase_receipts_shop_idempotency
    ON public.purchase_receipts(shop_id, lower(idempotency_key));

CREATE INDEX idx_purchase_receipts_shop_id
    ON public.purchase_receipts(shop_id);

CREATE INDEX idx_purchase_receipts_purchase_id
    ON public.purchase_receipts(purchase_id);

CREATE INDEX idx_purchase_receipts_shop_received_at
    ON public.purchase_receipts(shop_id, received_at DESC);

COMMENT ON TABLE public.purchase_receipts IS
    'Immutable receipt event headers for full or partial stock receipts against a purchase order.';

-----------------------------------------------------------------
-- 4. Purchase receipt items
-----------------------------------------------------------------

CREATE TABLE public.purchase_receipt_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    purchase_receipt_id uuid NOT NULL,
    purchase_item_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_batch_id uuid NOT NULL,

    quantity_received numeric(14, 3) NOT NULL
        CONSTRAINT purchase_receipt_items_quantity_positive
        CHECK (quantity_received > 0),

    unit_cost numeric(12, 2) NOT NULL
        CONSTRAINT purchase_receipt_items_unit_cost_nonnegative
        CHECK (unit_cost >= 0),

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT purchase_receipt_items_receipt_shop_fk
        FOREIGN KEY (purchase_receipt_id, shop_id)
        REFERENCES public.purchase_receipts(id, shop_id)
        ON DELETE CASCADE,

    CONSTRAINT purchase_receipt_items_item_shop_fk
        FOREIGN KEY (purchase_item_id, purchase_id, shop_id)
        REFERENCES public.purchase_items(id, purchase_id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT purchase_receipt_items_batch_shop_fk
        FOREIGN KEY (product_batch_id, shop_id, product_id)
        REFERENCES public.product_batches(id, shop_id, product_id)
        ON DELETE RESTRICT
);

CREATE INDEX idx_purchase_receipt_items_receipt_id
    ON public.purchase_receipt_items(purchase_receipt_id);

CREATE INDEX idx_purchase_receipt_items_item_id
    ON public.purchase_receipt_items(purchase_item_id);

CREATE INDEX idx_purchase_receipt_items_batch_id
    ON public.purchase_receipt_items(product_batch_id);

COMMENT ON TABLE public.purchase_receipt_items IS
    'Line items for a purchase receipt, mapping received quantities to specific inventory batches.';

-----------------------------------------------------------------
-- 5. Helper & Validation functions
-----------------------------------------------------------------

-- Immutability guard for receipt items (receipts are append-only audit records)
CREATE OR REPLACE FUNCTION public.prevent_purchase_receipt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'Purchase receipts and receipt items are immutable';
END;
$$;

CREATE TRIGGER trg_prevent_purchase_receipts_update_delete
    BEFORE UPDATE OR DELETE ON public.purchase_receipts
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_purchase_receipt_mutation();

CREATE TRIGGER trg_prevent_purchase_receipt_items_update_delete
    BEFORE UPDATE OR DELETE ON public.purchase_receipt_items
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_purchase_receipt_mutation();

-----------------------------------------------------------------
-- 6. RPC: Atomic purchase creation
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_purchase_order(
    p_shop_id uuid,
    p_supplier_id uuid,
    p_purchase_order_number text,
    p_items jsonb,
    p_notes text DEFAULT NULL,
    p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_authenticated_user_id uuid;
    v_effective_actor_id uuid;
    v_shop_owner_id uuid;
    v_is_owner boolean;
    v_staff_permissions jsonb;
    v_purchase_id uuid;
    v_item record;
    v_product_id uuid;
    v_ordered_quantity numeric(14, 3);
    v_unit_cost numeric(12, 2);
    v_line_total numeric(12, 2);
    v_total_amount numeric(12, 2) := 0;
    v_po_number text;
    v_item_count int := 0;
    v_seen_products uuid[] := '{}';
BEGIN
    IF p_shop_id IS NULL OR p_supplier_id IS NULL THEN
        RAISE EXCEPTION 'Shop and supplier are required';
    END IF;

    IF p_purchase_order_number IS NULL
       OR p_purchase_order_number <> pg_catalog.btrim(p_purchase_order_number)
       OR pg_catalog.char_length(p_purchase_order_number) NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'Purchase order number must be between 1 and 60 characters';
    END IF;
    v_po_number := pg_catalog.btrim(p_purchase_order_number);

    IF p_items IS NULL
       OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array'
       OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Purchase order must have at least one line item';
    END IF;

    -- Actor verification
    v_authenticated_user_id := auth.uid();
    IF v_authenticated_user_id IS NOT NULL THEN
        IF p_actor_user_id IS NOT NULL AND p_actor_user_id <> v_authenticated_user_id THEN
            RAISE EXCEPTION 'Actor does not match the authenticated user';
        END IF;
        v_effective_actor_id := v_authenticated_user_id;
    ELSE
        IF p_actor_user_id IS NULL THEN
            RAISE EXCEPTION 'Actor is required';
        END IF;
        v_effective_actor_id := p_actor_user_id;
    END IF;

    -- Verify shop and ownership
    SELECT s.owner_id
    INTO v_shop_owner_id
    FROM public.shops AS s
    WHERE s.id = p_shop_id
    FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shop does not exist';
    END IF;

    v_is_owner := v_shop_owner_id = v_effective_actor_id;

    -- Verify staff permissions: purchases.create must be true
    IF NOT v_is_owner THEN
        SELECT sm.permissions
        INTO v_staff_permissions
        FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = v_effective_actor_id
          AND sm.role = 'staff'
        FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Actor is neither the shop owner nor active staff';
        END IF;

        IF COALESCE((v_staff_permissions #> ARRAY['purchases', 'create']) = 'true'::jsonb, false) IS NOT TRUE THEN
            RAISE EXCEPTION 'Staff member lacks permission to create purchases';
        END IF;
    END IF;

    -- Verify supplier belongs to shop and is active
    PERFORM 1
    FROM public.suppliers AS sup
    WHERE sup.id = p_supplier_id
      AND sup.shop_id = p_shop_id
      AND sup.is_active = true
    FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier does not exist or is not active in this shop';
    END IF;

    -- Create purchase header
    INSERT INTO public.purchases (
        shop_id,
        supplier_id,
        purchase_order_number,
        status,
        total_amount,
        notes,
        created_by
    )
    VALUES (
        p_shop_id,
        p_supplier_id,
        v_po_number,
        'ordered',
        0,
        p_notes,
        v_effective_actor_id
    )
    RETURNING id INTO v_purchase_id;

    -- Insert line items
    FOR v_item IN
        SELECT *
        FROM pg_catalog.jsonb_to_recordset(p_items) AS x(
            product_id uuid,
            ordered_quantity numeric,
            unit_cost numeric
        )
    LOOP
        v_product_id := v_item.product_id;
        v_ordered_quantity := v_item.ordered_quantity;
        v_unit_cost := v_item.unit_cost;

        IF v_product_id IS NULL THEN
            RAISE EXCEPTION 'Line item product_id is required';
        END IF;

        IF v_ordered_quantity IS NULL
           OR v_ordered_quantity <= 0
           OR v_ordered_quantity <> pg_catalog.trunc(v_ordered_quantity, 3)
           OR v_ordered_quantity >= 100000000000 THEN
            RAISE EXCEPTION 'Ordered quantity must be positive and fit numeric(14, 3)';
        END IF;

        IF v_unit_cost IS NULL
           OR v_unit_cost < 0
           OR v_unit_cost <> pg_catalog.trunc(v_unit_cost, 2)
           OR v_unit_cost >= 10000000000 THEN
            RAISE EXCEPTION 'Unit cost must be nonnegative and fit numeric(12, 2)';
        END IF;

        -- Prevent duplicates in the same order
        IF v_product_id = ANY(v_seen_products) THEN
            RAISE EXCEPTION 'Duplicate product in purchase line items';
        END IF;
        v_seen_products := pg_catalog.array_append(v_seen_products, v_product_id);

        -- Verify product belongs to shop and is not archived
        PERFORM 1
        FROM public.products AS p
        WHERE p.id = v_product_id
          AND p.shop_id = p_shop_id
          AND p.is_archived = false
        FOR KEY SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product % does not belong to shop or is archived', v_product_id;
        END IF;

        v_line_total := pg_catalog.round(v_ordered_quantity * v_unit_cost, 2);
        v_total_amount := v_total_amount + v_line_total;
        v_item_count := v_item_count + 1;

        INSERT INTO public.purchase_items (
            purchase_id,
            shop_id,
            product_id,
            ordered_quantity,
            received_quantity,
            unit_cost,
            line_total
        )
        VALUES (
            v_purchase_id,
            p_shop_id,
            v_product_id,
            v_ordered_quantity,
            0,
            v_unit_cost,
            v_line_total
        );
    END LOOP;

    -- Update calculated total amount on purchase header
    UPDATE public.purchases
    SET total_amount = v_total_amount
    WHERE id = v_purchase_id;

    RETURN pg_catalog.jsonb_build_object(
        'id', v_purchase_id,
        'purchase_order_number', v_po_number,
        'total_amount', v_total_amount,
        'item_count', v_item_count,
        'status', 'ordered'
    );
END;
$$;

-----------------------------------------------------------------
-- 7. RPC: Atomic multi-item purchase receipt
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.receive_purchase_order(
    p_shop_id uuid,
    p_purchase_id uuid,
    p_items jsonb,
    p_idempotency_key text,
    p_notes text DEFAULT NULL,
    p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_authenticated_user_id uuid;
    v_effective_actor_id uuid;
    v_shop_owner_id uuid;
    v_is_owner boolean;
    v_staff_permissions jsonb;
    v_purchase record;
    v_receipt_id uuid;
    v_existing_receipt record;
    v_item record;
    v_purchase_item record;
    v_quantity_to_receive numeric(14, 3);
    v_batch_reference text;
    v_manufactured_on date;
    v_expires_on date;
    v_product_batch_id uuid;
    v_unit_cost numeric(12, 2);
    v_total_ordered numeric(14, 3) := 0;
    v_total_received numeric(14, 3) := 0;
    v_new_status text;
    v_clean_idempotency text;
    v_canonical_payload jsonb;
    v_payload_fingerprint text;
    v_movement_record public.stock_movements%ROWTYPE;
    v_receipt_items_count int := 0;
BEGIN
    IF p_shop_id IS NULL OR p_purchase_id IS NULL THEN
        RAISE EXCEPTION 'Shop and purchase ID are required';
    END IF;

    -- Require non-empty idempotency key
    IF p_idempotency_key IS NULL
       OR pg_catalog.btrim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'Idempotency key is required';
    END IF;

    v_clean_idempotency := pg_catalog.btrim(p_idempotency_key);
    IF pg_catalog.char_length(v_clean_idempotency) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'Idempotency key must be between 1 and 120 characters';
    END IF;

    IF p_items IS NULL
       OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array'
       OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Receipt must contain at least one item';
    END IF;

    -- Compute canonical JSONB payload and MD5 fingerprint
    v_canonical_payload := pg_catalog.jsonb_build_object(
        'purchase_id', p_purchase_id,
        'notes', COALESCE(p_notes, ''),
        'items', p_items
    );
    v_payload_fingerprint := pg_catalog.md5(v_canonical_payload::text);

    -- Actor verification (must be performed before authorization and idempotency return)
    v_authenticated_user_id := auth.uid();
    IF v_authenticated_user_id IS NOT NULL THEN
        IF p_actor_user_id IS NOT NULL AND p_actor_user_id <> v_authenticated_user_id THEN
            RAISE EXCEPTION 'Actor does not match the authenticated user';
        END IF;
        v_effective_actor_id := v_authenticated_user_id;
    ELSE
        IF p_actor_user_id IS NULL THEN
            RAISE EXCEPTION 'Actor is required';
        END IF;
        v_effective_actor_id := p_actor_user_id;
    END IF;

    -- Verify shop and ownership
    SELECT s.owner_id
    INTO v_shop_owner_id
    FROM public.shops AS s
    WHERE s.id = p_shop_id
    FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shop does not exist';
    END IF;

    v_is_owner := v_shop_owner_id = v_effective_actor_id;

    -- Verify staff permissions: inventory.receive must be true (approved permission contract)
    IF NOT v_is_owner THEN
        SELECT sm.permissions
        INTO v_staff_permissions
        FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = v_effective_actor_id
          AND sm.role = 'staff'
        FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Actor is neither the shop owner nor active staff';
        END IF;

        IF COALESCE((v_staff_permissions #> ARRAY['inventory', 'receive']) = 'true'::jsonb, false) IS NOT TRUE THEN
            RAISE EXCEPTION 'Staff member lacks permission to receive inventory';
        END IF;
    END IF;

    -- Acquire transaction-scoped advisory lock for this (shop_id, idempotency_key) pair.
    -- This serializes concurrent requests using the same key across any purchase order in the shop
    -- before any row-level locks are taken.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext(p_shop_id::text),
        pg_catalog.hashtext(lower(v_clean_idempotency))
    );

    -- Lock purchase row deterministically
    SELECT *
    INTO v_purchase
    FROM public.purchases AS p
    WHERE p.id = p_purchase_id
      AND p.shop_id = p_shop_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase order does not belong to the requested shop';
    END IF;

    -- Recheck idempotency key AFTER acquiring advisory lock, purchase lock, and authorization
    SELECT pr.id, pr.purchase_id, pr.request_fingerprint, pr.received_at
    INTO v_existing_receipt
    FROM public.purchase_receipts AS pr
    WHERE pr.shop_id = p_shop_id
      AND lower(pr.idempotency_key) = lower(v_clean_idempotency)
    FOR SHARE;

    IF FOUND THEN
        -- Check if same purchase
        IF v_existing_receipt.purchase_id <> p_purchase_id THEN
            RAISE EXCEPTION 'Idempotency key was already used for a different purchase order';
        END IF;

        -- Check if identical payload fingerprint
        IF v_existing_receipt.request_fingerprint IS DISTINCT FROM v_payload_fingerprint THEN
            RAISE EXCEPTION 'Idempotency key reuse with different receipt payload';
        END IF;

        -- Re-evaluate current purchase status and counts for replay response
        SELECT
            COALESCE(SUM(ordered_quantity), 0),
            COALESCE(SUM(received_quantity), 0)
        INTO v_total_ordered, v_total_received
        FROM public.purchase_items
        WHERE purchase_id = p_purchase_id
          AND shop_id = p_shop_id;

        SELECT COUNT(*)::int
        INTO v_receipt_items_count
        FROM public.purchase_receipt_items
        WHERE purchase_receipt_id = v_existing_receipt.id;

        RETURN pg_catalog.jsonb_build_object(
            'id', v_existing_receipt.id,
            'purchase_id', p_purchase_id,
            'status', v_purchase.status,
            'items_received', v_receipt_items_count,
            'total_ordered', v_total_ordered,
            'total_received', v_total_received,
            'idempotent_replay', true,
            'received_at', v_existing_receipt.received_at
        );
    END IF;

    IF v_purchase.status = 'cancelled' THEN
        RAISE EXCEPTION 'Cannot receive items for a cancelled purchase order';
    END IF;

    IF v_purchase.status = 'received' THEN
        RAISE EXCEPTION 'Purchase order has already been fully received';
    END IF;

    -- Create receipt record with canonical payload fingerprint
    INSERT INTO public.purchase_receipts (
        purchase_id,
        shop_id,
        idempotency_key,
        request_fingerprint,
        notes,
        received_by
    )
    VALUES (
        p_purchase_id,
        p_shop_id,
        v_clean_idempotency,
        v_payload_fingerprint,
        p_notes,
        v_effective_actor_id
    )
    RETURNING id INTO v_receipt_id;

    -- Process receipt items in deterministic order by purchase_item_id to prevent deadlocks
    FOR v_item IN
        SELECT *
        FROM pg_catalog.jsonb_to_recordset(p_items) AS x(
            purchase_item_id uuid,
            quantity_received numeric,
            product_batch_id uuid,
            batch_reference text,
            manufactured_on date,
            expires_on date
        )
        ORDER BY x.purchase_item_id
    LOOP
        IF v_item.purchase_item_id IS NULL THEN
            RAISE EXCEPTION 'purchase_item_id is required for receipt item';
        END IF;

        v_quantity_to_receive := v_item.quantity_received;
        IF v_quantity_to_receive IS NULL
           OR v_quantity_to_receive <= 0
           OR v_quantity_to_receive <> pg_catalog.trunc(v_quantity_to_receive, 3)
           OR v_quantity_to_receive >= 100000000000 THEN
            RAISE EXCEPTION 'Received quantity must be positive and fit numeric(14, 3)';
        END IF;

        -- Lock purchase item row FOR UPDATE
        SELECT *
        INTO v_purchase_item
        FROM public.purchase_items AS pi
        WHERE pi.id = v_item.purchase_item_id
          AND pi.purchase_id = p_purchase_id
          AND pi.shop_id = p_shop_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Purchase item % not found in this purchase order', v_item.purchase_item_id;
        END IF;

        -- Over-receiving check
        IF (v_purchase_item.received_quantity + v_quantity_to_receive) > v_purchase_item.ordered_quantity THEN
            RAISE EXCEPTION 'Cannot receive % for product %, exceeds ordered quantity (%) by %',
                v_quantity_to_receive,
                v_purchase_item.product_id,
                v_purchase_item.ordered_quantity,
                (v_purchase_item.received_quantity + v_quantity_to_receive - v_purchase_item.ordered_quantity);
        END IF;

        v_unit_cost := v_purchase_item.unit_cost;
        v_product_batch_id := v_item.product_batch_id;
        v_batch_reference := v_item.batch_reference;
        v_manufactured_on := v_item.manufactured_on;
        v_expires_on := v_item.expires_on;

        -- Apply inventory stock movement using apply_stock_movement.
        -- Capture the resulting stock_movements record to directly retrieve product_batch_id.
        SELECT *
        INTO v_movement_record
        FROM public.apply_stock_movement(
            p_shop_id => p_shop_id,
            p_product_id => v_purchase_item.product_id,
            p_movement_type => 'stock_received',
            p_quantity_change => v_quantity_to_receive,
            p_actor_user_id => v_effective_actor_id,
            p_product_batch_id => v_product_batch_id,
            p_batch_reference => v_batch_reference,
            p_manufactured_on => v_manufactured_on,
            p_expires_on => v_expires_on,
            p_unit_cost => v_unit_cost,
            p_reference_type => 'purchases',
            p_reference_id => p_purchase_id,
            p_reason => pg_catalog.concat('Purchase receipt PO: ', v_purchase.purchase_order_number)
        );

        IF v_movement_record.product_batch_id IS NULL THEN
            RAISE EXCEPTION 'Failed to obtain batch allocation from stock movement';
        END IF;

        -- Update purchase item received quantity
        UPDATE public.purchase_items
        SET received_quantity = received_quantity + v_quantity_to_receive
        WHERE id = v_purchase_item.id;

        -- Record receipt item with the exact allocated batch ID
        INSERT INTO public.purchase_receipt_items (
            purchase_receipt_id,
            purchase_item_id,
            purchase_id,
            shop_id,
            product_id,
            product_batch_id,
            quantity_received,
            unit_cost
        )
        VALUES (
            v_receipt_id,
            v_purchase_item.id,
            p_purchase_id,
            p_shop_id,
            v_purchase_item.product_id,
            v_movement_record.product_batch_id,
            v_quantity_to_receive,
            v_unit_cost
        );

        v_receipt_items_count := v_receipt_items_count + 1;
    END LOOP;

    -- Evaluate resulting purchase status across all purchase items
    SELECT
        COALESCE(SUM(ordered_quantity), 0),
        COALESCE(SUM(received_quantity), 0)
    INTO v_total_ordered, v_total_received
    FROM public.purchase_items
    WHERE purchase_id = p_purchase_id
      AND shop_id = p_shop_id;

    IF v_total_received >= v_total_ordered THEN
        v_new_status := 'received';
    ELSIF v_total_received > 0 THEN
        v_new_status := 'partially_received';
    ELSE
        v_new_status := 'ordered';
    END IF;

    UPDATE public.purchases
    SET status = v_new_status
    WHERE id = p_purchase_id;

    RETURN pg_catalog.jsonb_build_object(
        'id', v_receipt_id,
        'purchase_id', p_purchase_id,
        'status', v_new_status,
        'items_received', v_receipt_items_count,
        'total_ordered', v_total_ordered,
        'total_received', v_total_received,
        'idempotent_replay', false
    );
END;
$$;

-----------------------------------------------------------------
-- 8. Enable Row Level Security
-----------------------------------------------------------------

ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_receipt_items ENABLE ROW LEVEL SECURITY;

-----------------------------------------------------------------
-- 9. Helper for RLS: can_view_purchases
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_view_purchases(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        -- Shop owner
        SELECT 1
        FROM public.shops AS s
        WHERE s.id = p_shop_id
          AND s.owner_id = auth.uid()
        UNION ALL
        -- Staff with purchases.view permission
        SELECT 1
        FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = auth.uid()
          AND sm.role = 'staff'
          AND (sm.permissions #> ARRAY['purchases', 'view']) = 'true'::jsonb
    );
$$;

-----------------------------------------------------------------
-- 10. RLS policies: Purchases & Items
-----------------------------------------------------------------

CREATE POLICY purchases_select_authorized
    ON public.purchases
    FOR SELECT
    USING (public.can_view_purchases(shop_id));

CREATE POLICY purchase_items_select_authorized
    ON public.purchase_items
    FOR SELECT
    USING (public.can_view_purchases(shop_id));

CREATE POLICY purchase_receipts_select_authorized
    ON public.purchase_receipts
    FOR SELECT
    USING (public.can_view_purchases(shop_id));

CREATE POLICY purchase_receipt_items_select_authorized
    ON public.purchase_receipt_items
    FOR SELECT
    USING (public.can_view_purchases(shop_id));

-----------------------------------------------------------------
-- 11. Realtime Publication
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
          AND tablename = 'purchases'
    ) THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.purchases;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'purchase_items'
    ) THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.purchase_items;
    END IF;
END;
$$;

-----------------------------------------------------------------
-- 12. Table and function privileges
-----------------------------------------------------------------

-- Revoke direct permissions from untrusted roles
REVOKE ALL PRIVILEGES ON TABLE public.purchases
    FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON TABLE public.purchase_items
    FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON TABLE public.purchase_receipts
    FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON TABLE public.purchase_receipt_items
    FROM PUBLIC, anon, authenticated, service_role;

-- Authenticated users can read through RLS
GRANT SELECT ON TABLE public.purchases TO authenticated;
GRANT SELECT ON TABLE public.purchase_items TO authenticated;
GRANT SELECT ON TABLE public.purchase_receipts TO authenticated;
GRANT SELECT ON TABLE public.purchase_receipt_items TO authenticated;

-- Service role read access
GRANT SELECT ON TABLE public.purchases TO service_role;
GRANT SELECT ON TABLE public.purchase_items TO service_role;
GRANT SELECT ON TABLE public.purchase_receipts TO service_role;
GRANT SELECT ON TABLE public.purchase_receipt_items TO service_role;

-- Revoke direct RPC execution from anon/authenticated
REVOKE ALL ON FUNCTION public.create_purchase_order(uuid, uuid, text, jsonb, text, uuid)
    FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.receive_purchase_order(uuid, uuid, jsonb, text, text, uuid)
    FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.prevent_purchase_receipt_mutation()
    FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_view_purchases(uuid)
    FROM PUBLIC, anon, authenticated, service_role;

-- Restrict RPC execution to backend service role
GRANT EXECUTE ON FUNCTION public.create_purchase_order(uuid, uuid, text, jsonb, text, uuid)
    TO service_role;

GRANT EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, jsonb, text, text, uuid)
    TO service_role;

GRANT EXECUTE ON FUNCTION public.can_view_purchases(uuid)
    TO authenticated, service_role;

-----------------------------------------------------------------
-- End of Migration 004
-----------------------------------------------------------------
