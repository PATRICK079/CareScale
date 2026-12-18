from alembic import op

revision = "007"
down_revision = "006"


def upgrade():
    op.execute("""
 drop trigger reviewed on events;
 create trigger reviewed after insert on events for each row when (new.action in ('Review','Completed','Rejected')) execute function notify_change();
 alter table users add disabled boolean not null default false,add unique(agency,centre,id);
 alter table tasks add instructions text not null default '',add priority text not null default 'Normal',
 add category text not null default 'General',add assignee uuid,add cadence text not null default 'Once',
 add previous_task uuid unique references tasks on delete set null,add modified timestamptz not null default now(),
 add foreign key(agency,centre,assignee) references users(agency,centre,id);
 update tasks set category='Onboarding' where onboarding;
 create table documents(
 id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,task uuid,
 created timestamptz not null default now(),uploader uuid not null references users,
 filename text not null,mime text not null,content bytea not null check(octet_length(content) between 1 and 16777216),
 foreign key(agency,centre) references centres(agency,id) on delete cascade,
 foreign key(agency,centre,task) references tasks(agency,centre,id) on delete cascade);
 create index documents_scope on documents(agency,centre,created desc);
 alter table documents enable row level security;
 create policy scoped on documents to levels_api using(agency=current_setting('app.agency',true)::uuid
 and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid))
 with check(agency=current_setting('app.agency',true)::uuid and uploader=current_setting('app.uid',true)::uuid
 and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
 grant select,insert on documents to levels_api;
 grant select(id,agency,centre,email,role,created),delete on invitations to levels_api;
 create function roster() returns table(id uuid,centre uuid,role text,name text,disabled boolean)
 language sql stable security definer set search_path=pg_catalog as $$
 select target.id,target.centre,target.role,coalesce(target.display_name,case when target.role='owner' then c.owner_name else initcap(target.role)||' '||left(target.id::text,5) end),target.disabled
 from public.users me join public.users target on me.agency=target.agency
 join public.centres c on c.id=target.centre
 where me.id=current_setting('app.uid',true)::uuid and not me.disabled and
 (me.role='admin' or (me.centre=target.centre and (me.role='agent' or target.role in ('owner','staff'))))
 $$;
 create function team_access(target uuid,blocked boolean) returns uuid
 language sql security definer set search_path=pg_catalog as $$
 update public.users u set disabled=blocked from public.users me
 where u.id=target and me.id=current_setting('app.uid',true)::uuid and not me.disabled
 and me.agency=u.agency and me.id<>u.id
 and ((me.role='admin' and u.role in ('agent','owner','staff')) or (me.role='owner' and me.centre=u.centre and u.role='staff'))
 returning u.id
 $$;
 revoke all on function roster(),team_access(uuid,boolean) from public;
 grant execute on function roster(),team_access(uuid,boolean) to levels_api;
 create function filter_assignment() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
 begin
 if exists(select 1 from public.users where id=new.recipient and disabled) then return null;end if;
 if new.category in ('Assigned','Overdue','Approved','Changes requested') and exists(
 select 1 from public.tasks t join public.users u on u.id=new.recipient where t.id=new.task and t.assignee is not null and t.assignee<>new.recipient and u.role in ('staff','owner')) then return null;end if;
 return new;
 end $$;
 create trigger targeted before insert on notifications for each row execute function filter_assignment();
 create function reassigned() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
 begin
 if old.assignee is distinct from new.assignee then
 perform public.publish_notice(new.agency,new.centre,new.id,'Assigned',new.title,array['owner','staff']);
 end if;
 return new;
 end $$;
 create trigger task_reassigned after update of assignee on tasks for each row execute function reassigned();
 """)


def downgrade():
    op.execute("""
 drop trigger reviewed on events;
 create trigger reviewed after insert on events for each row execute function notify_change();
 drop function filter_assignment() cascade;
 drop function reassigned() cascade;
 drop function roster(),team_access(uuid,boolean);
 revoke select(id,agency,centre,email,role,created),delete on invitations from levels_api;
 drop table documents;
 alter table tasks drop instructions,drop priority,drop category,drop assignee,drop cadence,drop previous_task,drop modified;
 alter table users drop disabled,drop constraint users_agency_centre_id_key;
 """)
