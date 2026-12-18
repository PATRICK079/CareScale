"""Provider mappings and cumulative advertising metrics."""

from alembic import op

revision = "018"
down_revision = "017"


def upgrade():
    for table, scope in (
        ("campaigns", "agency,centre"),
        ("acquisition_campaigns", "agency"),
    ):
        op.execute(f"""alter table {table}
          add platform text not null default 'Other' check(platform in ('Other','Meta Ads','Google Ads')),
          add account_id text, add external_id text,
          add impressions bigint check(impressions>=0),add clicks bigint check(clicks>=0),
          add starts_on date, add ends_on date,
          add ad_updated timestamptz not null default now(),
          add metric_source text not null default 'Manual',
          add check((account_id is null)=(external_id is null)),
          add check(external_id is null or platform<>'Other'),
          add check(ends_on>=starts_on),
          add unique({scope},platform,account_id,external_id)""")


def downgrade():
    for table in ("campaigns", "acquisition_campaigns"):
        op.execute(f"""alter table {table} drop platform,drop account_id,drop external_id,
          drop impressions,drop clicks,drop starts_on,drop ends_on,drop ad_updated,drop metric_source""")
