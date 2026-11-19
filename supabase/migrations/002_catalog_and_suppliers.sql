
-- Migration 002: Catalog and Suppliers
-- KiranaAI
-- PostgreSQL / Supabase
--
-- Creates:
--   categories
--   products
--   suppliers
--   product_suppliers
--
-- Security:
--   Shop members can read their shop's catalog.
--   Writes are performed through the backend API.
--   The backend must verify membership and staff permissions.
--
-- Run once, after Migration 001.

-----------------------------------------------------------------
-- 1. Categories
-----------------------------------------------------------------

CREATE TABLE public.categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE CASCADE,

    name text NOT NULL
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),

    description text,

    color text,

    is_active boolean NOT NULL DEFAULT true,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT categories_id_shop_unique
        UNIQUE (id, shop_id)
);

CREATE UNIQUE INDEX idx_categories_shop_name
    ON public.categories(shop_id, lower(btrim(name)));

CREATE INDEX idx_categories_shop_id
    ON public.categories(shop_id);

-----------------------------------------------------------------
-- 2. Products
-----------------------------------------------------------------

CREATE TABLE public.products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE CASCADE,

    category_id uuid,

    name text NOT NULL
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),

    description text,

    sku text,

    barcode text,

    unit text NOT NULL DEFAULT 'piece'
        CHECK (char_length(btrim(unit)) BETWEEN 1 AND 40),

    selling_price numeric(12, 2) NOT NULL DEFAULT 0
        CHECK (selling_price >= 0),

    purchase_cost numeric(12, 2) NOT NULL DEFAULT 0
        CHECK (purchase_cost >= 0),

    min_stock_level numeric(14, 3) NOT NULL DEFAULT 0
        CHECK (min_stock_level >= 0),

    image_url text,

    is_archived boolean NOT NULL DEFAULT false,

    archived_at timestamptz,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT products_id_shop_unique
        UNIQUE (id, shop_id),

    CONSTRAINT products_category_shop_fk
        FOREIGN KEY (category_id, shop_id)
        REFERENCES public.categories(id, shop_id)
        ON DELETE RESTRICT,

    CONSTRAINT products_sku_not_empty
        CHECK (sku IS NULL OR char_length(btrim(sku)) > 0),

    CONSTRAINT products_barcode_not_empty
        CHECK (barcode IS NULL OR char_length(btrim(barcode)) > 0),

    CONSTRAINT products_archive_timestamp_check
        CHECK (
            (is_archived = false AND archived_at IS NULL)
            OR
            (is_archived = true AND archived_at IS NOT NULL)
        )
);

-- SKU must be unique within a shop when provided.
CREATE UNIQUE INDEX idx_products_shop_sku
    ON public.products(shop_id, lower(btrim(sku)))
    WHERE sku IS NOT NULL;

-- Barcode must be unique within a shop when provided.
CREATE UNIQUE INDEX idx_products_shop_barcode
    ON public.products(shop_id, btrim(barcode))
    WHERE barcode IS NOT NULL;

CREATE INDEX idx_products_shop_id
    ON public.products(shop_id);

CREATE INDEX idx_products_category_id
    ON public.products(category_id);

CREATE INDEX idx_products_shop_name
    ON public.products(shop_id, name);

CREATE INDEX idx_products_shop_archived
    ON public.products(shop_id, is_archived);

-----------------------------------------------------------------
-- 3. Suppliers
-----------------------------------------------------------------

CREATE TABLE public.suppliers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE CASCADE,

    name text NOT NULL
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),

    contact_person text,

    email text,

    phone text,

    address text,

    tax_identifier text,

    notes text,

    is_active boolean NOT NULL DEFAULT true,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT suppliers_id_shop_unique
        UNIQUE (id, shop_id)
);

CREATE INDEX idx_suppliers_shop_id
    ON public.suppliers(shop_id);

CREATE INDEX idx_suppliers_shop_name
    ON public.suppliers(shop_id, name);

CREATE INDEX idx_suppliers_shop_active
    ON public.suppliers(shop_id, is_active);

