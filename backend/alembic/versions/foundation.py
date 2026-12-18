from alembic import op

revision = "001"
down_revision = None


def upgrade():
    for table, fields in {
        "agencies": "name text not null",
        "centres": """agency uuid references agencies not null,name text not null, owner_name text not null, capacity int not null, enrolled int not null check(enrolled between 0 and capacity),target int not null check(target>=0),tier text not null,unique(agency,id),unique(agency,name)""",
        "users": """subject text unique not null,agency uuid not null references agencies,centre uuid,role text not null check(role in ('admin','agent','owner','staff')),foreign key(agency,centre) references centres(agency,id),check((role='admin')=(centre is null))""",
        "invitations": """agency uuid not null references agencies,centre uuid not null,email text not null,role text not null check(role in ('owner','agent','staff')),digest text unique not null, foreign key(agency,centre) references centres(agency,id)""",
    }.items():
        op.execute(
            f"create table {table}(id uuid primary key default gen_random_uuid(), created timestamptz default now() not null,{fields})"
        )
        policy(table)


def policy(table):
    scope = "agency=current_setting('app.agency',true)::uuid"
    centre = "nullif(current_setting('app.centre',true),'')::uuid"
    if table == "users":
        scope = "subject=current_setting('app.subject',true)"
    elif table == "agencies":
        scope = scope.replace("agency=", "id=")
    elif table != "templates":
        scope += f" and ({centre} is null or {'id' if table == 'centres' else 'centre'}={centre})"
    op.execute(f"alter table {table} enable row level security")
    op.execute(f"create policy scoped on {table} to levels_api using ({scope})")
    rights = {"users": "select", "agencies": "select", "invitations": "insert"}.get(
        table, "select,insert,update"
    )
    op.execute(f"grant {rights} on {table} to levels_api")


def downgrade():
    op.execute("drop table invitations, users, centres, agencies")
