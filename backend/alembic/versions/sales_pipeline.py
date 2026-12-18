"""Agency-only sales workflow and append-only activity."""

from alembic import op

revision = "023"
down_revision = "022"


def upgrade():
    op.execute("""
    alter table prospects add phone text,add source text,add assigned uuid references users on delete set null,
      add follow_up date,add discovery timestamptz,add next_action text,
      add value numeric(13,2) check(value>=0),add currency text not null default 'USD',
      add loss_reason text,add client uuid,add version int not null default 1,
      add updated timestamptz not null default now(),add closed timestamptz,
      add foreign key(agency,client) references centres(agency,id),add unique(agency,client),
      add unique(agency,id);
    create index agency_sales_due on prospects(agency,follow_up) where stage not in ('Won','Lost');
    create table sales_activity(
      id uuid primary key default gen_random_uuid(),agency uuid not null,prospect uuid not null,
      actor uuid references users on delete set null,author text not null,
      created timestamptz not null default clock_timestamp(),kind text not null,detail text not null,
      foreign key(agency,prospect) references prospects(agency,id) on delete cascade);
    create index sales_history on sales_activity(agency,prospect,created desc);
    alter table sales_activity enable row level security;
    create policy scoped on sales_activity to levels_api using(agency=current_setting('app.agency',true)::uuid and
      exists(select 1 from users where id=current_setting('app.uid',true)::uuid and role='admin' and not disabled));
    grant select,insert on sales_activity to levels_api;
    create function sales_team() returns table(id uuid,name text)
    language sql stable security definer set search_path=pg_catalog as $$
      select u.id,coalesce(nullif(u.display_name,''),'Admin '||left(u.id::text,6))
      from public.users me join public.users u on u.agency=me.agency
      where me.id=nullif(current_setting('app.uid',true),'')::uuid and me.role='admin'
        and not me.disabled and u.role='admin' and not u.disabled
        and me.agency=nullif(current_setting('app.agency',true),'')::uuid
    $$;
    revoke all on function sales_team() from public;
    grant execute on function sales_team() to levels_api;
    """)


def downgrade():
    op.execute("""drop function sales_team();drop table sales_activity;
    alter table prospects drop constraint prospects_agency_id_key,drop phone,drop source,drop assigned,
      drop follow_up,drop discovery,drop next_action,drop value,drop currency,drop loss_reason,drop client,
      drop version,drop updated,drop closed""")
