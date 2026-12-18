from alembic import op

revision = "015"
down_revision = "014"


def upgrade():
    op.execute("""alter table copilot_settings add provider text not null default 'simulator' check(provider in ('simulator','openai'));
    alter table copilot_reviews add provider text not null default 'simulator',add sentiment text,add qualification text,add approved_body text;
    create table copilot_calls(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,lead uuid not null,
      actor uuid references users on delete set null,created timestamptz not null default clock_timestamp(),
      model text not null,state text not null default 'Requested',input_tokens int,output_tokens int,cached_tokens int,
      estimated_usd numeric(18,9),review uuid unique references copilot_reviews on delete set null,
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade);
    create index copilot_calls_month on copilot_calls(centre,created desc);
    alter table copilot_calls enable row level security;
    create policy scoped on copilot_calls to levels_api using(agency=current_setting('app.agency',true)::uuid and
        (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select,insert,update on copilot_calls to levels_api""")


def downgrade():
    op.execute("""drop table copilot_calls;alter table copilot_settings drop provider;
    alter table copilot_reviews drop provider,drop sentiment,drop qualification,drop approved_body""")
