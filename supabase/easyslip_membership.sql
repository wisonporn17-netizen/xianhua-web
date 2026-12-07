-- Apply after membership_59.sql. Stores transaction references, never slip images.
begin;
create table if not exists public.membership_slip_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  amount integer not null default 5900 check (amount = 5900),
  status text not null default 'pending' check (status in ('pending','verifying','paid')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  verification_nonce uuid,
  verification_until timestamptz,
  granted_until timestamptz
);
create index if not exists membership_slip_orders_user_created on public.membership_slip_orders(user_id,created_at desc);
create table if not exists public.membership_slip_receipts (
  transaction_key text primary key,
  order_id uuid not null unique references public.membership_slip_orders(id),
  user_id uuid not null references auth.users(id),
  transferred_at timestamptz not null,
  amount integer not null check(amount=5900),
  created_at timestamptz not null default now()
);
alter table public.membership_slip_orders enable row level security;
alter table public.membership_slip_receipts enable row level security;
revoke all on public.membership_slip_orders, public.membership_slip_receipts from anon, authenticated;
grant all on public.membership_slip_orders, public.membership_slip_receipts to service_role;

create or replace function public.create_slip_membership_order(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.membership_slip_orders; n integer;
begin
  perform 1 from public.profiles where id=p_user_id for update;
  if not found then raise exception 'profile_missing'; end if;
  select * into o from public.membership_slip_orders where user_id=p_user_id and status in ('pending','verifying') and expires_at>now() order by created_at desc limit 1;
  if found then return to_jsonb(o); end if;
  select count(*) into n from public.membership_slip_orders where user_id=p_user_id and created_at>now()-interval '1 hour';
  if n>=5 then raise exception 'order_rate_limit'; end if;
  insert into public.membership_slip_orders(user_id) values(p_user_id) returning * into o;
  return to_jsonb(o);
end; $$;

create or replace function public.begin_slip_membership_verification(p_order_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.membership_slip_orders;
begin
  select * into o from public.membership_slip_orders where id=p_order_id and user_id=p_user_id for update;
  if not found then raise exception 'order_missing'; end if;
  if o.status='paid' then return to_jsonb(o); end if;
  if now()>o.expires_at+interval '15 minutes' then raise exception 'order_expired'; end if;
  if o.attempts>=10 or o.last_attempt_at>now()-interval '10 seconds' or (o.status='verifying' and o.verification_until>now()) then raise exception 'verification_rate_limit'; end if;
  update public.membership_slip_orders set status='verifying',attempts=attempts+1,last_attempt_at=now(),verification_nonce=gen_random_uuid(),verification_until=now()+interval '90 seconds' where id=o.id returning * into o;
  return to_jsonb(o);
end; $$;

create or replace function public.release_slip_membership_verification(p_order_id uuid,p_user_id uuid,p_nonce uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.membership_slip_orders set status='pending',verification_nonce=null,verification_until=null where id=p_order_id and user_id=p_user_id and status='verifying' and verification_nonce=p_nonce;
end; $$;

create or replace function public.complete_slip_membership_payment(p_order_id uuid,p_user_id uuid,p_nonce uuid,p_transaction_key text,p_transferred_at timestamptz,p_amount integer) returns timestamptz
language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.membership_slip_orders; granted timestamptz; inserted_key text;
begin
  perform 1 from public.profiles where id=p_user_id for update;
  if not found then raise exception 'profile_missing'; end if;
  select * into o from public.membership_slip_orders where id=p_order_id and user_id=p_user_id for update;
  if not found then raise exception 'order_missing'; end if;
  if o.status='paid' then return o.granted_until; end if;
  if o.status<>'verifying' or o.verification_nonce is distinct from p_nonce or o.verification_until<now() then raise exception 'verification_expired'; end if;
  if p_amount is null or p_amount<>5900 or p_transaction_key is null or p_transaction_key !~ '^[0-9]{3}:[A-Za-z0-9_-]{5,128}$' then raise exception 'invalid_receipt'; end if;
  if p_transferred_at is null or p_transferred_at<o.created_at or p_transferred_at>o.expires_at or p_transferred_at>now()+interval '30 seconds' then raise exception 'invalid_transfer_time'; end if;
  insert into public.membership_slip_receipts(transaction_key,order_id,user_id,transferred_at,amount) values(p_transaction_key,o.id,p_user_id,p_transferred_at,p_amount) on conflict(transaction_key) do nothing returning transaction_key into inserted_key;
  if inserted_key is null then raise exception 'duplicate_slip'; end if;
  granted:=public.apply_video_membership_payment('chrg_easyslip_'||replace(o.id::text,'-',''),p_user_id,p_amount,'thb');
  update public.membership_slip_orders set status='paid',granted_until=granted,verification_nonce=null,verification_until=null where id=o.id;
  return granted;
end; $$;
revoke all on function public.create_slip_membership_order(uuid) from public,anon,authenticated;
revoke all on function public.begin_slip_membership_verification(uuid,uuid) from public,anon,authenticated;
revoke all on function public.release_slip_membership_verification(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.complete_slip_membership_payment(uuid,uuid,uuid,text,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.create_slip_membership_order(uuid) to service_role;
grant execute on function public.begin_slip_membership_verification(uuid,uuid) to service_role;
grant execute on function public.release_slip_membership_verification(uuid,uuid,uuid) to service_role;
grant execute on function public.complete_slip_membership_payment(uuid,uuid,uuid,text,timestamptz,integer) to service_role;
commit;
