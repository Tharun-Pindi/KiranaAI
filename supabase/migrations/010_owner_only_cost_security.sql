-- Migration 010: Owner-Only Purchase Cost Security and Confidentiality

-- This migration adds a flag to indicate whether a product's purchase cost is configured
-- and revokes all SELECT access (both table‑level and column‑level) for the `authenticated`
-- role on cost‑sensitive tables. Existing Row‑Level Security (RLS) policies are left
-- untouched, and existing `service_role` privileges are preserved.

BEGIN;

-- 1. Add the configuration flag to public.products (if it does not already exist)
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS purchase_cost_configured BOOLEAN NOT NULL DEFAULT FALSE;

-- Conservative back‑fill: set the flag only for rows where purchase_cost is non‑zero
-- and the flag is currently FALSE (so the migration is safe to re‑run)
UPDATE public.products
    SET purchase_cost_configured = TRUE
    WHERE purchase_cost <> 0 AND purchase_cost_configured = FALSE;

-- 2. Revoke table‑level SELECT from the `authenticated` role on all cost‑sensitive tables
REVOKE SELECT ON TABLE public.products FROM authenticated;
REVOKE SELECT ON TABLE public.product_batches FROM authenticated;
REVOKE SELECT ON TABLE public.stock_movements FROM authenticated;
REVOKE SELECT ON TABLE public.product_suppliers FROM authenticated;
REVOKE SELECT ON TABLE public.purchases FROM authenticated;
REVOKE SELECT ON TABLE public.purchase_items FROM authenticated;
REVOKE SELECT ON TABLE public.purchase_receipt_items FROM authenticated;

-- 3. Revoke any explicit column‑level SELECT grants for the sensitive columns
REVOKE SELECT (purchase_cost, purchase_cost_configured) ON public.products FROM authenticated;
REVOKE SELECT (unit_purchase_cost) ON public.product_batches FROM authenticated;
REVOKE SELECT (unit_cost) ON public.stock_movements FROM authenticated;
REVOKE SELECT (last_purchase_cost) ON public.product_suppliers FROM authenticated;
REVOKE SELECT (total_amount) ON public.purchases FROM authenticated;
REVOKE SELECT (unit_cost, line_total) ON public.purchase_items FROM authenticated;
REVOKE SELECT (unit_cost) ON public.purchase_receipt_items FROM authenticated;

COMMIT;

-- Verification queries (run after applying the migration):
-- a) Table‑level SELECT privileges for `authenticated`
--    SELECT table_name, privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'authenticated' AND privilege_type = 'SELECT';
-- b) Column‑level SELECT privileges for `authenticated`
--    SELECT table_name, column_name FROM information_schema.column_privileges
--    WHERE grantee = 'authenticated' AND privilege_type = 'SELECT';
-- c) RLS status for each table
--    SELECT relname, relrowsecurity FROM pg_class WHERE relname IN (
--        'products','product_batches','stock_movements','product_suppliers','purchases','purchase_items','purchase_receipt_items');
-- d) Service_role access sanity check (should have SELECT/INSERT/UPDATE/DELETE as needed)
--    SELECT table_name, privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'service_role' AND table_name IN (
--        'products','product_batches','stock_movements','product_suppliers','purchases','purchase_items','purchase_receipt_items');
