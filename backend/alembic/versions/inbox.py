from alembic import op

revision = "004"
down_revision = "003"


def upgrade():
    op.execute("""
    alter table users add display_name text, add appearance text not null default 'system',
      add muted text[] not null default '{}', add mail_to text;
    grant update(display_name,appearance,muted,mail_to) on users to levels_api;
    alter table agencies add community text,add upgrade_url text,add report_tiers text[] not null default '{}';
    grant update(community,upgrade_url,report_tiers) on agencies to levels_api;
    alter table tasks add onboarding boolean not null default false;
    update tasks set onboarding=true where template in(select id from templates where name='Centre onboarding');
    create table notifications(
      id uuid primary key default gen_random_uuid(),created timestamptz not null default now(),
      agency uuid not null,centre uuid not null,recipient uuid not null references users on delete cascade,
      category text not null,message text not null,task uuid references tasks on delete cascade,
      seen timestamptz,mail_pending boolean not null default false,attempts int not null default 0,
      foreign key(agency,centre) references centres(agency,id) on delete cascade);
    create index inbox_latest on notifications(recipient,created desc);
    create unique index deadline_once on notifications(recipient,task) where category='Overdue';
    alter table notifications enable row level security;
    create policy own on notifications to levels_api using(
      recipient=current_setting('app.uid',true)::uuid and agency=current_setting('app.agency',true)::uuid
      and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
    grant select,update(seen) on notifications to levels_api;
    """)
    op.execute("""
    create function publish_notice(a uuid,c uuid,t uuid,k text,msg text,audience text[])
    returns void language sql set search_path=pg_catalog as $$
    insert into public.notifications(agency,centre,recipient,category,message,task,mail_pending)
      select a,c,id,k,msg,t,mail_to is not null from public.users
      where agency=a and (centre=c or role='admin') and role=any(audience)
        and not k=any(muted) on conflict do nothing
    $$;
    revoke all on function publish_notice from public;
    """)
    op.execute("""
    create function notify_change() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    declare audience text[]:=array['owner','staff']; label text;
    begin
      if tg_table_name='centres' then
        if new.tier is distinct from old.tier then
         perform public.publish_notice(new.agency,new.id,null,'Membership','Plan changed to '||new.tier,array['owner','admin','agent']);
        end if;
        if new.enrolled is distinct from old.enrolled then
         perform public.publish_notice(new.agency,new.id,null,'Enrollment','Enrollment updated to '||new.enrolled,array['owner','staff','admin','agent']);
        end if;
      elsif tg_table_name='tasks' then
        perform public.publish_notice(new.agency,new.centre,new.id,'Assigned',new.title,audience);
      elsif tg_table_name='users' then
        if new.role in ('owner','staff') then
          insert into public.notifications(agency,centre,recipient,category,message,task)
          select agency,centre,new.id,'Assigned',title,id from public.tasks
          where centre=new.centre and agency=new.agency and status in ('Open','Rejected');
        end if;
      else
        select title into label from public.tasks where id=new.task;
        if new.action='Review' then audience:=array['admin','agent']; end if;
        perform public.publish_notice(new.agency,new.centre,new.task,
          case new.action when 'Review' then 'Submitted' when 'Completed' then 'Approved' else 'Changes requested' end,label,audience);
      end if;
      return new;
    end $$;
    create trigger assigned after insert on tasks for each row execute function notify_change();
    create trigger reviewed after insert on events for each row execute function notify_change();
    create trigger edited after update on centres for each row execute function notify_change();
    create trigger joined after insert on users for each row execute function notify_change();
    """)
    op.execute("""
    insert into notifications(agency,centre,recipient,category,message,task)
      select t.agency,t.centre,u.id,'Assigned',t.title,t.id from tasks t join users u on t.centre=u.centre
      where u.role in ('owner','staff') and t.status in ('Open','Rejected');
    """)


def downgrade():
    op.execute("""
    drop function notify_change() cascade;
    drop function publish_notice;
    drop table notifications;
    alter table tasks drop onboarding;
    alter table agencies drop community,drop upgrade_url,drop report_tiers;
    alter table users drop display_name,drop appearance,drop muted,drop mail_to;
    """)
