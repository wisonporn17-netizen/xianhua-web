begin;
alter table public.video_sources add column if not exists preview_url text;
-- Membership entitlements must only be written by the trusted server.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update(email) on public.profiles to authenticated;
revoke insert, update, delete on public.subscriptions from anon, authenticated;
create table if not exists public.membership_payments (
  charge_id text primary key,
  user_id uuid not null references auth.users(id),
  amount integer not null check (amount = 5900),
  currency text not null check (currency = 'thb'),
  granted_until timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.membership_payments enable row level security;
revoke all on public.membership_payments from anon, authenticated;
grant all on public.membership_payments to service_role;

create or replace function public.apply_video_membership_payment(
  p_charge_id text, p_user_id uuid, p_amount integer, p_currency text
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare current_until timestamptz; next_until timestamptz;
begin
  if p_amount <> 5900 or p_currency <> 'thb' or p_charge_id !~ '^chrg_[A-Za-z0-9_]+$' then
    raise exception 'Invalid membership payment';
  end if;
  select premium_until into current_until from public.profiles where id = p_user_id for update;
  if not found then raise exception 'Profile not found'; end if;
  select granted_until into next_until from public.membership_payments where charge_id = p_charge_id and user_id = p_user_id;
  if found then return next_until; end if;
  next_until := greatest(now(), coalesce(current_until, now())) + interval '1 month';
  insert into public.membership_payments(charge_id, user_id, amount, currency, granted_until)
    values(p_charge_id, p_user_id, p_amount, p_currency, next_until);
  update public.profiles set is_premium = true, premium_until = next_until where id = p_user_id;
  insert into public.subscriptions(user_id, plan, status, started_at, expires_at)
    values(p_user_id, 'all', 'active', now(), next_until);
  return next_until;
end;
$$;
revoke all on function public.apply_video_membership_payment(text, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.apply_video_membership_payment(text, uuid, integer, text) to service_role;
commit;
