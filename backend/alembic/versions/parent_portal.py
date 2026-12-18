"""One private enrollment application per parent lead."""

from alembic import op

revision = "022"
down_revision = "021"


def upgrade():
    op.execute("""
    create table parent_applications(
      agency uuid not null,centre uuid not null,lead uuid primary key,
      state text not null default 'Invited' check(state in ('Invited','Draft','Submitted','Changes requested','Approved','Enrolled','Closed')),
      token_hash text unique,expires timestamptz,version int not null default 1,
      answers jsonb not null default '{}',feedback text,submitted timestamptz,
      created timestamptz not null default clock_timestamp(),updated timestamptz not null default clock_timestamp(),
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade);
    create index application_queue on parent_applications(agency,centre,updated desc);
    alter table parent_applications enable row level security;
    create policy scoped on parent_applications to levels_api using(agency=current_setting('app.agency',true)::uuid and
      (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select,insert,update on parent_applications to levels_api;
    create function application_stage() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      update public.parent_applications set state=case when new.stage='Enrolled' and state='Approved' then 'Enrolled' else 'Closed' end,
        token_hash=case when new.stage='Enrolled' and state='Approved' then token_hash end,
        updated=clock_timestamp(),version=version+1
        where lead=new.id and centre=new.centre and state<>'Closed';
      return new;
    end $$;
    create trigger application_stage after update of stage on leads for each row
       when(new.stage in ('Lost','Enrolled') and old.stage is distinct from new.stage) execute function application_stage();
    create function application_notice() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      if new.state in ('Submitted','Approved','Changes requested') and new.state is distinct from old.state then
        insert into public.notifications(agency,centre,recipient,category,message,parent_lead,mail_pending)
        select new.agency,new.centre,u.id,'Enrollment','Parent application · '||new.state,new.lead,u.mail_to is not null
        from public.users u join public.centres c on c.id=new.centre join public.client_subscriptions s on s.centre=c.id
        where u.agency=new.agency and not u.disabled and not 'Enrollment'=any(u.muted)
          and ((u.role='owner' and u.centre=new.centre) or
          ((u.role='admin' or (u.role='agent' and u.centre=new.centre))
           and 'enrollments'=any(c.services) and 'enrollments'=any(s.agreement)));
      end if;
      return new;
    end $$;
    create trigger application_notice after update on parent_applications for each row execute function application_notice();
    """)


def downgrade():
    op.execute(
        "drop function application_stage(),application_notice() cascade; drop table parent_applications"
    )
