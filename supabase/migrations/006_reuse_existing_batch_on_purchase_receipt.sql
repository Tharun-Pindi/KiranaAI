
BEGIN;

DO $migration$
DECLARE
    v_function_definition text;
    v_old text;
    v_new text;
    v_occurrences integer;
    v_marker text := 'REUSE_EXISTING_BATCH_BY_REFERENCE';
    v_signature regprocedure;
BEGIN
    v_signature :=
        'public.apply_stock_movement(uuid,uuid,text,numeric,uuid,uuid,text,date,date,numeric,text,uuid,text)'
        ::regprocedure;

    v_function_definition := pg_catalog.pg_get_functiondef(v_signature);

    -- Make this migration safely repeatable.
    IF pg_catalog.strpos(v_function_definition, v_marker) > 0 THEN
        RAISE NOTICE 'Batch reuse logic is already installed.';
        RETURN;
    END IF;

    -- Use a unique single-line anchor instead of fragile multiline matching.
    v_old := 'IF p_quantity_change > 0 THEN';

    v_new := $new$
IF p_quantity_change > 0 THEN

        -- REUSE_EXISTING_BATCH_BY_REFERENCE
        -- Serialize receipts for the same shop/product/batch reference.
        IF p_product_batch_id IS NULL
           AND p_batch_reference IS NOT NULL THEN

            PERFORM pg_catalog.pg_advisory_xact_lock(
                pg_catalog.hashtextextended(
                    p_shop_id::text || ':' ||
                    p_product_id::text || ':' ||
                    pg_catalog.lower(p_batch_reference),
                    0
                )
            );

            SELECT pb.*
            INTO v_batch
            FROM public.product_batches AS pb
            WHERE pb.shop_id = p_shop_id
              AND pb.product_id = p_product_id
              AND pg_catalog.lower(pb.batch_reference) =
                  pg_catalog.lower(p_batch_reference)
            FOR UPDATE;

            IF FOUND THEN

                IF p_unit_cost IS NOT NULL
                   AND p_unit_cost <> v_batch.unit_purchase_cost THEN
                    RAISE EXCEPTION
                        'Batch reference % already exists with a different unit cost',
                        p_batch_reference;
                END IF;

                IF p_manufactured_on IS NOT NULL
                   AND p_manufactured_on IS DISTINCT FROM v_batch.manufactured_on THEN
                    RAISE EXCEPTION
                        'Batch reference % already exists with a different manufacturing date',
                        p_batch_reference;
                END IF;

                IF p_expires_on IS NOT NULL
                   AND p_expires_on IS DISTINCT FROM v_batch.expires_on THEN
                    RAISE EXCEPTION
                        'Batch reference % already exists with a different expiry date',
                        p_batch_reference;
                END IF;

                -- Reuse the existing batch through the original update branch.
                p_product_batch_id := v_batch.id;
                p_batch_reference := NULL;
                p_manufactured_on := NULL;
                p_expires_on := NULL;
            END IF;
        END IF;

    $new$;

    -- Require exactly one occurrence of the original branch.
    v_occurrences :=
        (
            pg_catalog.length(v_function_definition)
            - pg_catalog.length(
                pg_catalog.replace(v_function_definition, v_old, '')
            )
        ) / pg_catalog.length(v_old);

    IF v_occurrences <> 1 THEN
        RAISE EXCEPTION
            'Expected exactly one original positive-quantity branch; found %. Function was not modified.',
            v_occurrences;
    END IF;

    v_function_definition :=
        pg_catalog.replace(
            v_function_definition,
            v_old,
            v_new
        );

    EXECUTE v_function_definition;

    RAISE NOTICE 'Existing batch reuse logic installed successfully.';
END;
$migration$;

COMMIT;
