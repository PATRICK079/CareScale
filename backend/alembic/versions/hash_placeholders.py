"""Convert saved templates and pending snapshots without touching message history."""

from sqlalchemy import text

from alembic import op

revision = "014"
down_revision = "013"


def convert(reverse=False):
    for name in (
        "parent_first_name",
        "daycare_name",
        "appointment_date",
        "appointment_time",
        "booking_url",
        "daycare_phone",
        "daycare_address",
        "available_spaces",
    ):
        old, new = "{{" + name + "}}", "#" + name + "#"
        if reverse:
            old, new = new, old
        for table, condition in (
            ("message_rules", "true"),
            ("scheduled_messages", "state='Scheduled'"),
        ):
            op.get_bind().execute(
                text(
                    f"update {table} set body=replace(body,:old,:new) where {condition} and strpos(body,:old)>0"
                ),
                dict(old=old, new=new),
            )


def upgrade():
    convert()


def downgrade():
    convert(True)
