-- Migration 012: Restrict Direct Client Storage Access to purchase-receipts
-- SEC-COMP-02: Row Level Security defense-in-depth on storage.objects.
--
-- Restricts direct client access (authenticated and anon) to the private
-- 'purchase-receipts' bucket via an AS RESTRICTIVE policy.
--
-- Access is mediated entirely by the server using signed upload and download URLs
-- via the trusted service_role client.

BEGIN;

DROP POLICY IF EXISTS "purchase_receipts_restrict_direct_client_access"
ON storage.objects;

CREATE POLICY "purchase_receipts_restrict_direct_client_access"
ON storage.objects
AS RESTRICTIVE
FOR ALL
TO authenticated, anon
USING (bucket_id <> 'purchase-receipts')
WITH CHECK (bucket_id <> 'purchase-receipts');

COMMIT;
