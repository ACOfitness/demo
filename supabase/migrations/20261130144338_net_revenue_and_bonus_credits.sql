begin;
alter table public.aco_products add column vat_percent numeric(5,2) not null default 0 check(vat_percent between 0 and 100);
update public.aco_products set vat_percent=23 where id='personal';
alter table public.aco_packages add column vat_percent numeric(5,2) not null default 0 check(vat_percent between 0 and 100),add column bonus_count integer not null default 0 check(bonus_count>=0 and bonus_count<=count);
alter table public.aco_sessions add column vat_percent numeric(5,2) not null default 0 check(vat_percent between 0 and 100),add column complimentary boolean not null default false;
alter table public.aco_sales add column invoice_number text;
create table aco_private.reporting_history (
 sequence bigint generated always as identity primary key,
 table_name text not null check(table_name in ('aco_packages','aco_sessions','aco_sales')),
 row_id text not null, recorded_at timestamptz not null, row_data jsonb
);
create index reporting_history_lookup on aco_private.reporting_history(table_name,row_id,recorded_at desc,sequence desc);
alter table aco_private.reporting_history enable row level security;
revoke all on aco_private.reporting_history from public,anon,authenticated;
grant select,insert on aco_private.reporting_history to service_role;
grant usage on sequence aco_private.reporting_history_sequence_seq to service_role;
create function aco_private.record_reporting_change() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 insert into aco_private.reporting_history(table_name,row_id,recorded_at,row_data) values(TG_TABLE_NAME,coalesce(new.id,old.id)::text,aco_private.app_now(),case when TG_OP='DELETE' then null else to_jsonb(new) end);
 return coalesce(new,old);
end $$;
revoke all on function aco_private.record_reporting_change() from public,anon,authenticated;
grant execute on function aco_private.record_reporting_change() to service_role;
do $$declare t text;begin foreach t in array array['aco_packages','aco_sessions','aco_sales'] loop
 execute format('insert into aco_private.reporting_history(table_name,row_id,recorded_at,row_data) select %L,id::text,aco_private.app_now(),to_jsonb(t) from public.%I t',t,t);
 execute format('create trigger reporting_history after insert or update or delete on public.%I for each row execute function aco_private.record_reporting_change()',t);
 end loop;end $$;
create function public.aco_package_report(p_actor uuid,p_session uuid,p_at timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare first_at timestamptz;result jsonb;
begin
 if aco_private.relational_session(p_actor,p_session)<>'admin' then raise exception 'Admin only' using errcode='42501';end if;
 select min(recorded_at) into first_at from aco_private.reporting_history;
 if p_at>aco_private.app_now()+interval '1 minute' then raise exception 'Choose a past date';end if;
 select coalesce(jsonb_agg(jsonb_build_object('table',table_name,'key',row_id,'data',row_data)),'[]') into result from (
 select distinct on(table_name,row_id) table_name,row_id,row_data from aco_private.reporting_history where recorded_at<=p_at order by table_name,row_id,recorded_at desc,sequence desc
 ) latest where row_data is not null;
 return jsonb_build_object('rows',result,'availableFrom',first_at,'at',p_at);
end $$;
revoke all on function public.aco_package_report(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.aco_package_report(uuid,uuid,timestamptz) to service_role;
create or replace function aco_private.protect_financial_snapshot() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if (new.price_grosz,new.base_price_grosz,new.count-new.bonus_count,new.product,new.intensity,new.client_id,new.vat_percent) is distinct from (old.price_grosz,old.base_price_grosz,old.count-old.bonus_count,old.product,old.intensity,old.client_id,old.vat_percent) then raise exception 'Purchased package snapshot is immutable' using errcode='23514';end if;
 return new;
end $$;
commit;
