"""Scoped advertising credentials and dated provider reports."""

from alembic import op

revision = "021"
down_revision = "020"


def upgrade():
    op.execute("""
    create table ad_accounts(
      id uuid primary key default gen_random_uuid(),agency uuid not null references agencies on delete cascade,
      centre uuid,platform text not null check(platform in ('Meta Ads','Google Ads')),
      account_id text not null,secret bytea,generation int not null default 1,
      updated timestamptz not null default now(),verified timestamptz,
      unique nulls not distinct(agency,centre,platform,account_id),
      foreign key(agency,centre) references centres(agency,id) on delete cascade);
    create table ad_reports(
      id uuid primary key default gen_random_uuid(),agency uuid not null references agencies on delete cascade,
      centre uuid,client_campaign uuid,agency_campaign uuid,
      platform text not null,account_id text not null,external_id text not null,
      starts date not null,ends date not null,created timestamptz not null default clock_timestamp(),
      actor uuid references users on delete set null,error text,currency text,spend numeric(24,6),clicks bigint,impressions bigint,
      check((centre is null and agency_campaign is not null and client_campaign is null) or
      (centre is not null and client_campaign is not null and agency_campaign is null)),
      foreign key(agency,centre,client_campaign) references campaigns(agency,centre,id) on delete cascade,
      foreign key(agency,agency_campaign) references acquisition_campaigns(agency,id) on delete cascade);
    create index client_ad_reports on ad_reports(agency,centre,client_campaign,created desc);
    create index agency_ad_reports on ad_reports(agency,agency_campaign,created desc);
    alter table ad_accounts enable row level security;
    alter table ad_reports enable row level security;
    create policy scoped on ad_accounts to levels_api using(agency=current_setting('app.agency',true)::uuid and
       exists(select 1 from users where id=current_setting('app.uid',true)::uuid and role='admin' and not disabled));
    create policy scoped on ad_reports to levels_api using(agency=current_setting('app.agency',true)::uuid and
      ((centre is not null and (current_setting('app.centre',true)='' or centre=nullif(current_setting('app.centre',true),'')::uuid)) or
       exists(select 1 from users where id=current_setting('app.uid',true)::uuid and role='admin' and not disabled)));
    grant select,insert,update on ad_accounts to levels_api;
    grant select,insert on ad_reports to levels_api;
    create function ad_report_notice() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
      begin
        if new.centre is not null then
          insert into public.integration_activity(agency,centre,provider,actor,action)
          values(new.agency,new.centre,new.platform,new.actor,coalesce(new.error,'Campaign report imported'));
          if new.error is not null then
            perform public.publish_notice(new.agency,new.centre,null,'Integration failure',new.platform||' · '||new.error,array['admin']);
          end if;
        end if;
        return new;
      end $$;
    create trigger ad_report_notice after insert on ad_reports for each row execute function ad_report_notice();
    """)


def downgrade():
    op.execute(
        "drop function ad_report_notice() cascade;drop table ad_reports,ad_accounts"
    )
