"""PostgreSQL work queue. Every effect commits with the corresponding run."""

from datetime import datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import text

from .membership import access


def allowed(m, kind):
    if not m["active"]:
        return "Membership inactive"
    if "automations" not in m["enabled"]:
        return "Plan does not include automations"
    service = {
        "inquiry": "leads",
        "stale": "leads",
        "tour": "tours",
        "target": "enrollments",
        "webhook": "leads",
    }[kind]
    if service == "tours" and service not in m["enabled"]:
        return "Tours unavailable on plan"
    if service not in m["agreement"]:
        return "Missing agency agreement for " + service
    if service not in m["services"]:
        return "Owner permission required for " + service
    return None


def schedule(db):
    db.execute(
        text("""insert into automation_runs(agency,centre,kind,source)
 select c.agency,c.id,'target',to_char(now() at time zone c.zone,'YYYY-MM') from centres c
 join automation_rules r on r.centre=c.id and r.kind='target' and r.enabled
 where c.target>0 and c.target>(select count(*) from enrollments e where e.centre=c.id
 and date_trunc('month',e.start_date::timestamp)=date_trunc('month',now() at time zone c.zone))
 on conflict do nothing""")
    )


def apply(db, run):
    c = db.execute(
        text("select * from centres where agency=:a and id=:c for update"),
        dict(a=run.agency, c=run.centre),
    ).one()
    reason = allowed(access(db, c.id), run.kind)
    if reason:
        return "Skipped", reason, None
    if run.kind == "webhook":
        from .connectors import import_event

        return import_event(db, run)
    rule = db.execute(
        text("select * from automation_rules where centre=:c and kind=:k for update"),
        dict(c=c.id, k=run.kind),
    ).one()
    if not rule.enabled:
        return "Skipped", "Rule disabled", None
    local = datetime.now(ZoneInfo(c.zone)).date()
    if run.kind == "target":
        if run.source != local.strftime("%Y-%m"):
            return "Skipped", "Period ended", None
        count = db.scalar(
            text(
                "select count(*) from enrollments where centre=:c and to_char(start_date,'YYYY-MM')=:period"
            ),
            dict(c=c.id, period=run.source),
        )
        if count >= c.target:
            return "Skipped", "Target met", None
        message = f"{c.name} · {count} of {c.target} enrollment starts in {run.source}"
        db.execute(
            text(
                "select publish_notice(:a,:c,null,'Enrollment target',:msg,array['admin','agent'])"
            ),
            dict(a=c.agency, c=c.id, msg=message),
        )
        return "Completed", message, None
    lid = UUID(run.source)
    if run.kind == "tour":
        lid = db.scalar(
            text(
                "select lead from appointments where centre=:c and id=:id and status='Completed'"
            ),
            dict(c=c.id, id=lid),
        )
    lead = db.execute(
        text("select id,name,stage from leads where centre=:c and id=:id"),
        dict(c=c.id, id=lid),
    ).first()
    if not lead or lead.stage in ("Lost", "Enrolled"):
        return "Skipped", "Lead unavailable or closed", None
    if run.kind != "tour" and (
        lead.stage != "New lead"
        or db.scalar(
            text(
                "select exists(select 1 from messages where centre=:c and lead=:id and direction in ('Outbound','Inbound') and status<>'Failed')"
            ),
            dict(c=c.id, id=lid),
        )
    ):
        return "Skipped", "No longer awaiting first contact", None
    if run.kind == "stale":
        prior = db.scalar(
            text("""select t.id from tasks t join automation_runs ar on ar.task=t.id
  where ar.centre=:c and ar.kind='inquiry' and ar.source=:source and t.status in ('Open','Rejected') for update of t"""),
            dict(c=c.id, source=run.source),
        )
        if prior:
            db.execute(
                text(
                    "update tasks set priority=:priority,title=:title,due=:due,modified=now() where id=:id"
                ),
                dict(
                    priority=rule.priority,
                    title=f"{rule.title} · {lead.name}",
                    due=local + timedelta(days=rule.due_days),
                    id=prior,
                ),
            )
            db.execute(
                text(
                    "select publish_notice(:a,:c,:t,'Follow-up',:message,array['owner','staff'])"
                ),
                dict(a=c.agency, c=c.id, t=prior, message=rule.title),
            )
            return "Completed", "Escalated the existing follow-up", prior
    tid = db.scalar(
        text("""insert into tasks(agency,centre,title,category,priority,due,instructions,parent_lead)
 values(:a,:c,:title,'Lead management',:priority,:due,:instructions,:parent) returning id"""),
        dict(
            a=c.agency,
            c=c.id,
            title=f"{rule.title} · {lead.name}",
            priority=rule.priority,
            due=local + timedelta(days=rule.due_days),
            parent=lid,
            instructions=f"Open Parent Leads and review {lead.name} before contacting the family.",
        ),
    )
    return "Completed", "Created a follow-up task", tid


def process(engine, limit=50):
    with engine.begin() as db:
        schedule(db)
    for _ in range(limit):
        with engine.begin() as db:
            run = db.execute(
                text("""select * from automation_runs where state in ('Pending','Retrying') and next_try<=now()
   order by next_try,id limit 1 for update skip locked""")
            ).first()
            if not run:
                break
            task = None
            try:
                with db.begin_nested():
                    status, result, task = apply(db, run)
            except Exception as exc:
                import logging

                logging.warning("Automation %s failed (%s)", run.id, type(exc).__name__)
                status = "Failed" if run.attempts >= 4 else "Retrying"
                result = "Processing failed · " + type(exc).__name__
            db.execute(
                text("""update automation_runs set state=:state,attempts=attempts+1,result=:msg,task=:task,
   payload=case when :state in ('Completed','Skipped') then null else payload end,updated=now(),next_try=:due where id=:id"""),
                dict(
                    state=status,
                    msg=result,
                    task=task,
                    id=run.id,
                    due=datetime.now(timezone.utc)
                    + timedelta(seconds=30 * 2**run.attempts),
                ),
            )
            if status == "Failed":
                db.execute(
                    text(
                        "select publish_notice(:a,:c,null,'Integration failure',:msg,array['admin'])"
                    ),
                    dict(
                        a=run.agency,
                        c=run.centre,
                        msg="Review failed job in Automations · " + run.kind,
                    ),
                )
    with engine.begin() as db:
        db.execute(
            text(
                "insert into worker_health values('automations',now()) on conflict(name) do update set checked=now()"
            )
        )
