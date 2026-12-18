"""Private reference files, reviewed answers and assistant voice."""

from alembic import op

revision = "017"
down_revision = "016"


def upgrade():
    op.execute("""
    alter table copilot_settings add voice jsonb not null default '{}';
    alter table copilot_reviews add gap boolean not null default false;
    create table assistant_library(
      id uuid primary key default gen_random_uuid(),agency uuid not null, centre uuid not null,
      author uuid references users on delete set null, reviewer uuid references users on delete set null,
      title text not null,normalized text not null,answer text,attachment bytea,source uuid,
      state text not null default 'Pending' check(state in ('Pending','Approved','Rejected','Archived')),
      created timestamptz not null default now(), reviewed timestamptz,
      unique(agency,centre,id),
      foreign key(agency,centre) references centres(agency,id) on delete cascade,
      foreign key(agency,centre,source) references assistant_library(agency,centre,id),
      check((answer is null) <> (attachment is null)));
    create unique index library_active on assistant_library(centre,normalized) where state='Approved' and answer is not null;
    alter table assistant_library enable row level security;
    create policy scoped on assistant_library to levels_api using(agency=current_setting('app.agency',true)::uuid and
        (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select,insert,update on assistant_library to levels_api;
    """)


def downgrade():
    op.execute(
        "drop table assistant_library; alter table copilot_settings drop voice; alter table copilot_reviews drop gap"
    )
