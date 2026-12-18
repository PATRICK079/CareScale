"""Parent threads are keyed by lead. Acquisition prospects never have threads."""

from alembic import op

revision = "010"
down_revision = "009"

tables = {
    "communication_settings": """unique(centre),provider text not null default 'demo' check(provider='demo'),
 phone text unique,email text,sender text,signature text,booking_url text,
 opens int not null default 0 check(opens between 0 and 23),closes int not null default 24 check(closes between 1 and 24 and closes>opens),
 daily_limit int not null default 12 check(daily_limit between 1 and 100),monthly_limit int not null default 5000 check(monthly_limit>0),
 funding text not null default 'Centre',sms_cost numeric(12,6),email_cost numeric(12,6)""",
    "parent_threads": """unique(lead),assignee uuid,foreign key(agency,centre,assignee) references users(agency,centre,id),
 archived boolean not null default false,manual boolean not null default false,
 sms boolean not null default false,email boolean not null default false,blocked boolean not null default false""",
    "thread_reads": """reader uuid not null references users on delete cascade,position bigint not null,unique(reader,lead)""",
    "delivery_events": """message uuid not null unique,status text not null,units int not null,cost numeric(12,6),
 foreign key(agency,centre,message) references messages(agency,centre,id) on delete cascade""",
}


def upgrade():
    op.execute("""alter table leads add program text;
    alter table messages add unique(agency,centre,id),add channel text not null default 'Log',
    add status text not null default 'Logged',add provider text,add event_id uuid,add staff_name text,
    add position bigint generated always as identity,add unique(centre,event_id);
    create index message_thread on messages(centre,lead,position desc);
    alter table tasks add parent_lead uuid,add foreign key(agency,centre,parent_lead) references leads(agency,centre,id) on delete set null (parent_lead);
    create index parent_tasks on tasks(centre,parent_lead);
    """)
    for table, cols in tables.items():
        scope = "agency=current_setting('app.agency',true)::uuid and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid)"
        if table == "thread_reads":
            scope += " and reader=current_setting('app.uid',true)::uuid"
        if table != "communication_settings":
            cols += ",lead uuid not null,foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade"
        rights = (
            "select,insert" if table == "delivery_events" else "select,insert,update"
        )
        op.execute(f"""create table {table}(id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,
        created timestamptz not null default now(),updated timestamptz not null default now(),
        foreign key(agency,centre) references centres(agency,id) on delete cascade,{cols});
        alter table {table} enable row level security;
        create policy scoped on {table} to levels_api using({scope}) with check({scope});
        grant {rights} on {table} to levels_api;
        create index {table}_recent on {table}(agency,centre,updated desc)""")
    op.execute("""insert into parent_threads(agency,centre,lead) select agency,centre,id from leads;
    create function start_thread() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      insert into public.parent_threads(agency,centre,lead) values(new.agency,new.centre,new.id);
      return new;
    end $$;
    create trigger start_thread after insert on leads for each row execute function start_thread();
    create function update_thread() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      update public.parent_threads set updated=clock_timestamp(),archived=false where lead=new.lead;
      return new;
    end $$;
    create trigger update_thread after insert on messages for each row execute function update_thread();
    grant usage on sequence messages_position_seq to levels_api;
    """)


def downgrade():
    op.execute(
        "drop function start_thread() cascade;drop function update_thread() cascade"
    )
    for name in tables:
        op.execute(f"drop table {name}")
    op.execute("""drop index parent_tasks;alter table tasks drop parent_lead;
    alter table leads drop program;
    alter table messages drop constraint messages_agency_centre_id_key,drop channel,drop status,drop provider,drop event_id,drop staff_name,drop position""")
