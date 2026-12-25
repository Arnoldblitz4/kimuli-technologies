-- Apply after deploying the updated submit-order function.
-- Existing orders remain in the database; they cannot be tracked through
-- the new access-code flow unless a code is issued separately.
alter table public.customer_orders
  add column if not exists tracking_token_hash text;

create index if not exists customer_orders_tracking_hash_idx
  on public.customer_orders (order_number, tracking_token_hash);
