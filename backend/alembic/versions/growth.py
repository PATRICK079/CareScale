from alembic import op

revision = "005"
down_revision = "004"


def upgrade():
    op.execute("""alter table centres add services text[] not null default '{}',add zone text not null default 'UTC',add growth_updated timestamptz;
 alter table agencies add acquisition_updated timestamptz""")
    for table, fields in {
        "campaigns": "name text not null, spend numeric(13,2) not null check(spend>=0),status text not null,unique(agency,centre,id)",
        "leads": """name text not null,email text not null,phone text,age_range text,schedule text,desired date,source text not null,stage text not null,follow_up date,campaign uuid,
 foreign key(agency,centre,campaign) references campaigns(agency,centre,id), unique(agency,centre,id),unique(centre,email)""",
        "lead_activities": "lead uuid not null, actor uuid references users, detail text not null",
        "messages": "lead uuid not null, direction text not null,body text not null,actor uuid references users",
        "appointments": "lead uuid not null,starts timestamptz not null,status text not null,outcome text",
        "enrollments": "lead uuid not null unique,program text not null,revenue numeric(13,2) not null check(revenue>=0),start_date date not null",
        "acquisition_campaigns": "name text not null,spend numeric(13,2) not null check(spend>=0),status text not null,unique(agency,id)",
        "prospects": "name text not null,business text not null,email text not null,stage text not null,campaign uuid,foreign key(agency,campaign) references acquisition_campaigns(agency,id), unique(agency,email)",
    }.items():
        agency_only = table in ("prospects", "acquisition_campaigns")
        scope = "agency=current_setting('app.agency',true)::uuid"
        if agency_only:
            scope += " and exists(select 1 from users where role='admin' and id=current_setting('app.uid',true)::uuid)"
        else:
            fields += ",centre uuid not null,foreign key(agency,centre) references centres(agency,id)"
            if table not in ("campaigns", "leads"):
                fields += ",foreign key(agency,centre,lead) references leads(agency,centre,id)"
            scope += " and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid)"
        op.execute(f"""create table {table}(id uuid primary key default gen_random_uuid(),agency uuid not null references agencies,created timestamptz not null default now(),{fields});
  alter table {table} enable row level security;
  create policy scoped on {table} to levels_api using ({scope});
  grant select,insert,update on {table} to levels_api;
  create index {table}_scope on {table}(agency,{"" if agency_only else "centre,"}created desc)""")
    op.execute("""create index tour_slots on appointments(centre,starts);
 create function growth_change() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
 declare category text;
 begin
 if tg_table_name in ('prospects','acquisition_campaigns') then
 update public.agencies set acquisition_updated=clock_timestamp() where id=new.agency;
 else
 update public.centres set growth_updated=clock_timestamp() where id=new.centre and agency=new.agency;
 if tg_table_name='leads' and tg_op='INSERT' then category:='Parent inquiry';
 elsif tg_table_name='appointments' then category:='Tour';
 elsif tg_table_name='campaigns' then category:='Campaign';
 elsif tg_table_name='messages' then category:='Conversation';
 end if;
 if category is not null then
 perform public.publish_notice(new.agency,new.centre,null,category,category||case when tg_op='INSERT' then ' added' else ' updated' end,array['owner','staff','agent','admin']);
 end if;
 end if;
 return new;
 end $$""")
    for table in [
        "leads",
        "messages",
        "appointments",
        "campaigns",
        "enrollments",
        "prospects",
        "acquisition_campaigns",
    ]:
        op.execute(
            f"create trigger growth_changed after insert or update on {table} for each row execute function growth_change()"
        )


def downgrade():
    op.execute("""drop function growth_change() cascade;
 drop table prospects,acquisition_campaigns,lead_activities,messages,appointments,enrollments,leads,campaigns;
 alter table centres drop services,drop zone,drop growth_updated;
 alter table agencies drop acquisition_updated""")
