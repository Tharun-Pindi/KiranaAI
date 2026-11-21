-- Allow archived product SKUs and barcodes to be reused.
-- Active products must still have unique identifiers within each shop.

BEGIN;

DROP INDEX IF EXISTS public.idx_products_shop_sku;

CREATE UNIQUE INDEX idx_products_shop_sku
    ON public.products (shop_id, lower(btrim(sku)))
    WHERE sku IS NOT NULL
      AND is_archived = false;

DROP INDEX IF EXISTS public.idx_products_shop_barcode;

CREATE UNIQUE INDEX idx_products_shop_barcode
    ON public.products (shop_id, btrim(barcode))
    WHERE barcode IS NOT NULL
      AND is_archived = false;

COMMIT;
