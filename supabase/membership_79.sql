-- Run after membership_59.sql and easyslip_membership.sql.
-- Keep old 59-baht history; only new 79-baht payments may grant a month.
begin;
alter table public.membership_payments drop constraint if exists membership_payments_amount_check;
alter table public.membership_payments add constraint membership_payments_amount_check check(amount in (5900,7900));
alter table public.membership_slip_orders drop constraint if exists membership_slip_orders_amount_check;
alter table public.membership_slip_orders add constraint membership_slip_orders_amount_check check(amount in (5900,7900));
alter table public.membership_slip_orders alter column amount set default 7900;
alter table public.membership_slip_receipts drop constraint if exists membership_slip_receipts_amount_check;
alter table public.membership_slip_receipts add constraint membership_slip_receipts_amount_check check(amount in (5900,7900));
do $$
declare definition text;
begin
  definition:=pg_get_functiondef('public.apply_video_membership_payment(text,uuid,integer,text)'::regprocedure);
  execute replace(definition,'5900','7900');
  definition:=pg_get_functiondef('public.create_slip_membership_order(uuid)'::regprocedure);
  definition:=replace(definition,'where user_id=p_user_id and status in','where user_id=p_user_id and amount=7900 and status in');
  if position('amount=7900' in definition)=0 then raise exception 'Price migration: order predicate missing'; end if;
  execute definition;
  definition:=pg_get_functiondef('public.complete_slip_membership_payment(uuid,uuid,uuid,text,timestamptz,integer)'::regprocedure);
  definition:=replace(definition,'p_amount<>5900','p_amount<>7900 or o.amount<>7900');
  if position('o.amount<>7900' in definition)=0 then raise exception 'Price migration: amount validation missing'; end if;
  execute definition;
end $$;
commit;
