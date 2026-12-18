from alembic import op

revision = "012"
down_revision = "011"


def upgrade():
    op.execute("""alter table communication_settings add address text;
    alter table appointments add unique(agency,centre,id);
    create table message_rules(
      agency uuid not null,centre uuid not null,kind text not null,body text not null,channel text not null check(channel in ('SMS','Email')),
      enabled boolean not null,delay_minutes int not null check(delay_minutes between 0 and 525600),exit_stage text,manager text not null,
      editor uuid references users on delete set null,updated timestamptz not null default now(),
      primary key(centre,kind),foreign key(agency,centre) references centres(agency,id) on delete cascade);
    create table scheduled_messages(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,lead uuid not null,
      kind text not null,source text not null,tour uuid,channel text not null,body text not null,manager text not null,exit_stage text,
      created timestamptz not null default now(),updated timestamptz not null default now(),due timestamptz not null,
      state text not null default 'Scheduled',reason text,attempts int not null default 0,message uuid references messages on delete set null,
      unique(centre,kind,source),foreign key(centre,kind) references message_rules on delete cascade,
      foreign key(agency,centre,lead) references leads(agency,centre,id) on delete cascade,
      foreign key(agency,centre,tour) references appointments(agency,centre,id) on delete cascade);
    create index scheduled_due on scheduled_messages(due) where state='Scheduled';
    create index scheduled_parent on scheduled_messages(centre,lead,state);
    create index scheduled_history on scheduled_messages(centre,updated desc);
    """)
    for table, rights in [
        ("message_rules", "select,insert,update"),
        ("scheduled_messages", "select,update(state,updated,reason)"),
    ]:
        op.execute(f"""alter table {table} enable row level security;
        create policy scoped on {table} to levels_api using(agency=current_setting('app.agency',true)::uuid and
        (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
        grant {rights} on {table} to levels_api""")
    op.execute("""create function communication_event() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    declare kinds text[]; parent uuid; event_key text; appointment uuid; starts_at timestamptz;
    begin
      if tg_table_name='messages' then
        update public.scheduled_messages set state='Cancelled',reason='Parent replied',updated=clock_timestamp()
        where lead=new.lead and state='Scheduled' and kind not in ('confirmation','reminder','enrolled');
        return new;
      elsif tg_table_name='parent_threads' then
        parent:=new.lead;
        update public.scheduled_messages set state='Cancelled',reason='Consent or human control changed',updated=clock_timestamp()
        where lead=parent and state='Scheduled' and (new.blocked or new.manual or new.archived or
          (channel='SMS' and not new.sms) or (channel='Email' and not new.email));
        if not (new.sms or new.email) or old.sms or old.email or new.manual or new.blocked or new.archived then return new; end if;
        if not exists(select 1 from public.leads where id=parent and stage='New lead')
          or exists(select 1 from public.messages where lead=parent and direction in ('Inbound','Outbound') and status<>'Failed') then return new;end if;
        kinds:=array['welcome','qualification','followup','invite','reactivation'];
      elsif tg_table_name='leads' then
        parent:=new.id;
        update public.scheduled_messages set state='Cancelled',reason='Lead stage changed',updated=clock_timestamp()
        where lead=parent and state='Scheduled' and (new.stage in ('Lost','Enrolled') or exit_stage=new.stage
         or (kind in ('welcome','qualification','followup','invite','reactivation') and new.stage<>'New lead')
         or (kind='pending' and new.stage<>'Enrollment pending') or (kind='waitlist' and new.stage<>'Waitlisted'));
        kinds:=case new.stage when 'Enrolled' then array['enrolled'] when 'Enrollment pending' then array['pending']
        when 'Waitlisted' then array['waitlist'] else array[]::text[] end;
      else
        parent:=new.lead; appointment:=new.id;starts_at:=new.starts;
        if tg_op='UPDATE' and new.starts=old.starts and new.status in ('Scheduled','Confirmed') and old.status in ('Scheduled','Confirmed') then return new;end if;
        update public.scheduled_messages set state='Cancelled',reason='Tour changed',updated=clock_timestamp()
        where tour=appointment and state='Scheduled';
        event_key:=appointment::text||'/'||extract(epoch from starts_at)::text;
        kinds:=case when new.status in ('Scheduled','Confirmed') then array['confirmation','reminder']
          when new.status='Completed' then array['posttour'] when new.status='No show' then array['missed'] else array[]::text[] end;
      end if;
      insert into public.scheduled_messages(agency,centre,lead,kind,source,tour,channel,body,manager,exit_stage,due)
      select r.agency,r.centre,parent,r.kind,coalesce(event_key,parent::text),appointment,r.channel,r.body,r.manager,r.exit_stage,
        case when r.kind='reminder' then starts_at-make_interval(mins=>r.delay_minutes) else now()+make_interval(mins=>r.delay_minutes) end
      from public.message_rules r join public.parent_threads t on t.lead=parent and r.centre=t.centre
      where r.enabled and r.kind=any(kinds) and not(t.manual or t.archived or t.blocked)
       and ((r.channel='SMS' and t.sms) or (r.channel='Email' and t.email))
       and (r.kind<>'reminder' or starts_at-make_interval(mins=>r.delay_minutes)>now())
      on conflict do nothing;
      return new;
    end $$;
    create trigger reply_stop after insert on messages for each row when (new.direction='Inbound') execute function communication_event();
    create trigger consent_workflows after update of sms,email,blocked,manual,archived on parent_threads for each row execute function communication_event();
    create trigger stage_workflows after update of stage on leads for each row when (new.stage is distinct from old.stage) execute function communication_event();
    create trigger tour_workflows after insert or update of status,starts on appointments for each row execute function communication_event();
    """)


def downgrade():
    op.execute("""drop function communication_event() cascade;drop table scheduled_messages,message_rules;
    alter table communication_settings drop address;alter table appointments drop constraint appointments_agency_centre_id_key""")
