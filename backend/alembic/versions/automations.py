from alembic import op

revision = "009"
down_revision = "008"


def upgrade():
    for name, fields in {
        "automation_rules": """kind text not null check(kind in ('inquiry','stale','tour','target')),
  enabled boolean not null default false,wait_hours int not null default 24 check(wait_hours between 1 and 720),
  due_days int not null default 1 check(due_days between 0 and 30),
  priority text not null default 'High',title text not null,unique(centre,kind)""",
        "integrations": """provider text not null, secret bytea, generation int not null default 1,
  verified timestamptz, last_error text,unique(centre,provider),unique(agency,centre,id)""",
        "integration_activity": """provider text not null,action text not null,actor uuid""",
        "automation_runs": """kind text not null,source text not null,state text not null default 'Pending',
  attempts int not null default 0, next_try timestamptz not null default now(),result text,
  task uuid references tasks on delete set null, payload bytea,connector uuid,generation integer,
  foreign key(agency,centre,connector) references integrations(agency,centre,id) on delete cascade,
  unique(centre,kind,source)""",
    }.items():
        scope = "agency=current_setting('app.agency',true)::uuid and exists(select 1 from users where id=current_setting('app.uid',true)::uuid and role='admin' and not disabled)"
        rights = {
            "automation_rules": "select,update",
            "integrations": "select,insert,update",
            "integration_activity": "select,insert",
            "automation_runs": "select,update(state,attempts,next_try,updated,result)",
        }[name]
        op.execute(f"""create table {name}(id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,
  created timestamptz not null default now(),updated timestamptz not null default now(),
  foreign key(agency,centre) references centres(agency,id) on delete cascade,{fields});
  alter table {name} enable row level security;
  create policy scoped on {name} to levels_api using({scope}) with check({scope});
  grant {rights} on {name} to levels_api;
  create index {name}_scope on {name}(agency,centre,updated desc)""")
    op.execute("""create table worker_health(name text primary key,checked timestamptz not null);
 grant select on worker_health to levels_api;
 create index pending_runs on automation_runs(next_try) where state in ('Pending','Retrying');
 create function init_rules(a uuid,c uuid) returns void language sql set search_path=pg_catalog as $$
 insert into public.automation_rules(agency,centre,kind,title,priority,due_days) values
 (a,c,'inquiry','Follow up with new parent','High',0),
 (a,c,'stale','Urgent parent follow-up','Urgent',0),
 (a,c,'tour','Follow up after facility tour','High',1),
 (a,c,'target','Monthly enrollment target review','Normal',0)
 on conflict do nothing
 $$;
 revoke all on function init_rules from public;
 select init_rules(agency,id) from centres;
 create function queue_growth() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
 begin
 if tg_table_name='centres' then
  perform public.init_rules(new.agency,new.id);
 elsif tg_table_name='leads' then
  insert into public.automation_runs(agency,centre,kind,source,next_try)
  select new.agency,new.centre,r.kind,new.id::text,
  case when r.kind='stale' then new.created+make_interval(hours=>r.wait_hours) else now() end
  from public.automation_rules r where r.centre=new.centre and r.enabled and r.kind in ('inquiry','stale')
  on conflict do nothing;
 elsif new.status='Completed' then
  insert into public.automation_runs(agency,centre,kind,source)
  select new.agency,new.centre,'tour',new.id::text from public.automation_rules
  where centre=new.centre and enabled and kind='tour' on conflict do nothing;
 end if;
 return new;
 end $$;
 create trigger centre_rules after insert on centres for each row execute function queue_growth();
 create trigger lead_rules after insert on leads for each row execute function queue_growth();
 create trigger tour_rules after insert or update of status on appointments for each row execute function queue_growth();
 """)


def downgrade():
    op.execute("""drop function queue_growth() cascade;
 drop function init_rules;
 drop table automation_runs,automation_rules,integration_activity,integrations,worker_health""")
