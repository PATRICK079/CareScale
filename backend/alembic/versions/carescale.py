"""CareScale business ownership and explicit, location-specific delegation."""

from alembic import op

revision = "024"
down_revision = "023"


def upgrade():
    op.execute("""
    create table organisations(
      id uuid primary key default gen_random_uuid(),kind text not null check(kind in ('childcare','agency')),
      name text not null,created timestamptz not null default now());
    insert into organisations(id,kind,name) select id,'agency',name from agencies;
    insert into organisations(id,kind,name) select id,'childcare',name from centres;
    alter table agencies add direct_business boolean not null default false;
    alter table centres add organisation uuid references organisations, add partner uuid references agencies,
      add location jsonb not null default '{}',add independent_features text[],
      add constraint local_partner check(partner is null or partner=agency);
    update centres set organisation=id,partner=agency;
    alter table centres alter organisation set not null;
    create index business_locations on centres(organisation);
    alter table users add principal uuid references users, add manager boolean not null default false;
    create unique index owner_location on users(principal,centre) where principal is not null;
    alter table invitations add issued_by uuid references users;
    create table platform_administrators(subject text primary key,created timestamptz not null default now());
    create table location_audit(id uuid primary key default gen_random_uuid(),centre uuid not null references centres,
      actor uuid references users,event text not null,created timestamptz not null default now());
    create function register_org() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      if tg_table_name='agencies' then
        insert into public.organisations(id,kind,name) values(new.id,case when new.direct_business then 'childcare' else 'agency' end,new.name);
      elsif new.organisation is null then
        if (select direct_business from public.agencies where id=new.agency) then
          new.organisation:=new.agency;
        else
          insert into public.organisations(kind,name) values('childcare',new.name) returning id into new.organisation;
          new.partner:=new.agency;
        end if;
      elsif not exists(select 1 from public.organisations where id=new.organisation and kind='childcare') then
        raise exception 'Invalid business';
      end if;
      return new;
    end $$;
    create trigger register_agency after insert on agencies for each row execute function register_org();
    create trigger register_location before insert on centres for each row execute function register_org();

    create function location_access(loc uuid) returns boolean language sql stable security definer set search_path=pg_catalog as $$
      select exists(select 1 from public.users u join public.centres c on c.agency=u.agency
        where c.id=loc and u.id=nullif(current_setting('app.uid',true),'')::uuid and not u.disabled
        and (u.centre=c.id or u.role='admin')
        and (u.role in ('owner','staff') or c.partner=u.agency))
    $$;
    revoke all on function location_access(uuid) from public;
    grant execute on function location_access(uuid) to levels_api;
    create policy partner_gate on centres as restrictive to levels_api
      using(partner=agency or exists(select 1 from users u where u.id=nullif(current_setting('app.uid',true),'')::uuid
       and u.centre=centres.id and u.role in ('owner','staff') and not u.disabled));
    alter table organisations enable row level security;
    create policy own_business on organisations for select to levels_api using(
      exists(select 1 from centres c where c.organisation=organisations.id)
      or (kind='agency' and id=nullif(current_setting('app.agency',true),'')::uuid));
    grant select on organisations to levels_api;
    alter table location_audit enable row level security;
    create policy audit_owner on location_audit to levels_api using(location_access(centre));
    grant select,insert on location_audit to levels_api;
    """)
    for table in """invitations events leads messages lead_activities enrollments appointments notifications tasks
    client_subscriptions membership_history documents campaigns automation_rules integrations integration_activity
    automation_runs communication_settings parent_threads thread_reads copilot_settings delivery_events message_rules
    scheduled_messages copilot_calls autopilot_runs copilot_reviews assistant_library ad_media ad_history ad_policy
    landing_visits parent_applications ad_accounts ad_reports""".split():
        op.execute(f"""create policy location_gate on {table} as restrictive to levels_api
        using(centre is null or location_access(centre))""")
    op.execute("""
    create or replace function roster() returns table(id uuid,centre uuid,role text,name text,disabled boolean)
    language sql stable security definer set search_path=pg_catalog as $$
      select u.id,u.centre,u.role,coalesce(u.display_name,case when u.role='owner' then c.owner_name else initcap(u.role)||' '||left(u.id::text,5) end),u.disabled
      from public.users me join public.users u on me.agency=u.agency join public.centres c on c.id=u.centre
      where me.id=current_setting('app.uid',true)::uuid and public.location_access(c.id)
      and (me.role in ('admin','agent') or u.role in ('owner','staff'))
    $$;
    create or replace function team_access(target uuid,blocked boolean) returns uuid
    language sql security definer set search_path=pg_catalog as $$
      update public.users u set disabled=blocked from public.users me
      where me.id=current_setting('app.uid',true)::uuid and u.id=target and public.location_access(u.centre)
      and me.agency=u.agency and me.id<>u.id and ((me.role='admin' and u.role in ('agent','staff'))
      or (me.role='owner' and me.centre=u.centre and u.role='staff')) returning u.id
    $$;
    create function location_memberships() returns table(location_id uuid,location_name text,account_subject text)
    language sql stable security definer set search_path=pg_catalog as $$
      select c.id,c.name,u.subject from public.users me join public.users u on coalesce(me.principal,me.id)=coalesce(u.principal,u.id)
      join public.centres c on c.id=u.centre join public.centres base on base.id=me.centre
      where me.id=nullif(current_setting('app.uid',true),'')::uuid and me.role='owner' and u.role='owner'
      and not me.disabled and not u.disabled and u.agency=me.agency and c.organisation=base.organisation
    $$;
    create function add_location(label text,slots int,tz text) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
    declare actor public.users; base public.centres; result uuid;
    begin
      select * into strict actor from public.users where id=current_setting('app.uid')::uuid and role='owner' and not disabled;
      select * into strict base from public.centres where id=actor.centre;
      insert into public.centres(agency,organisation,name,capacity,enrolled,target,tier,owner_name,zone,independent_features)
        values(base.agency,base.organisation,label,slots,0,0,base.tier,base.owner_name,tz,coalesce(base.independent_features,
        (select features from public.subscription_plans where agency=base.agency and name=base.tier))) returning id into result;
      insert into public.users(subject,agency,centre,role,principal,display_name)
        values('location-'||gen_random_uuid(),base.agency,result,'owner',coalesce(actor.principal,actor.id),actor.display_name);
      insert into public.location_audit(centre,actor,event) values(result,actor.id,'Location created');
      return result;
    end $$;
    create function business_access_change(loc uuid,link boolean) returns void language plpgsql security definer set search_path=pg_catalog as $$
    declare actor public.users;
    begin
      select * into strict actor from public.users where id=current_setting('app.uid')::uuid and role='owner' and centre=loc and not disabled;
      if link and exists(select 1 from public.agencies where id=actor.agency and direct_business) then raise exception 'No linked agency';end if;
      update public.centres c set partner=case when link then c.agency end,services='{}',
        independent_features=case when not link then (select p.features from public.subscription_plans p where p.agency=c.agency and p.name=c.tier) end
        where c.id=loc;
      if not link then
        update public.integrations set secret=null,generation=generation+1 where centre=loc;
        update public.ad_accounts set secret=null,generation=generation+1 where centre=loc;
        update public.campaigns set published_at=null where centre=loc and published_at is not null;
        update public.users set disabled=true where centre=loc and role='agent';
        update public.invitations set created=least(created,now()-interval '8 days') where centre=loc;
        update public.notifications set mail_pending=false where centre=loc and recipient in (select id from public.users where role in ('admin','agent'));
        update public.parent_applications set token_hash=null,expires=null,version=version+1 where centre=loc;
        update public.copilot_settings set mode='Manual',updated=clock_timestamp() where centre=loc;
        update public.automation_rules set enabled=false where centre=loc;
        update public.scheduled_messages set state='Cancelled',reason='Agency disconnected',updated=now() where centre=loc and state='Scheduled';
      end if;
      insert into public.location_audit(centre,actor,event) values(loc,actor.id,case when link then 'Agency linked' else 'Agency disconnected' end);
    end $$;
    create function partner_notice_gate() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      if exists(select 1 from public.users u join public.centres c on c.id=new.centre where u.id=new.recipient
         and u.role in ('admin','agent') and c.partner is null) then return null;end if;
      return new;
    end $$;
    create trigger partner_notice_gate before insert on notifications for each row execute function partner_notice_gate();
    revoke all on function add_location(text,int,text),location_memberships(),business_access_change(uuid,boolean) from public;
    grant execute on function add_location(text,int,text),location_memberships(),business_access_change(uuid,boolean) to levels_api;
    """)


def downgrade():
    raise RuntimeError(
        "Forward-only ownership migration. Preserve organisation and location data."
    )