-----------------------------------------------------------------
-- 4. Product-Supplier relationships
-----------------------------------------------------------------

CREATE TABLE public.product_suppliers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shop_id uuid NOT NULL
        REFERENCES public.shops(id) ON DELETE CASCADE,

    product_id uuid NOT NULL,

    supplier_id uuid NOT NULL,

    supplier_sku text,

    last_purchase_cost numeric(12, 2)
        CHECK (
            last_purchase_cost IS NULL
            OR last_purchase_cost >= 0
        ),

    lead_time_days integer
        CHECK (
            lead_time_days IS NULL
            OR lead_time_days >= 0
        ),

    is_preferred boolean NOT NULL DEFAULT false,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT product_suppliers_product_fk
        FOREIGN KEY (product_id, shop_id)
        REFERENCES public.products(id, shop_id)
        ON DELETE CASCADE,

    CONSTRAINT product_suppliers_supplier_fk
        FOREIGN KEY (supplier_id, shop_id)
        REFERENCES public.suppliers(id, shop_id)
        ON DELETE CASCADE,

    CONSTRAINT product_suppliers_unique
        UNIQUE (product_id, supplier_id)
);

CREATE INDEX idx_product_suppliers_shop_id
    ON public.product_suppliers(shop_id);

CREATE INDEX idx_product_suppliers_supplier_id
    ON public.product_suppliers(supplier_id);

CREATE INDEX idx_product_suppliers_product_id
    ON public.product_suppliers(product_id);

-- A product can have only one preferred supplier.
CREATE UNIQUE INDEX idx_product_suppliers_preferred
    ON public.product_suppliers(product_id)
    WHERE is_preferred = true;

-----------------------------------------------------------------
-- 5. Updated-at triggers
-----------------------------------------------------------------

-- Reuse set_updated_at() created in Migration 001.

CREATE TRIGGER trg_categories_updated_at
    BEFORE UPDATE ON public.categories
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON public.products
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_suppliers_updated_at
    BEFORE UPDATE ON public.suppliers
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_product_suppliers_updated_at
    BEFORE UPDATE ON public.product_suppliers
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-----------------------------------------------------------------
-- 6. Enable Row Level Security
-----------------------------------------------------------------

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_suppliers ENABLE ROW LEVEL SECURITY;

-----------------------------------------------------------------
-- 7. RLS policies: Categories
-----------------------------------------------------------------

CREATE POLICY categories_select_member
    ON public.categories
    FOR SELECT
    USING (public.is_shop_member(shop_id));

-----------------------------------------------------------------
-- 8. RLS policies: Products
-----------------------------------------------------------------

CREATE POLICY products_select_member
    ON public.products
    FOR SELECT
    USING (public.is_shop_member(shop_id));

-----------------------------------------------------------------
-- 9. RLS policies: Suppliers
-----------------------------------------------------------------

CREATE POLICY suppliers_select_member
    ON public.suppliers
    FOR SELECT
    USING (public.is_shop_member(shop_id));

-----------------------------------------------------------------
-- 10. RLS policies: Product-Supplier relationships
-----------------------------------------------------------------

CREATE POLICY product_suppliers_select_member
    ON public.product_suppliers
    FOR SELECT
    USING (public.is_shop_member(shop_id));

-----------------------------------------------------------------
-- 11. Table privilege restrictions
-----------------------------------------------------------------

-- Remove direct access from untrusted roles.
REVOKE ALL PRIVILEGES ON TABLE public.categories
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.products
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.suppliers
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.product_suppliers
    FROM PUBLIC, anon, authenticated;

-- Authenticated shop members can read catalog information.
GRANT SELECT ON TABLE public.categories TO authenticated;
GRANT SELECT ON TABLE public.products TO authenticated;
GRANT SELECT ON TABLE public.suppliers TO authenticated;
GRANT SELECT ON TABLE public.product_suppliers TO authenticated;

-- No direct INSERT, UPDATE or DELETE grants.
-- Catalog writes must go through the authenticated backend API.
-- The backend must verify shop membership and staff permissions.

-----------------------------------------------------------------
-- End of Migration 002
-----------------------------------------------------------------
