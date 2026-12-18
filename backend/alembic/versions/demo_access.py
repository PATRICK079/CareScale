from alembic import op

revision = "003"
down_revision = "002"


def upgrade():
    op.execute("""create table demo_access(
        id uuid primary key default gen_random_uuid(),
        created timestamptz not null default now(),
        account uuid unique not null references users on delete cascade,
        code text unique not null default left(replace(gen_random_uuid()::text,'-',''),16)
    )""")


def downgrade():
    op.execute("drop table demo_access")
