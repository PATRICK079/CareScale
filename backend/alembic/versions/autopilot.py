"""Opt-in simulated replies and centre-scoped decision history."""

from alembic import op

revision = "016"
down_revision = "015"


def upgrade():
    op.execute("""alter table copilot_settings drop constraint copilot_settings_mode_check,
      add column autopilot jsonb,
      add constraint copilot_settings_mode_check check(mode in ('Manual','Copilot') or
        (mode='Autopilot' and provider='simulator' and autopilot is not null));
    alter table messages add autonomous boolean not null default false;
    create table autopilot_runs(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,lead uuid not null,
      inbound uuid not null unique,reply uuid,appointment uuid,offered timestamptz,offer_closed boolean not null default false,revision timestamptz not null,
      created timestamptz not null default clock_timestamp(),updated timestamptz not null default clock_timestamp(),
      due timestamptz not null,state text not null default 'Pending',intent text,score int,reason text,
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade,
      foreign key(agency,centre,inbound) references messages(agency,centre,id) on delete cascade,
      foreign key(agency,centre,reply) references messages(agency,centre,id) on delete set null (reply),
      foreign key(agency,centre,appointment) references appointments(agency,centre,id) on delete set null (appointment));
    create index autopilot_queue on autopilot_runs(due) where state='Pending';
    create index autopilot_history on autopilot_runs(centre,updated desc);
    create index autopilot_thread on autopilot_runs(lead,created desc);
    alter table autopilot_runs enable row level security;
    create policy scoped on autopilot_runs to levels_api using(agency=current_setting('app.agency',true)::uuid and
        (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select on autopilot_runs to levels_api;

    create function autopilot_event() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    begin
      if tg_table_name='copilot_settings' then
        update public.autopilot_runs set state='Cancelled',reason='Assistant settings changed',updated=clock_timestamp()
          where centre=new.centre and state='Pending';
      elsif tg_table_name='parent_threads' then
        update public.autopilot_runs set offer_closed=true where lead=new.lead and offered is not null and not offer_closed;
        update public.autopilot_runs set state='Cancelled',reason='Thread control or consent changed',updated=clock_timestamp()
          where lead=new.lead and state='Pending';
      elsif tg_table_name='leads' then
        update public.autopilot_runs set offer_closed=true where lead=new.id and offered is not null and not offer_closed;
        update public.autopilot_runs set state='Cancelled',reason='Lead closed',updated=clock_timestamp()
          where lead=new.id and state='Pending' and new.stage in ('Lost','Enrolled');
      elsif new.direction='Outbound' and not new.autonomous and new.status<>'Failed' then
        update public.autopilot_runs set state='Cancelled',reason='Conversation already answered',updated=clock_timestamp()
          where lead=new.lead and state='Pending';
      elsif new.direction='Inbound' and new.provider='demo' and new.status='Received' then
        insert into public.autopilot_runs(agency,centre,lead,inbound,revision,due)
        select new.agency,new.centre,new.lead,new.id,s.updated,clock_timestamp()+make_interval(secs=>(s.autopilot->>'delay_seconds')::int)
        from public.copilot_settings s join public.parent_threads t on t.centre=s.centre
        join public.leads l on l.id=t.lead
        where s.centre=new.centre and s.mode='Autopilot' and s.provider='simulator' and s.verified_by is not null
        and t.lead=new.lead and not(t.manual or t.blocked or t.archived) and l.stage not in ('Lost','Enrolled')
        on conflict do nothing;
      end if;
      return new;
    end $$;
    create trigger assistant_inbox after insert on messages for each row execute function autopilot_event();
    create trigger assistant_control after update of manual,archived,blocked,sms,email on parent_threads for each row
      when(new.manual or new.archived or new.blocked or (old.sms and not new.sms) or (old.email and not new.email)) execute function autopilot_event();
    create trigger assistant_config after update on copilot_settings for each row execute function autopilot_event();
    create trigger assistant_close after update of stage on leads for each row when(new.stage in ('Lost','Enrolled','Tour scheduled')) execute function autopilot_event();
    """)


def downgrade():
    op.execute("""drop function autopilot_event() cascade;
    drop table autopilot_runs;
    alter table messages drop autonomous;
    update copilot_settings set mode='Manual' where mode='Autopilot';
    alter table copilot_settings drop constraint copilot_settings_mode_check, drop autopilot,
      add constraint copilot_settings_mode_check check(mode in ('Manual','Copilot'))""")
