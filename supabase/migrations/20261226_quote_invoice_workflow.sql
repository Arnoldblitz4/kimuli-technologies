-- KIMULI quote approval, invoice lifecycle and operational event logging.
-- Additive migration: preserves existing rows, primary keys and foreign keys.

alter table public.quotes
  add column if not exists approval_token_hash text,
  add column if not exists issued_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists declined_at timestamptz;

alter table public.invoices
  add column if not exists issued_at timestamptz,
  add column if not exists paid_at timestamptz,
  add column if not exists payment_instructions text;

create index if not exists quotes_order_created_idx
  on public.quotes (order_id, created_at desc);

create index if not exists quotes_approval_token_hash_idx
  on public.quotes (approval_token_hash)
  where approval_token_hash is not null;

create index if not exists invoices_order_created_idx
  on public.invoices (order_id, created_at desc);

create index if not exists payments_invoice_created_idx
  on public.payments (invoice_id, created_at desc);

-- Admin actions will append audit events and manage payment records.
grant insert on public.order_events to authenticated;
grant insert, update on public.payments to authenticated;

drop policy if exists "kimuli admins insert events" on public.order_events;
create policy "kimuli admins insert events" on public.order_events
for insert to authenticated
with check (public.is_kimuli_admin());

drop policy if exists "kimuli admins manage payments" on public.payments;
create policy "kimuli admins manage payments" on public.payments
for all to authenticated
using (public.is_kimuli_admin())
with check (public.is_kimuli_admin());
