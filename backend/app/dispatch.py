"""Run separately as the database owner. Demo mode never sends mail."""

import logging
import os
import smtplib
import ssl
import time
from email.message import EmailMessage

from sqlalchemy import text


def configured():
    return os.getenv("DEMO") != "1" and all(
        os.getenv(k)
        for k in ["SMTP_HOST", "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD", "WEB_ORIGIN"]
    )


def deadlines(engine):
    with engine.begin() as db:
        db.execute(
            text("""select publish_notice(agency,centre,id,'Overdue',title,array['admin','agent','owner','staff'])
   from tasks where due<current_date and status in ('Open','Rejected')""")
        )


def deliver(engine):
    with engine.begin() as db:
        record = db.execute(
            text("""select n.id,n.category,u.mail_to from notifications n join users u on u.id=n.recipient
   where mail_pending and attempts<5 and mail_to is not null and not category=any(muted)
   order by n.created limit 1 for update of n skip locked""")
        ).first()
        if not record:
            return False
        msg = EmailMessage()
        msg["From"] = os.environ["SMTP_FROM"]
        msg["To"] = record.mail_to
        msg["Subject"] = "CareScale · " + record.category
        msg.set_content(
            "Open CareScale to view the update. " + os.environ["WEB_ORIGIN"]
        )
        try:
            with smtplib.SMTP_SSL(
                os.environ["SMTP_HOST"],
                int(os.getenv("SMTP_PORT", "465")),
                timeout=10,
                context=ssl.create_default_context(),
            ) as client:
                client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
                client.send_message(msg)
        except (OSError, smtplib.SMTPException):
            db.execute(
                text("update notifications set attempts=attempts+1 where id=:id"),
                dict(id=record.id),
            )
            logging.error("Delivery failed for %s", record.id)
            return False
        db.execute(
            text("update notifications set mail_pending=false where id=:id"),
            dict(id=record.id),
        )
        return True


if __name__ == "__main__":
    # isort: off
    from .automation import process
    from .main import engine

    # Load the responder after application router initialization.
    from .autopilot import process_autopilot
    from .workflows import process_messages
    # isort: on

    last = 0.0
    while True:
        try:
            process(engine)
            process_autopilot(engine)
            process_messages(engine)
        except Exception as exc:
            logging.error("Worker cycle failed (%s)", type(exc).__name__)
        if time.monotonic() - last < 60:
            time.sleep(5)
            continue
        last = time.monotonic()
        deadlines(engine)
        if configured():
            for _ in range(50):
                if not deliver(engine):
                    break
        time.sleep(5)
