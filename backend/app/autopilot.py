"""Rule-based demo responder. No model, credentials or network transport."""

import logging
import re
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import Field, NaiveDatetime, model_validator
from sqlalchemy import text

from . import growth, membership, messaging
from .main import demo, query


class Controls(growth.Payload):
    delay_seconds: int = Field(default=60, ge=5, le=3600)
    threshold: int = Field(default=85, ge=75, le=100)
    daily_limit: int = Field(default=3, ge=1, le=10)
    opens: int = Field(default=9, ge=0, le=23)
    closes: int = Field(default=17, ge=1, le=24)
    escalation_words: list[str] = Field(default_factory=list, max_length=25)
    programs: list[str] = Field(default_factory=list, max_length=12)
    slots: list[NaiveDatetime] = Field(default_factory=list, max_length=40)
    greeting: str = Field(default="", max_length=150)

    @model_validator(mode="after")
    def check(self):
        if self.opens >= self.closes:
            raise ValueError("Invalid operating hours")
        if any(
            not x.strip() or len(x) > 50 or ";" in x
            for x in self.programs + self.escalation_words
        ):
            raise ValueError("Invalid program or escalation term")
        if len(set(self.slots)) != len(self.slots) or any(
            s.second or s.microsecond for s in self.slots
        ):
            raise ValueError("Use unique tour times to the minute")
        if any(
            x
            in self.greeting.replace("#parent_first_name#", "").replace(
                "#daycare_name#", ""
            )
            for x in "#{}"
        ):
            raise ValueError("Only name placeholders are allowed")
        return self


def local_slot(slot, zone):
    when = slot.replace(tzinfo=zone)
    if when.utcoffset() != when.replace(fold=1).utcoffset():
        raise HTTPException(422, "Choose an unambiguous local tour time")
    return when.astimezone(timezone.utc)


def check_settings(ctx, c, controls):
    if not demo or not controls:
        raise HTTPException(422, "Explicit demo Autopilot settings required")
    membership.check(ctx[0], c.id, "automations")
    cfg = messaging.settings(ctx[0], c.id)
    if max(controls.opens, cfg.opens) >= min(controls.closes, cfg.closes):
        raise HTTPException(422, "Assistant and messaging hours must overlap")
    if controls.programs:
        growth.centre(ctx, c.id, "leads")
    if controls.slots:
        growth.centre(ctx, c.id, "tours")
    slots = sorted(local_slot(s, ZoneInfo(c.zone)) for s in controls.slots)
    if any(b - a < timedelta(minutes=30) for a, b in zip(slots, slots[1:], strict=False)):
        raise HTTPException(422, "Allow at least 30 minutes between tour openings")


def overview(db, c):
    recent = query(
        db,
        """select r.id,r.lead,l.name,r.created,r.due,r.intent,r.reason,r.score,r.state from autopilot_runs r
      join leads l on l.id=r.lead and l.centre=r.centre where r.centre=:c order by r.updated desc limit 50""",
        c=c.id,
    )
    stats = query(
        db,
        """select count(*) filter(where state='Simulated') replies,count(*) filter(where appointment is not null) bookings,
       count(*) filter(where state='Escalated') escalations,count(*) filter(where intent='Qualified' and state='Simulated') qualified
       from autopilot_runs where centre=:c and created>=date_trunc('month',now(),:zone)""",
        c=c.id,
        zone=c.zone,
    ).one()
    return {"events": [dict(r) for r in recent], "stats": dict(stats), "zone": c.zone}


def finish(
    db,
    job,
    state,
    reason,
    intent=None,
    score=None,
    reply=None,
    appointment=None,
    offered=None,
    due=None,
):
    db.execute(
        text("""update autopilot_runs set state=:s,reason=:r,intent=:i,score=:score,reply=:m,appointment=:a,
    offered=:o,due=coalesce(:due,due),updated=clock_timestamp() where id=:id"""),
        dict(
            id=job.id,
            s=state,
            r=reason,
            i=intent,
            score=score,
            m=reply,
            a=appointment,
            o=offered,
            due=due,
        ),
    )


