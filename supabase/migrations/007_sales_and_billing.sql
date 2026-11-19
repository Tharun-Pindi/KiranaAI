-- Migration 007: Sales & Billing (Redesigned)
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Run once, after Migration 006 (if present).
--
-- This migration introduces the sales domain: tables, RLS, helper functions,
-- and an atomic RPC for creating a sale.  It follows the conventions used in
-- migrations 003 and 004 (strict shop isolation, owner/staff permissions,
-- idempotency handling, and use of the existing apply_stock_movement RPC).

-----------------------------------------------------------------
-- 1. Tables
-----------------------------------------------------------------

-- Sales invoice header.  All monetary columns use numeric(14,2) to match the
-- precision of other financial tables (purchases, stock movements).  Tax is
-- fixed to zero for this initial release but the column is kept for future
-- GST support.
CREATE TABLE public.sales (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id            uuid NOT NULL,
    invoice_number     text NOT NULL
        CHECK (
            btrim(invoice_number) <> ''
            AND char_length(btrim(invoice_number)) <= 120
        ),
    sale_timestamp     timestamptz NOT NULL DEFAULT now(),

    subtotal           numeric(14,2) NOT NULL CHECK (subtotal >= 0),
    discount_amount    numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount         numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount = 0), -- tax = 0 for phase‑1
    total_amount       numeric(14,2) NOT NULL CHECK (total_amount >= 0),

    payment_method     text NOT NULL
        CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'other')),
    payment_status     text NOT NULL
        CHECK (payment_status IN ('paid', 'pending')),

    notes              text,
    created_by         uuid,

    idempotency_key    text NOT NULL
        CHECK (
            idempotency_key = lower(btrim(idempotency_key))
            AND char_length(idempotency_key) BETWEEN 1 AND 120
        ),
    request_fingerprint text NOT NULL,

    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT sales_shop_fk
        FOREIGN KEY (shop_id) REFERENCES public.shops(id) ON DELETE RESTRICT,
    CONSTRAINT sales_id_shop_unique UNIQUE (id, shop_id)
);

-- Idempotency key must be unique per shop.
CREATE UNIQUE INDEX idx_sales_shop_idempotency
    ON public.sales(shop_id, lower(idempotency_key));

-- Common look‑ups.
CREATE INDEX idx_sales_shop_timestamp
    ON public.sales(shop_id, sale_timestamp DESC);

-- Invoice number must be unique per shop (case‑insensitive, trimmed)
CREATE UNIQUE INDEX idx_sales_invoice_unique
    ON public.sales (shop_id, lower(btrim(invoice_number)));

-- Sale line items – snapshots of product data at the moment of sale.
CREATE TABLE public.sale_items (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    sale_id             uuid NOT NULL,
    shop_id             uuid NOT NULL,
    product_id          uuid NOT NULL,

    product_name        text NOT NULL,
    product_sku         text,
    unit                text NOT NULL,

    quantity            numeric(14,3) NOT NULL CHECK (quantity > 0),
    unit_selling_price  numeric(12,2) NOT NULL CHECK (unit_selling_price >= 0),
    unit_cost           numeric(12,2)
        CHECK (unit_cost IS NULL OR unit_cost >= 0),

    line_discount       numeric(14,2) NOT NULL DEFAULT 0 CHECK (line_discount >= 0),
    line_tax            numeric(14,2) NOT NULL DEFAULT 0 CHECK (line_tax = 0),
    line_total          numeric(14,2) NOT NULL CHECK (line_total >= 0),

    created_at          timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT sale_items_sale_fk
        FOREIGN KEY (sale_id, shop_id) REFERENCES public.sales(id, shop_id) ON DELETE CASCADE,
    CONSTRAINT sale_items_product_shop_fk
        FOREIGN KEY (product_id, shop_id) REFERENCES public.products(id, shop_id) ON DELETE RESTRICT
);

CREATE INDEX idx_sale_items_sale_id
    ON public.sale_items(sale_id);
CREATE INDEX idx_sale_items_product_id
    ON public.sale_items(product_id);

