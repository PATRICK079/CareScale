from alembic import op

revision = "002"
down_revision = "001"


def upgrade():
    for name, fields in {
        "templates": "name text not null,steps text[] not null,unique(agency,name),unique(agency,id)",
        "tasks": """centre uuid not null,template uuid,title text not null,due date not null,
 status text default 'Open' not null check(status in ('Open','Review','Completed','Rejected')),
 foreign key(agency,centre) references centres(agency,id),
 foreign key(agency,template) references templates(agency,id),
 unique(centre,template,title),unique(agency,centre,id)""",
        "events": """centre uuid not null,task uuid not null,actor uuid references users,action text not null,note text not null,
 foreign key(agency,centre,task) references tasks(agency,centre,id)""",
    }.items():
        op.execute(
            f"create table {name}(id uuid primary key default gen_random_uuid(),created timestamptz not null default now(),agency uuid not null references agencies,{fields})"
        )
        scope = "agency=current_setting('app.agency',true)::uuid"
        if name != "templates":
            scope += " and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid)"
        op.execute(f"alter table {name} enable row level security")
        op.execute(f"create policy scoped on {name} to levels_api using ({scope})")
        rights = "select,insert" if name == "events" else "select,insert,update"
        op.execute(f"grant {rights} on {name} to levels_api")
    op.execute("create index tasks_queue on tasks(agency,centre,status,due)")
    op.execute("create index activity on events(agency,centre,created)")
    op.execute("""create function accept_invite(token_hash text, verified_email text, identity_key text)
 returns uuid language sql security definer set search_path=pg_catalog as $$
 with claimed as (delete from public.invitations where digest=token_hash and lower(email)=lower(verified_email)
 and created>now()-interval '7 days' returning agency,centre,role)
 insert into public.users(subject,agency,centre,role) select identity_key,agency,centre,role from claimed returning id
 $$""")
    op.execute("revoke all on function accept_invite from public")
    op.execute("grant execute on function accept_invite to levels_api")


def downgrade():
    op.execute("drop function accept_invite")
    op.execute("drop table events,tasks,templates")
