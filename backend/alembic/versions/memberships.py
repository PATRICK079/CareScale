from alembic import op

revision = "006"
down_revision = "005"


def upgrade():
    op.execute("""
 create table subscription_plans(
 id uuid primary key default gen_random_uuid(),agency uuid not null references agencies,
 created timestamptz not null default now(),updated timestamptz not null default now(),
 name text not null,features text[] not null default '{}',unique(agency,name));
 create unique index plan_names on subscription_plans(agency,lower(name));
 insert into subscription_plans(agency,name,features)
 select distinct c.agency,c.tier,array['conversations','campaigns','tours','bulk'] ||
 case when c.tier=any(a.report_tiers) then array['reports'] else array[]::text[] end
 from centres c join agencies a on a.id=c.agency;
 alter table centres add constraint centre_plan foreign key(agency,tier)
 references subscription_plans(agency,name) on update cascade;

 create table client_subscriptions(
 id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null unique,
 created timestamptz not null default now(),updated timestamptz not null default now(),
 status text not null default 'active' check(status in ('active','trialing','cancelled','suspended','expired')),
 billing text not null default 'monthly',paid_until timestamptz,grace_days int not null default 0 check(grace_days between 0 and 90),
 export_days int not null default 0 check(export_days between 0 and 365),
 external_id text, sync_status text not null default 'manual',reconciled_at timestamptz,
 overrides jsonb not null default '{}', agreement text[] not null default '{}',
 unique(agency,external_id), foreign key(agency,centre) references centres(agency,id) on delete cascade,
 check(status not in ('trialing','cancelled','expired') or paid_until is not null));
 insert into client_subscriptions(agency,centre,agreement) select agency,id,services from centres;
 create table membership_history(
 id uuid primary key default gen_random_uuid(),agency uuid not null references agencies,
 centre uuid,actor uuid,created timestamptz not null default now(),
 action text not null,snapshot jsonb not null,
 foreign key(agency,centre) references centres(agency,id) on delete cascade);
 create index membership_timeline on membership_history(agency,centre,created desc);
 """)
    for table in ("subscription_plans", "client_subscriptions", "membership_history"):
        scope = "agency=current_setting('app.agency',true)::uuid"
        admin = "exists(select 1 from users where id=current_setting('app.uid',true)::uuid and role='admin')"
        if table == "client_subscriptions":
            scope += " and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid)"
        if table == "membership_history":
            scope += " and " + admin
        op.execute(f"""alter table {table} enable row level security;
  create policy visible on {table} for select to levels_api using({scope});
  grant select on {table} to levels_api""")
        if table != "membership_history":
            op.execute(f"""create policy managed on {table} for all to levels_api using({scope} and {admin}) with check({scope} and {admin});
   grant insert,update on {table} to levels_api""")
    op.execute("""
 create function membership_event() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
 declare who uuid:=nullif(current_setting('app.uid',true),'')::uuid;
 begin
 if tg_table_name='centres' then
   if tg_op='INSERT' then
    insert into public.client_subscriptions(agency,centre) values(new.agency,new.id);
   elsif new.tier is distinct from old.tier then
    update public.client_subscriptions set updated=clock_timestamp(),sync_status='manual',reconciled_at=null where centre=new.id;
    insert into public.membership_history(agency,centre,actor,action,snapshot)
      values(new.agency,new.id,who,'Plan changed',jsonb_build_object('from',old.tier,'to',new.tier));
   end if;
 elsif tg_table_name='subscription_plans' then
   insert into public.membership_history(agency,actor,action,snapshot)
    values(new.agency,who,case when tg_op='INSERT' then 'Plan created' else 'Plan edited' end,to_jsonb(new));
 else
   if tg_op='INSERT' or (to_jsonb(new)-'updated') is distinct from (to_jsonb(old)-'updated') then
    insert into public.membership_history(agency,centre,actor,action,snapshot)
    values(new.agency,new.centre,who,case when tg_op='INSERT' then 'Membership created' else 'Membership updated' end,
    to_jsonb(new)||jsonb_build_object('tier',(select tier from public.centres where id=new.centre)));
    if tg_op='UPDATE' then
     perform public.publish_notice(new.agency,new.centre,null,'Membership','Membership updated · '||new.status,array['owner','admin']);
    end if;
   end if;
 end if;
 return new;
 end $$;
 create trigger plan_audit after insert or update on subscription_plans for each row execute function membership_event();
 create trigger membership_audit after insert or update on client_subscriptions for each row execute function membership_event();
 create trigger enrol_subscription after insert or update of tier on centres for each row execute function membership_event();
 """)


def downgrade():
    op.execute("""drop function membership_event() cascade;
 alter table centres drop constraint centre_plan;
 drop table membership_history,client_subscriptions,subscription_plans;""")
