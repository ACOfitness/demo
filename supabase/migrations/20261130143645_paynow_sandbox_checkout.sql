begin;
create table aco_private.paynow_orders (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('package','consultation')), target_id uuid not null,
 amount_grosz integer not null check(amount_grosz>=100), validity_seconds integer not null check(validity_seconds between 60 and 900),
 expires_at timestamptz not null, provider_id text unique, redirect_url text,
 status text not null default 'NEW' check(status in ('NEW','PENDING','CONFIRMED','REJECTED','ERROR','EXPIRED','ABANDONED')),
 settled_at timestamptz, created_at timestamptz not null default now(), unique(kind,target_id)
);
alter table aco_private.paynow_orders enable row level security;
revoke all on aco_private.paynow_orders from public,anon,authenticated;
grant select,insert,update on aco_private.paynow_orders to service_role;
create function public.aco_paynow_order(p_actor uuid,p_kind text,p_target uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result aco_private.paynow_orders; amount integer; expires timestamptz; seconds integer; client uuid;
begin
 select profile_id into client from public.aco_accounts where id=p_actor and role='client' and enabled;
 if client is null then raise exception 'Payment owner unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('aco-paynow:'||p_kind||':'||p_target,0));
 select * into result from aco_private.paynow_orders where kind=p_kind and target_id=p_target;
 if found then if result.owner_id<>p_actor then raise exception 'Payment owner mismatch';end if;return to_jsonb(result);end if;
 if p_kind='package' then
  select price_grosz,now()+(expires_at-aco_private.app_now()) into amount,expires from public.aco_holds where id=p_target and client_id=client and status='active' and expires_at>aco_private.app_now() and payment_requested_at is not null;
 elsif p_kind='consultation' then
  select consultation_grosz,now()+interval '15 minutes' into amount,expires from public.aco_sessions where id=p_target and client_id=client and kind='consultation' and status='scheduled' and not exists(select 1 from public.aco_sales where session_id=p_target and status='paid');
 else raise exception 'Invalid payment kind';end if;
 seconds:=least(900,floor(extract(epoch from expires-now()))::integer-5);
 if amount is null or amount<100 or seconds<60 then raise exception 'Payment reservation unavailable';end if;
 insert into aco_private.paynow_orders(owner_id,kind,target_id,amount_grosz,validity_seconds,expires_at) values(p_actor,p_kind,p_target,amount,seconds,expires) returning * into result;
 return to_jsonb(result);
end $$;
create function public.aco_paynow_update(p_id uuid,p_provider text,p_status text,p_redirect text default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result aco_private.paynow_orders;
begin
 select * into result from aco_private.paynow_orders where id=p_id for update;
 if not found or result.provider_id is not null and result.provider_id<>p_provider then raise exception 'Payment mismatch';end if;
 if p_provider !~ '^[A-Za-z0-9-]{5,100}$' or p_redirect is not null and p_redirect !~ '^https://paywall[.]sandbox[.]paynow[.]pl/' then raise exception 'Invalid gateway';end if;
 update aco_private.paynow_orders set provider_id=p_provider,status=case when status='CONFIRMED' then status else p_status end,redirect_url=coalesce(redirect_url,p_redirect) where id=p_id returning * into result;
 return to_jsonb(result);
end $$;
create function public.aco_paynow_load(p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare payment aco_private.paynow_orders; clock aco_private.test_clock;
begin
 select * into payment from aco_private.paynow_orders where id=p_id;
 if not found then raise exception 'Payment not found';end if;
 select * into clock from aco_private.test_clock where id;
 return jsonb_build_object('payment',to_jsonb(payment),'snapshot',jsonb_build_object('role','client','now',aco_private.app_now(),'revision',floor(extract(epoch from clock_timestamp())*1000000)::bigint,'clockVersion',clock.version,'rows',aco_private.relational_rows(payment.owner_id,'client')));
end $$;
-- Dedicated backend-only settlement. Ordinary commands still require a live user session.
do $patch$
declare definition text;
begin
 select pg_get_functiondef('public.aco_relational_commit(uuid,uuid,uuid,text,text,text,jsonb,jsonb,jsonb,uuid[],uuid[],bigint)'::regprocedure) into definition;
 definition:=replace(definition,'if p_action<>''register'' then perform aco_private.relational_session(p_actor,p_session);end if;', 'if p_action not in (''register'',''paynowConfirmed'') then perform aco_private.relational_session(p_actor,p_session);end if;');
 definition:=replace(definition,'if p_action=''register'' then'||chr(10)||'  if p_session', 'if p_action=''paynowConfirmed'' then
  if p_session is not null or not exists(select 1 from aco_private.paynow_orders o join public.aco_accounts a on a.id=o.owner_id where o.id=p_request and o.owner_id=p_actor and o.status=''CONFIRMED'' and o.settled_at is null and p_clients=array[a.profile_id]) then raise exception ''Invalid settlement'' using errcode=''42501'';end if;
  actual_role:=''admin'';
 elsif p_action=''register'' then
  if p_session');
 definition:=replace(definition,'''payHold'',''makeup''','''payHold'',''paynowConfirmed'',''makeup''');
 definition:=replace(definition,'revision:=floor(extract(epoch from clock_timestamp())*1000000)::bigint;', 'if p_action=''paynowConfirmed'' then update aco_private.paynow_orders set settled_at=now() where id=p_request;end if;
 revision:=floor(extract(epoch from clock_timestamp())*1000000)::bigint;');
 execute definition;
end $patch$;
revoke all on function public.aco_paynow_order(uuid,text,uuid),public.aco_paynow_update(uuid,text,text,text),public.aco_paynow_load(uuid) from public,anon,authenticated;
grant execute on function public.aco_paynow_order(uuid,text,uuid),public.aco_paynow_update(uuid,text,text,text),public.aco_paynow_load(uuid) to service_role;
commit;