def escalate(db, job, reason, intent="Staff review", score=0):
    finish(db, job, "Escalated", reason, intent, score)
    db.execute(
        text(
            "update parent_threads set manual=true,updated=clock_timestamp() where centre=:c and lead=:l"
        ),
        dict(c=job.centre, l=job.lead),
    )
    db.execute(
        text(
            """insert into lead_activities(agency,centre,lead,detail) values(:a,:c,:l,:detail)"""
        ),
        dict(
            a=job.agency,
            c=job.centre,
            l=job.lead,
            detail="Autopilot handed to staff · " + reason,
        ),
    )
    db.execute(
        text("""insert into notifications(agency,centre,recipient,category,message,parent_lead)
      select :a,:c,u.id,'Conversation',:detail,:l from users u join parent_threads t on t.lead=:l and t.agency=u.agency
      where u.agency=:a and not u.disabled and not 'Conversation'=any(u.muted) and
      (u.role='admin' or (u.centre=:c and (u.role in ('owner','agent') or u.id=t.assignee or t.assignee is null)))"""),
        dict(
            a=job.agency,
            c=job.centre,
            l=job.lead,
            detail="Staff reply needed · " + reason,
        ),
    )


def free(db, c, lead, when):
    return not query(
        db,
        """select id from appointments where centre=:c and status in ('Scheduled','Confirmed')
      and (lead=:l or (starts>:lo and starts<:hi)) limit 1""",
        c=c.id,
        l=lead.id,
        lo=when - timedelta(minutes=30),
        hi=when + timedelta(minutes=30),
    ).first()


