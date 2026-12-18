"""Centre-scoped Copilot settings and review history."""

from alembic import op

revision = "013"
down_revision = "012"


def upgrade():
    op.execute("""alter table messages add assisted boolean not null default false;
    create table copilot_settings(
      centre uuid primary key,agency uuid not null,mode text not null check(mode in ('Manual','Copilot')),
      facts jsonb not null,verified_by uuid references users on delete set null,
      updated timestamptz not null default clock_timestamp(),monthly_limit int not null check(monthly_limit between 1 and 10000),
      foreign key(agency,centre) references centres(agency,id) on delete cascade);
    create table copilot_reviews(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,lead uuid not null,
      actor uuid references users on delete set null,created timestamptz not null default clock_timestamp(),
      revision timestamptz not null,position bigint not null,stage text not null,summary text not null,intent text not null,
      suggestion text not null,recommendation text not null,topics text[] not null,
      state text not null default 'Draft' check(state in ('Draft','Approved','Dismissed')),
      reviewed timestamptz,message uuid unique references messages on delete set null,
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade);
    create index copilot_month on copilot_reviews(agency,centre,created desc);
    create index copilot_thread on copilot_reviews(centre,lead,created desc);
    """)
    for table in ["copilot_settings", "copilot_reviews"]:
        op.execute(f"""alter table {table} enable row level security;
        create policy scoped on {table} to levels_api using(agency=current_setting('app.agency',true)::uuid and
        (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
        grant select,insert,update on {table} to levels_api""")


def downgrade():
    op.execute(
        "drop table copilot_reviews,copilot_settings;alter table messages drop assisted"
    )
