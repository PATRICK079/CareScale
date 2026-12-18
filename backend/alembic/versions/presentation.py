from alembic import op

revision = "008"
down_revision = "007"


def upgrade():
    op.execute("""alter table agencies add brand_name text,add logo text,add accent text;
 grant update(brand_name,logo,accent) on agencies to levels_api;""")
    for table in ("campaigns", "acquisition_campaigns"):
        op.execute(f"""alter table {table} add budget numeric(13,2) check(budget>=0),
  add contribution numeric(13,2) check(contribution>=0),
  add roi numeric generated always as (round(100*(contribution-spend)/nullif(spend,0),2)) stored""")


def downgrade():
    for table in ("campaigns", "acquisition_campaigns"):
        op.execute(f"alter table {table} drop roi,drop contribution,drop budget")
    op.execute("alter table agencies drop brand_name,drop logo,drop accent")
