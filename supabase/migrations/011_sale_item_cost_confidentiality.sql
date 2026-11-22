-- Keep sale item purchase costs private from authenticated database clients.
-- Owner-only server reads continue through the server's service_role client.

BEGIN;

REVOKE SELECT ON TABLE public.sale_items FROM authenticated;
REVOKE SELECT (unit_cost) ON public.sale_items FROM authenticated;

GRANT SELECT (
    id,
    sale_id,
    shop_id,
    product_id,
    product_name,
    product_sku,
    unit,
    quantity,
    unit_selling_price,
    line_discount,
    line_tax,
    line_total,
    created_at
) ON TABLE public.sale_items TO authenticated;

COMMIT;
