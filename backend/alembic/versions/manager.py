"""Owner-managed location administrators and invitation protections."""

from alembic import op

revision = "025"
down_revision = "024"


def upgrade():
    op.execute("""
    create function set_manager(target uuid,enabled boolean) returns uuid language sql security definer set search_path=pg_catalog as $$
      update public.users u set manager=enabled from public.users me where me.id=current_setting('app.uid')::uuid
       and me.role='owner' and not me.disabled and u.centre=me.centre and u.role='staff' and u.id=target returning u.id
    $$;
    create function location_managers() returns setof uuid language sql stable security definer set search_path=pg_catalog as $$
      select u.id from public.users u join public.users me on u.centre=me.centre where me.id=current_setting('app.uid')::uuid
       and me.role='owner' and not me.disabled and u.role='staff' and u.manager
    $$;
    revoke all on function set_manager(uuid,boolean),location_managers() from public;
    grant execute on function set_manager(uuid,boolean),location_managers() to levels_api;
    """)


def downgrade():
    raise RuntimeError("Preserve membership controls")
