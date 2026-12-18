"""Actor-specific setup and organisation contact information."""

from alembic import op

revision = "028"
down_revision = "027"


def upgrade():
    op.execute("""
    create table setup_drafts(subject text primary key, step int not null check(step between 1 and 5),
        draft jsonb not null,updated timestamptz not null default now());
    create table organisation_profiles(organisation uuid primary key references organisations,
        creator uuid unique not null references users, profile jsonb not null,legal_version text not null,
        accepted timestamptz not null default now());
    revoke all on setup_drafts,organisation_profiles from public,levels_api;
    """)


def downgrade():
    raise RuntimeError("Retain business profiles and acceptance records")
