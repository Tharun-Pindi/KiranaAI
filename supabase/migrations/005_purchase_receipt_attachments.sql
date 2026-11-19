
-- 005_purchase_receipt_attachments.sql
-- Migration to add attachment metadata for purchase receipts.
-- Stores references to documents uploaded to the private Supabase Storage bucket `purchase-receipts`.

create schema if not exists public;

-- Required for the composite foreign key below.
-- purchase_receipts already has UNIQUE (id, shop_id), but that does not
-- satisfy a foreign key referencing (id, purchase_id, shop_id).
ALTER TABLE public.purchase_receipts
  ADD CONSTRAINT purchase_receipts_id_purchase_shop_unique
  UNIQUE (id, purchase_id, shop_id);

-- Purchase receipt attachment metadata.
create table if not exists public.purchase_receipt_attachments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  purchase_id uuid not null,
  receipt_id uuid not null,
  file_name text not null,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null,
  uploaded_by uuid,
  created_at timestamptz not null default now(),

  -- Foreign keys ensuring shop-level isolation.
  constraint fk_pras_shop
    foreign key (shop_id)
    references public.shops(id)
    on delete cascade,

  constraint fk_pras_purchase
    foreign key (purchase_id, shop_id)
    references public.purchases(id, shop_id)
    on delete cascade,

  constraint fk_pras_receipt
    foreign key (receipt_id, purchase_id, shop_id)
    references public.purchase_receipts(id, purchase_id, shop_id)
    on delete cascade,

  -- Foreign key for uploaded_by.
  constraint fk_pras_uploaded_by
    foreign key (uploaded_by)
    references auth.users(id)
    on delete set null,

  -- MIME type whitelist.
  constraint chk_mime_type
    check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),

  -- Maximum file size: 10 MiB.
  constraint chk_size_bytes
    check (size_bytes > 0 and size_bytes <= 10485760)
);

-- Unique storage path per attachment.
create unique index if not exists idx_pras_storage_path
  on public.purchase_receipt_attachments (storage_path);

-- Indexes for common lookups.
create index if not exists idx_pras_shop
  on public.purchase_receipt_attachments (shop_id);

create index if not exists idx_pras_purchase
  on public.purchase_receipt_attachments (purchase_id);

create index if not exists idx_pras_receipt
  on public.purchase_receipt_attachments (receipt_id);

-- Row Level Security enabled.
alter table public.purchase_receipt_attachments enable row level security;

-- Revoke access from public roles.
revoke all on public.purchase_receipt_attachments
  from public, anon, authenticated;

-- No policies are defined here; service_role is the trusted backend.

-- The corresponding private storage bucket must be created manually
-- via the Supabase dashboard:
-- Bucket name: purchase-receipts
-- Public access: disabled