-----------------------------------------------------------------
-- 2. Helper function for RLS
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_view_sales(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        -- Shop owner
        SELECT 1 FROM public.shops AS s
        WHERE s.id = p_shop_id AND s.owner_id = auth.uid()
        UNION ALL
        -- Staff with sales.view permission
        SELECT 1 FROM public.shop_members AS sm
        WHERE sm.shop_id = p_shop_id
          AND sm.user_id = auth.uid()
          AND sm.role = 'staff'
          AND (sm.permissions #> ARRAY['sales','view']) = 'true'::jsonb
    );



$$;

-----------------------------------------------------------------
-- 3. RPC: create_sale(...)
-----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_sale(
    p_shop_id          uuid,
    p_invoice_number   text,
    p_items            jsonb,
    p_payment_method   text,
    p_payment_status   text,
    p_notes            text,
    p_idempotency_key  text,
    p_actor_user_id    uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_authenticated_user_id uuid;
    v_effective_actor_id    uuid;
    v_shop_owner_id         uuid;
    v_is_owner              boolean;
    v_staff_permissions     jsonb;
    v_permission_granted    boolean;
    v_clean_idempotency     text;
    v_clean_invoice_number  text;
    v_clean_payment_method  text;
    v_clean_payment_status  text;
    v_canonical_items       jsonb;
    v_canonical_payload     jsonb;
    v_payload_fingerprint   text;
    v_existing_sale         record;
    v_sale_id               uuid;
    v_total_subtotal        numeric(14,2) := 0;
    v_total_discount        numeric(14,2) := 0;
    v_total_tax             numeric(14,2) := 0; -- always 0 in phase‑1
    v_total_amount          numeric(14,2) := 0;
    v_seen_products         uuid[] := '{}';
    v_item                  record;
    v_product               record;
    v_line_subtotal         numeric(14,2);
    v_line_discount         numeric(14,2);
    v_line_total             numeric(14,2);
    v_weighted_unit_cost     numeric(12,2);
    v_allocated_qty          numeric;
    v_total_cost             numeric;
    v_mov                    public.stock_movements%ROWTYPE;
BEGIN
    -----------------------------------------------------------------
    -- Basic validation
    -----------------------------------------------------------------
    IF p_shop_id IS NULL THEN
        RAISE EXCEPTION 'Shop ID is required';
    END IF;

    IF p_invoice_number IS NULL OR btrim(p_invoice_number) = '' THEN
        RAISE EXCEPTION 'Invoice number is required';
    END IF;

    v_clean_invoice_number := btrim(p_invoice_number);

    IF char_length(v_clean_invoice_number) > 120 THEN
        RAISE EXCEPTION 'Invoice number must not exceed 120 characters';
    END IF;

    v_clean_payment_method := lower(btrim(COALESCE(p_payment_method, '')));
    IF v_clean_payment_method NOT IN (
        'cash', 'upi', 'card', 'bank_transfer', 'other'
    ) THEN
        RAISE EXCEPTION 'Invalid payment method';
    END IF;

    v_clean_payment_status := lower(btrim(COALESCE(p_payment_status, '')));
    IF v_clean_payment_status NOT IN ('paid', 'pending') THEN
        RAISE EXCEPTION 'Invalid payment status';
    END IF;

    IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'Idempotency key is required';
    END IF;

    v_clean_idempotency := lower(btrim(p_idempotency_key));

    IF char_length(v_clean_idempotency) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'Idempotency key must be 1-120 characters';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Sale must contain at least one item';
    END IF;

    -----------------------------------------------------------------
    -- Actor verification (must match auth.uid() when present)
    -----------------------------------------------------------------
    v_authenticated_user_id := auth.uid();
    IF v_authenticated_user_id IS NOT NULL THEN
        IF p_actor_user_id IS NOT NULL AND p_actor_user_id <> v_authenticated_user_id THEN
            RAISE EXCEPTION 'Actor does not match the authenticated user';
        END IF;
        v_effective_actor_id := v_authenticated_user_id;
    ELSE
        IF p_actor_user_id IS NULL THEN
            RAISE EXCEPTION 'Actor is required when no JWT is present';
        END IF;
        v_effective_actor_id := p_actor_user_id;
    END IF;

    -----------------------------------------------------------------
    -- Verify shop ownership / staff permissions (sales.create)
    -----------------------------------------------------------------
    SELECT s.owner_id INTO v_shop_owner_id
      FROM public.shops AS s
     WHERE s.id = p_shop_id
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shop does not exist';
    END IF;
    v_is_owner := v_shop_owner_id = v_effective_actor_id;

    IF NOT v_is_owner THEN
        SELECT sm.permissions INTO v_staff_permissions
          FROM public.shop_members AS sm
         WHERE sm.shop_id = p_shop_id
           AND sm.user_id = v_effective_actor_id
           AND sm.role = 'staff'
         FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Actor is neither the shop owner nor active staff';
        END IF;
        v_permission_granted := COALESCE(
            (v_staff_permissions #> ARRAY['sales','create']) = 'true'::jsonb,
            false);
        IF NOT v_permission_granted THEN
            RAISE EXCEPTION 'Staff member lacks permission to create sales';
        END IF;
    END IF;

    -----------------------------------------------------------------
    -- Idempotency lock. The fingerprint is computed after validation.
    -----------------------------------------------------------------
    PERFORM pg_advisory_xact_lock(
        hashtext(p_shop_id::text),
        hashtext(v_clean_idempotency)
    );

    -- Validate item structure before checking for an idempotent replay.
    -- This does not inspect current product state.
    -----------------------------------------------------------------
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items) AS x(
            product_id uuid,
            quantity numeric,
            line_discount numeric
        )
        ORDER BY x.product_id
    LOOP
        IF v_item.product_id IS NULL THEN
            RAISE EXCEPTION 'Item product_id is required';
        END IF;

        IF v_item.product_id = ANY(v_seen_products) THEN
            RAISE EXCEPTION 'Duplicate product ID % in sale', v_item.product_id;
        END IF;
        v_seen_products := array_append(v_seen_products, v_item.product_id);

        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Quantity must be positive for product %', v_item.product_id;
        END IF;

        IF v_item.quantity <> trunc(v_item.quantity, 3)
           OR v_item.quantity >= 100000000000 THEN
            RAISE EXCEPTION
                'Quantity must have at most 3 decimal places and be below 100000000000 for product %',
                v_item.product_id;
        END IF;

        IF v_item.line_discount IS NOT NULL THEN
            IF v_item.line_discount < 0
               OR v_item.line_discount <> trunc(v_item.line_discount, 2)
               OR v_item.line_discount >= 1000000000000 THEN
                RAISE EXCEPTION 'Invalid line discount for product %',
                    v_item.product_id;
            END IF;
        END IF;
    END LOOP;

    -- Reset for the product-validation pass on a new sale.
    v_seen_products := '{}'::uuid[];

    -- Build a canonical item array. Product order and JSON key order
    -- do not affect the idempotency fingerprint.
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', x.product_id,
                'quantity', x.quantity::numeric(14,3),
                'line_discount', COALESCE(x.line_discount, 0)::numeric(14,2)
            )
            ORDER BY x.product_id
        ),
        '[]'::jsonb
    )
    INTO v_canonical_items
    FROM jsonb_to_recordset(p_items) AS x(
        product_id uuid,
        quantity numeric,
        line_discount numeric
    );

    v_canonical_payload := jsonb_build_object(
        'invoice_number', v_clean_invoice_number,
        'items', v_canonical_items,
        'payment_method', v_clean_payment_method,
        'payment_status', v_clean_payment_status,
        'notes', p_notes
    );

    v_payload_fingerprint := md5(v_canonical_payload::text);

    SELECT
        id,
        invoice_number,
        subtotal,
        discount_amount,
        tax_amount,
        total_amount,
        request_fingerprint
    INTO v_existing_sale
    FROM public.sales
    WHERE shop_id = p_shop_id
      AND lower(idempotency_key) = v_clean_idempotency
    FOR SHARE;

    IF FOUND THEN
        IF v_existing_sale.request_fingerprint
           IS DISTINCT FROM v_payload_fingerprint THEN
            RAISE EXCEPTION 'Idempotency key reuse with different payload';
        END IF;

        RETURN jsonb_build_object(
            'id', v_existing_sale.id,
            'invoice_number', v_existing_sale.invoice_number,
            'subtotal', v_existing_sale.subtotal,
            'discount', v_existing_sale.discount_amount,
            'tax', v_existing_sale.tax_amount,
            'total', v_existing_sale.total_amount,
            'idempotent_replay', true
        );
    END IF;

    -----------------------------------------------------------------
    -- First pass: validate items, lock products, compute totals
    -----------------------------------------------------------------
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items) AS x(
            product_id uuid,
            quantity numeric,
            line_discount numeric
        )
        ORDER BY x.product_id
    LOOP
        IF v_item.product_id IS NULL THEN
            RAISE EXCEPTION 'Item product_id is required';
        END IF;

        IF v_item.product_id = ANY(v_seen_products) THEN
            RAISE EXCEPTION 'Duplicate product ID % in sale', v_item.product_id;
        END IF;
        v_seen_products := array_append(v_seen_products, v_item.product_id);

        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Quantity must be positive for product %', v_item.product_id;
        END IF;

        IF v_item.quantity <> trunc(v_item.quantity, 3)
           OR v_item.quantity >= 100000000000 THEN
            RAISE EXCEPTION
                'Quantity must have at most 3 decimal places and be below 100000000000 for product %',
                v_item.product_id;
        END IF;

        IF v_item.line_discount IS NOT NULL THEN
            IF v_item.line_discount < 0 THEN
                RAISE EXCEPTION
                    'Line discount must be non-negative for product %',
                    v_item.product_id;
            END IF;

            IF v_item.line_discount <> trunc(v_item.line_discount, 2) THEN
                RAISE EXCEPTION
                    'Line discount cannot have more than 2 decimal places for product %',
                    v_item.product_id;
            END IF;

            IF v_item.line_discount >= 1000000000000 THEN
                RAISE EXCEPTION 'Line discount is too large for product %',
                    v_item.product_id;
            END IF;
        END IF;

        v_line_discount := COALESCE(v_item.line_discount, 0);

        SELECT p.id, p.name, p.sku, p.unit, p.is_archived, p.selling_price
          INTO v_product
          FROM public.products AS p
         WHERE p.id = v_item.product_id
           AND p.shop_id = p_shop_id
         FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product % does not belong to shop', v_item.product_id;
        END IF;
        IF v_product.is_archived THEN
            RAISE EXCEPTION 'Product % is archived and cannot be sold', v_item.product_id;
        END IF;
        IF v_product.selling_price IS NULL OR v_product.selling_price < 0 THEN
            RAISE EXCEPTION 'Invalid selling price for product %', v_item.product_id;
        END IF;

        v_line_subtotal := (v_item.quantity * v_product.selling_price)::numeric(14,2);
        IF v_line_discount > v_line_subtotal THEN
            RAISE EXCEPTION 'Discount cannot exceed line subtotal for product %', v_item.product_id;
        END IF;

        v_line_total := v_line_subtotal - v_line_discount;
        v_total_subtotal := v_total_subtotal + v_line_subtotal;
        v_total_discount := v_total_discount + v_line_discount;
        v_total_amount := v_total_amount + v_line_total;
    END LOOP;

    -- Insert sale header (totals are now known)
    -----------------------------------------------------------------
    INSERT INTO public.sales (
        shop_id, invoice_number, sale_timestamp,
        subtotal, discount_amount, tax_amount, total_amount,
        payment_method, payment_status, notes,
        created_by, idempotency_key, request_fingerprint
    ) VALUES (
        p_shop_id, v_clean_invoice_number, now(),
        v_total_subtotal, v_total_discount, v_total_tax, v_total_amount,
        v_clean_payment_method, v_clean_payment_status, p_notes,
        v_effective_actor_id, v_clean_idempotency, v_payload_fingerprint
    ) RETURNING id INTO v_sale_id;

    -----------------------------------------------------------------
    -----------------------------------------------------------------
    -- Second pass: deduct stock and insert line items
    -----------------------------------------------------------------
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items) AS x(
            product_id uuid,
            quantity numeric,
            line_discount numeric
        )
        ORDER BY x.product_id
    LOOP
        -- Reset allocation totals for each product.
        v_allocated_qty := 0;
        v_total_cost := 0;
        v_weighted_unit_cost := NULL;
        v_line_discount := COALESCE(v_item.line_discount, 0);

        -- Retrieve the locked product's current details.
        SELECT p.name, p.sku, p.unit, p.selling_price
          INTO v_product
          FROM public.products AS p
         WHERE p.id = v_item.product_id
           AND p.shop_id = p_shop_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product % does not belong to shop', v_item.product_id;
        END IF;

        -- Recalculate using the database selling price.
        v_line_subtotal := (v_item.quantity * v_product.selling_price)::numeric(14,2);
        v_line_total := v_line_subtotal - v_line_discount;

        -- Deduct stock and process every FEFO batch movement.
        FOR v_mov IN
            SELECT *
            FROM public.apply_stock_movement(
                p_shop_id           => p_shop_id,
                p_product_id        => v_item.product_id,
                p_movement_type     => 'sale_deduction',
                p_quantity_change   => -v_item.quantity,
                p_actor_user_id     => v_effective_actor_id,
                p_product_batch_id  => NULL,
                p_batch_reference   => NULL,
                p_manufactured_on   => NULL,
                p_expires_on        => NULL,
                p_unit_cost         => NULL,
                p_reference_type    => 'sales',
                p_reference_id      => v_sale_id,
                p_reason            => concat('Sale invoice: ', v_clean_invoice_number)
            )
        LOOP
            IF v_mov.product_batch_id IS NULL THEN
                RAISE EXCEPTION 'Stock movement has no batch for product %', v_item.product_id;
            END IF;

            IF v_mov.unit_cost IS NULL THEN
                RAISE EXCEPTION 'Batch cost is missing for product %', v_item.product_id;
            END IF;

            v_allocated_qty := v_allocated_qty + abs(v_mov.quantity_change);
            v_total_cost := v_total_cost
                + (abs(v_mov.quantity_change) * v_mov.unit_cost);
        END LOOP;

        IF v_allocated_qty <> v_item.quantity THEN
            RAISE EXCEPTION
                'Allocated quantity % does not match requested % for product %',
                v_allocated_qty, v_item.quantity, v_item.product_id;
        END IF;

        IF v_allocated_qty <= 0 THEN
            RAISE EXCEPTION 'No stock was allocated for product %', v_item.product_id;
        END IF;

        -- Weighted-average cost from all consumed batches.
        v_weighted_unit_cost :=
            (v_total_cost / v_allocated_qty)::numeric(12,2);

        -- Insert historical product and pricing snapshot.
        INSERT INTO public.sale_items (
            sale_id, shop_id, product_id,
            product_name, product_sku, unit,
            quantity, unit_selling_price, unit_cost,
            line_discount, line_tax, line_total
        ) VALUES (
            v_sale_id, p_shop_id, v_item.product_id,
            v_product.name, v_product.sku, v_product.unit,
            v_item.quantity, v_product.selling_price, v_weighted_unit_cost,
            v_line_discount, 0, v_line_total
        );
    END LOOP;

    RETURN jsonb_build_object(
        'id', v_sale_id,
        'invoice_number', v_clean_invoice_number,
        'subtotal', v_total_subtotal,
        'discount', v_total_discount,
        'tax', v_total_tax,
        'total', v_total_amount,
        'idempotent_replay', false
    );



