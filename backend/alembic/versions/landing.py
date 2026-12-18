"""Campaign landing content, publication and attributed inquiries."""

from alembic import op

revision = "020"
down_revision = "019"


def upgrade():
    op.execute("""
    alter table campaigns add landing jsonb,add page_key uuid not null unique default gen_random_uuid(),
      add published_at timestamptz;
    create function landing_gate() returns trigger language plpgsql as $$
      begin
        if new.status<>'Active' or new.review_state<>'Ready to launch' or new.review_version<>old.review_version
          or new.landing is distinct from old.landing then new.published_at:=null;end if;
        return new;
      end $$;
    create trigger landing_gate before update on campaigns for each row execute function landing_gate();
    create table landing_visits(
      agency uuid not null,centre uuid not null,campaign uuid not null,revision int not null,
      visit uuid not null,created timestamptz not null default clock_timestamp(),
      submitted timestamptz,lead uuid,new_lead boolean,utm jsonb not null,request_note text,
      primary key(campaign,visit),
      foreign key(agency,centre,campaign) references campaigns(agency,centre,id) on delete cascade,
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade);
    create index landing_recent on landing_visits(campaign,created desc);
    create index landing_submitted on landing_visits(campaign,submitted desc) where submitted is not null;
    alter table landing_visits enable row level security;
    create policy scoped on landing_visits to levels_api using(agency=current_setting('app.agency',true)::uuid and
      (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select on landing_visits to levels_api;
    """)


def downgrade():
    op.execute("""drop function landing_gate() cascade;drop table landing_visits;
    alter table campaigns drop landing,drop page_key,drop published_at""")
