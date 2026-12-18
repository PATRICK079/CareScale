"""Link a direct business to a named agency representative without moving records."""

from alembic import op

revision = "026"
down_revision = "025"


def upgrade():
    op.execute("""
    create table partner_grants(
      id uuid primary key default gen_random_uuid(),centre uuid not null references centres,
      agency uuid not null references agencies,representative uuid not null references users,
      actor uuid not null references users,created timestamptz not null default now(),revoked timestamptz);
    create unique index one_active_partner on partner_grants(centre) where revoked is null;
    create function partner_locations() returns table(location_id uuid,location_name text,account_subject text)
    language sql stable security definer set search_path=pg_catalog as $$
      select c.id,c.name,u.subject from public.users me join public.partner_grants g
      on g.representative=me.id and g.agency=me.agency and g.revoked is null
      join public.centres c on c.id=g.centre and c.partner is not null
      join public.users u on u.centre=c.id and u.principal=me.id and u.role='agent'
      where me.id=current_setting('app.uid')::uuid and me.role='admin' and not me.disabled and not u.disabled
    $$;
    create function partner_name() returns text language sql stable security definer set search_path=pg_catalog as $$
      select a.name from public.partner_grants g join public.agencies a on a.id=g.agency
      where g.centre=nullif(current_setting('app.centre',true),'')::uuid and g.revoked is null and public.location_access(g.centre)
    $$;
    create function connect_partner(rep uuid,label text) returns boolean language plpgsql security definer set search_path=pg_catalog as $$
    declare actor public.users; target public.users;
    begin
      select * into strict actor from public.users where id=current_setting('app.uid')::uuid and role='owner' and not disabled;
      perform 1 from public.centres c join public.agencies a on a.id=c.agency where c.id=actor.centre and c.partner is null and a.direct_business for update of c;
      if not found then return false;end if;
      select u.* into target from public.users u join public.agencies a on a.id=u.agency
        where u.id=rep and u.role='admin' and not u.disabled and a.name=label and not a.direct_business;
      if not found then return false;end if;
      insert into public.partner_grants(centre,agency,representative,actor) values(actor.centre,target.agency,rep,actor.id);
      insert into public.users(subject,agency,centre,role,principal,display_name)
        values('partner-'||gen_random_uuid(),actor.agency,actor.centre,'agent',rep,label)
        on conflict(principal,centre) where principal is not null do update set disabled=false;
      update public.centres set partner=agency,services='{}' where id=actor.centre;
      update public.client_subscriptions set agreement=array['leads','campaigns','conversations','tours','enrollments'] where centre=actor.centre;
      insert into public.location_audit(centre,actor,event) values(actor.centre,actor.id,'Agency representative connected');
      return true;
    end $$;
    create function end_partnership() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      if new.partner is null and old.partner is not null then
        update public.partner_grants set revoked=now() where centre=new.id and revoked is null;
      end if;
      return new;
    end $$;
    create trigger end_partnership after update of partner on centres for each row execute function end_partnership();
    revoke all on function partner_locations(),partner_name(),connect_partner(uuid,text) from public;
    grant execute on function partner_locations(),partner_name(),connect_partner(uuid,text) to levels_api;
    """)


def downgrade():
    raise RuntimeError("Preserve partnership history. Use a forward migration.")
