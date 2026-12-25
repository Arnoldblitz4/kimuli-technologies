-- KIMULI administrator policies.
-- Apply only after creating the admin's Supabase Auth user.
create or replace function public.is_kimuli_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = auth.uid() and active = true
  );
$$;

revoke all on function public.is_kimuli_admin() from public, anon;
grant execute on function public.is_kimuli_admin() to authenticated;

grant select, update on public.customer_orders to authenticated;
grant select, insert, update on public.quotes to authenticated;
grant select, insert, update on public.invoices to authenticated;
grant select on public.order_events, public.payments to authenticated;

drop policy if exists "kimuli admins read orders" on public.customer_orders;
create policy "kimuli admins read orders" on public.customer_orders
for select to authenticated using (public.is_kimuli_admin());

drop policy if exists "kimuli admins update orders" on public.customer_orders;
create policy "kimuli admins update orders" on public.customer_orders
for update to authenticated using (public.is_kimuli_admin()) with check (public.is_kimuli_admin());

drop policy if exists "kimuli admins manage quotes" on public.quotes;
create policy "kimuli admins manage quotes" on public.quotes
for all to authenticated using (public.is_kimuli_admin()) with check (public.is_kimuli_admin());

drop policy if exists "kimuli admins manage invoices" on public.invoices;
create policy "kimuli admins manage invoices" on public.invoices
for all to authenticated using (public.is_kimuli_admin()) with check (public.is_kimuli_admin());

drop policy if exists "kimuli admins read events" on public.order_events;
create policy "kimuli admins read events" on public.order_events
for select to authenticated using (public.is_kimuli_admin());

drop policy if exists "kimuli admins read payments" on public.payments;
create policy "kimuli admins read payments" on public.payments
for select to authenticated using (public.is_kimuli_admin());