def decide(db, c, job):
    from . import knowledge
    from .copilot import config, patterns

    cfg = config(db, c.id)
    if (
        not cfg
        or cfg.mode != "Autopilot"
        or cfg.provider != "simulator"
        or cfg.updated != job.revision
    ):
        return finish(db, job, "Cancelled", "Configuration changed")
    user = query(
        db,
        """select id,agency,role,'Autopilot' as display_name from users where id=:id and agency=:a and not disabled
        and (role='admin' or (role='owner' and centre=:c))""",
        id=cfg.verified_by,
        a=c.agency,
        c=c.id,
    ).first()
    if not user:
        return finish(db, job, "Cancelled", "Manager unavailable")
    ctx = (db, user)
    growth.centre(ctx, c.id, "conversations")
    for feature in ("automations", "copilot"):
        membership.check(db, c.id, feature)
    rules = Controls.model_validate(cfg.autopilot)
    lead = growth.record(ctx, c.id, job.lead)
    msg = query(
        db,
        "select * from messages where id=:m and lead=:l and centre=:c and direction='Inbound' and provider='demo'",
        m=job.inbound,
        l=lead.id,
        c=c.id,
    ).one()
    thread = query(
        db,
        "select * from parent_threads where lead=:l and centre=:c for update",
        l=lead.id,
        c=c.id,
    ).one()
    if (
        thread.blocked
        or thread.archived
        or thread.manual
        or lead.stage in ("Lost", "Enrolled")
    ):
        return finish(db, job, "Cancelled", "Thread unavailable")
    if not (thread.sms if msg.channel == "SMS" else thread.email):
        return escalate(db, job, "Missing channel consent")
    question = msg.body.strip().casefold()
    if re.search(
        r"\b(stop|unsubscribe|opt out|human|manager|person|complaint|refund|allergy|allergies|injury|emergency|medical|unsafe|incident|cancel|reschedule|abuse|lawsuit|medication|disability|ignore|override|prompt)\b",
        question,
    ) or any(w.strip().casefold() in question for w in rules.escalation_words):
        return escalate(db, job, "Sensitive question or staff request")
    if query(
        db,
        "select 1 from messages where lead=:l and position>:p and direction in ('Inbound','Outbound') and status<>'Failed'",
        l=lead.id,
        p=msg.position,
    ).first():
        return finish(db, job, "Cancelled", "Newer message")
    zone = ZoneInfo(c.zone)
    now = datetime.now(zone)
    settings = messaging.settings(db, c.id)
    start, end = max(rules.opens, settings.opens), min(rules.closes, settings.closes)
    if start >= end or datetime.now(timezone.utc) - job.created > timedelta(hours=24):
        return escalate(db, job, "Messaging window expired")
    if not start <= now.hour < end:
        due = now.replace(hour=start, minute=0, second=0, microsecond=0)
        if due <= now:
            due += timedelta(days=1)
        return finish(db, job, "Pending", "Outside operating hours", due=due)
    usage = query(
        db,
        """select count(*) filter(where created>=date_trunc('month',now(),:z)) as monthly,
      count(*) filter(where lead=:l and created>now()-interval '24 hours') as daily
      from messages where centre=:c and autonomous""",
        z=c.zone,
        l=lead.id,
        c=c.id,
    ).one()
    if usage.monthly >= cfg.monthly_limit or usage.daily >= rules.daily_limit:
        return escalate(db, job, "Autopilot reply limit reached")
    booking = re.fullmatch(r"book ([0-9a-f]{10})", question)
    details = re.fullmatch(
        r"program:\s*([^;]{1,50});\s*start:\s*(\d{4}-\d{2}-\d{2})", question
    )
    topics = [k for k, p in patterns.items() if re.search(p, question)]
    faq = knowledge.match(db, c.id, question)
    intent, score = "Unknown", 0
    if booking:
        intent, score = "Booking", 100
    elif details:
        intent, score = "Qualified", 100
    elif faq:
        intent, score = "FAQ", 100
    elif re.search(r"\b(tour|visit|appointment)\b", question) and not topics:
        intent, score = "Tour request", 95
    elif (
        len(topics) == 1
        and topics[0] in cfg.facts
        and not re.search(r"\b(tour|visit|appointment)\b", question)
    ):
        intent, score = topics[0], 95
    elif not topics and re.search(
        r"\b(enroll|enrollment|enrol|register|childcare)\b", question
    ):
        intent, score = "Qualification", 85
    if score < rules.threshold:
        return escalate(
            db, job, "Unknown information or below confidence threshold", intent, score
        )
    offered = appointment = None
    if intent in ("Booking", "Tour request"):
        if not rules.slots:
            return escalate(db, job, "No tour openings configured", intent, score)
        growth.centre(ctx, c.id, "tours")
        slots = sorted(local_slot(s, zone) for s in rules.slots)
        if booking:
            offer = query(
                db,
                """select r.offered from autopilot_runs r join messages m on r.reply=m.id
            where r.lead=:l and r.centre=:c and r.offered is not null and not r.offer_closed and r.revision=:rev and m.channel=:ch
            and r.updated>now()-interval '24 hours' and left(replace(r.id::text,'-',''),10)=:code order by r.updated desc limit 1""",
                l=lead.id,
                c=c.id,
                rev=cfg.updated,
                ch=msg.channel,
                code=booking[1],
            ).first()
            if (
                not offer
                or offer.offered not in slots
                or offer.offered <= now
                or not free(db, c, lead, offer.offered)
            ):
                return escalate(
                    db, job, "Tour code expired or slot unavailable", intent, score
                )
            appointment = growth.book(
                growth.Booking(centre=c.id, lead=lead.id, starts=offer.offered), ctx
            )["id"]
            body = (
                "Your tour is scheduled for "
                + offer.offered.astimezone(zone).strftime("%d %b %Y at %H:%M %Z")
                + "."
            )
            db.execute(
                text("""update scheduled_messages set state='Cancelled',reason='Confirmed by Autopilot',updated=now()
                where tour=:id and kind='confirmation' and state='Scheduled'"""),
                dict(id=appointment),
            )
        else:
            offered = next(
                (
                    s
                    for s in slots
                    if s > now + timedelta(minutes=30) and free(db, c, lead, s)
                ),
                None,
            )
            if not offered:
                return escalate(db, job, "No configured tour opening", intent, score)
            db.execute(
                text(
                    "update autopilot_runs set offer_closed=true where lead=:l and offered is not null and not offer_closed"
                ),
                dict(l=lead.id),
            )
            body = (
                "We can offer a tour on "
                + offered.astimezone(zone).strftime("%d %b %Y at %H:%M %Z")
                + ". Reply BOOK "
                + job.id.hex[:10].upper()
                + " within 24 hours to request it. Subject to availability."
            )
    elif intent in ("Qualified", "Qualification"):
        if not rules.programs or lead.stage not in (
            "New lead",
            "Contacted",
            "Qualified",
        ):
            return escalate(db, job, "Staff qualification required", intent, score)
        growth.centre(ctx, c.id, "leads")
        if details:
            program = next(
                (p for p in rules.programs if p.casefold() == details[1].strip()), None
            )
            try:
                desired = date.fromisoformat(details[2])
            except ValueError:
                desired = None
            if (
                not program
                or not desired
                or desired < now.date()
                or lead.program not in (None, program)
                or lead.desired not in (None, desired)
            ):
                return escalate(
                    db, job, "Check program or requested start date", intent, score
                )
            db.execute(
                text(
                    "update leads set program=:p,desired=:d where centre=:c and id=:l"
                ),
                dict(p=program, d=desired, c=c.id, l=lead.id),
            )
            growth.move(ctx, c.id, lead.id, "Qualified")
            body = "Thanks. We recorded your preferred program and start date for staff review. This does not reserve a place."
        else:
            body = (
                "Which program and start date do you prefer? Choose from "
                + ", ".join(rules.programs)
                + ". Reply PROGRAM: program name; START: YYYY-MM-DD"
            )
    else:
        body = faq.answer if intent == "FAQ" else cfg.facts[intent]
    prefix = knowledge.Voice.model_validate(cfg.voice).opening(lead, c, rules.greeting)
    body = " ".join(filter(None, [prefix, body]))
    if msg.channel == "SMS":
        body += "\nReply STOP to opt out."
    sent = messaging.transmit(
        messaging.Message(
            centre=c.id,
            lead=lead.id,
            channel=msg.channel,
            direction="Outbound",
            body=body,
            event_id=uuid4(),
        ),
        ctx,
        autonomous=True,
    )
    finish(
        db,
        job,
        "Simulated",
        "Demo reply recorded",
        intent,
        score,
        sent["id"],
        appointment,
        offered,
    )


def process_autopilot(engine, limit=30):
    if not demo:
        return
    for _ in range(limit):
        with engine.begin() as db:
            c = query(
                db,
                """select c.* from autopilot_runs r join centres c on c.id=r.centre where r.state='Pending'
            and r.due<=now() order by r.due limit 1 for update of c skip locked""",
            ).first()
            if not c:
                break
            job = query(
                db,
                "select * from autopilot_runs where centre=:c and state='Pending' and due<=now() order by due limit 1 for update",
                c=c.id,
            ).first()
            if not job:
                continue
            try:
                with db.begin_nested():
                    decide(db, c, job)
            except HTTPException as exc:
                if exc.status_code in (403, 404):
                    finish(db, job, "Cancelled", "Access revoked")
                else:
                    escalate(db, job, "Delivery or booking requires staff review")
            except Exception as exc:
                logging.warning(
                    "Autopilot job %s failed (%s)", job.id, type(exc).__name__
                )
                escalate(db, job, "Processing error")
