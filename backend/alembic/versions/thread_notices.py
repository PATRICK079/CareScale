"""Link communication notices to their original parent and end pending follow-ups."""

from alembic import op

revision = "011"
down_revision = "010"


def upgrade():
    op.execute("""alter table notifications add parent_lead uuid,
    add foreign key(agency,centre,parent_lead) references leads(agency,centre,id) on delete cascade;
    create index notice_parent on notifications(centre,parent_lead);
    drop trigger growth_changed on messages;
    create function thread_notice() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    declare assigned uuid; label text;
    begin
      update public.centres set growth_updated=clock_timestamp() where id=new.centre and agency=new.agency;
      select assignee into assigned from public.parent_threads where lead=new.lead;
      label:=case when new.status='Failed' then 'Demo delivery failed' when new.direction='Internal' then 'Internal note added'
              when new.provider='demo' then 'Demo '||new.channel||case when new.direction='Inbound' then ' received' else ' sent' end
              else 'Interaction logged' end;
      insert into public.notifications(agency,centre,recipient,category,message,parent_lead,mail_pending)
      select new.agency,new.centre,u.id,'Conversation',label,new.lead,u.mail_to is not null and new.provider is null
      from public.users u
      where u.agency=new.agency and (u.centre=new.centre or u.role='admin') and not u.disabled
      and not 'Conversation'=any(u.muted)
      and (assigned is null or u.id=assigned or u.role in ('owner','agent','admin'));
      if new.direction in ('Inbound','Outbound') and new.status<>'Failed' then
        update public.automation_runs set state='Skipped',updated=clock_timestamp(),result='Conversation started'
        where centre=new.centre and source=new.lead::text and kind in ('inquiry','stale') and state in ('Pending','Retrying');
      end if;
      return new;
    end $$;
    create trigger thread_notice after insert on messages for each row execute function thread_notice();
    create function stop_parent_followups() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      update public.automation_runs set state='Skipped',updated=clock_timestamp(),result='Lead closed'
      where centre=new.centre and source=new.id::text and kind in ('inquiry','stale') and state in ('Pending','Retrying');
      return new;
    end $$;
    create trigger stop_parent_followups after update of stage on leads for each row when (new.stage in ('Enrolled','Lost')) execute function stop_parent_followups();
    """)


def downgrade():
    op.execute("""drop function thread_notice() cascade;drop function stop_parent_followups() cascade;
    create trigger growth_changed after insert or update on messages for each row execute function growth_change();
    alter table notifications drop parent_lead""")
