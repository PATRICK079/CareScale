"""Review gates and immutable campaign revisions."""

from alembic import op

revision = "019"
down_revision = "018"


def upgrade():
    op.execute("""
    alter table campaigns add review_state text not null default 'Draft',add review_version int not null default 0,
      add brief jsonb,add approved_budget numeric(13,2);
    create table ad_policy(
      agency uuid not null,centre uuid primary key,mode text not null default 'Approval required',
      ceiling numeric(13,2),proposal jsonb,version int not null default 0,
      foreign key(agency,centre) references centres(agency,id) on delete cascade);
    create table ad_media(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,campaign uuid not null,
      mime text not null,content bytea not null,created timestamptz not null default now(),
      foreign key(agency,centre,campaign) references campaigns(agency,centre,id) on delete cascade);
    create table ad_history(
      id uuid primary key default gen_random_uuid(),agency uuid not null,centre uuid not null,campaign uuid not null,
      created timestamptz not null default clock_timestamp(),actor uuid references users on delete set null,
      author text not null,action text not null,note text,revision int not null,snapshot jsonb,
      foreign key(agency,centre,campaign) references campaigns(agency,centre,id) on delete cascade);
    create index ad_timeline on ad_history(campaign,created desc);
    create index ad_media_scope on ad_media(campaign);
    """)
    for table in ("ad_policy", "ad_media", "ad_history"):
        op.execute(f"""alter table {table} enable row level security;
        create policy scoped on {table} to levels_api using(agency=current_setting('app.agency',true)::uuid and
          (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid));
        grant select,insert on {table} to levels_api""")
    op.execute("""
      grant update on ad_policy to levels_api;
      create function ad_review_notice() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
      declare label text;
      begin
        if tg_table_name='ad_policy' then
          label:=case when new.proposal is null then 'Campaign approvals updated · '||new.mode else 'Campaign approval policy proposed for owner review' end;
        else
          select name||' · '||new.action into label from public.campaigns where id=new.campaign and centre=new.centre;
        end if;
        perform public.publish_notice(new.agency,new.centre,null,'Campaign',label,array['owner','admin','agent']);
        return new;
      end $$;
      create trigger ad_review_notice after insert on ad_history for each row execute function ad_review_notice();
      create trigger ad_policy_notice after insert or update on ad_policy for each row execute function ad_review_notice();
      drop trigger growth_changed on campaigns;
      create trigger growth_changed after insert on campaigns for each row execute function growth_change();
      create trigger ad_metrics_changed after update on campaigns for each row when(old.review_version=new.review_version) execute function growth_change();
    """)


def downgrade():
    op.execute("""drop function ad_review_notice() cascade;
    drop trigger ad_metrics_changed on campaigns;
    drop trigger growth_changed on campaigns;
    create trigger growth_changed after insert or update on campaigns for each row execute function growth_change();
    drop table ad_history,ad_media,ad_policy;
    alter table campaigns drop review_state,drop review_version,drop brief,drop approved_budget""")