END;
$$;

-----------------------------------------------------------------
-- 4. Row Level Security (RLS) and policies
-----------------------------------------------------------------

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY sales_select_authorized
    ON public.sales
    FOR SELECT
    USING (public.can_view_sales(shop_id));

CREATE POLICY sale_items_select_authorized
    ON public.sale_items
    FOR SELECT
    USING (public.can_view_sales(shop_id));

-- No write policies – all inserts/updates go through the RPC.

-----------------------------------------------------------------
-- 5. Privileges
-----------------------------------------------------------------

-- Revoke direct write access from all untrusted roles.
REVOKE ALL ON TABLE public.sales FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.sale_items FROM PUBLIC, anon, authenticated, service_role;

-- Allow read access via RLS for authenticated users.
GRANT SELECT ON TABLE public.sales TO authenticated;
GRANT SELECT ON TABLE public.sale_items TO authenticated;

-- Service role needs read access for internal processes.
GRANT SELECT ON TABLE public.sales TO service_role;
GRANT SELECT ON TABLE public.sale_items TO service_role;

-- Restrict the RLS helper to roles that need to evaluate sales visibility.
REVOKE ALL ON FUNCTION public.can_view_sales(uuid)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_sales(uuid)
    TO authenticated, service_role;

-- Restrict sale creation RPC execution to the backend service role.
REVOKE ALL ON FUNCTION public.create_sale(uuid, text, jsonb, text, text, text, text, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_sale(uuid, text, jsonb, text, text, text, text, uuid)
    TO service_role;

-----------------------------------------------------------------
-- End of Migration 007 (Redesigned)
-----------------------------------------------------------------
