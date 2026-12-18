"""Private demo intake, outside client and parent CRMs."""

from alembic import op

revision = "027"
down_revision = "026"


def upgrade():
    op.execute("""
    create table demo_requests (
        id uuid primary key, details jsonb not null, preferred timestamptz not null,
        created timestamptz not null default now(), source_hash text not null
    );
    create index demo_intake_limit on demo_requests(source_hash,created);
    revoke all on demo_requests from public,levels_api;
    """)
    op.execute(
        "create unique index demo_contact_time on demo_requests(lower(details->>'email'),preferred)"
    )


def downgrade():
    raise RuntimeError("Preserve requests in a forward migration")
