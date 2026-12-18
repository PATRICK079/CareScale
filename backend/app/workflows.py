"""Consent-gated, centre-specific communication workflows and templates."""

import re
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import text

from . import membership, messaging
from .growth import Note, Payload, centre, record
from .main import demo, query, require, session

router = APIRouter(prefix="/api/v1/workflows", tags=["Communication workflows"])
# Label, default minutes relative to trigger, reusable body. None means manual.
catalog = {
    "welcome": (
        "New parent welcome",
        0,
        "Hi #parent_first_name#, thank you for your interest in #daycare_name#! When are you looking to start childcare?",
    ),
    "initial": (
        "Initial inquiry response",
        None,
        "Hi #parent_first_name#, thanks for reaching out to #daycare_name#. How can we help?",
    ),
    "qualification": (
        "Parent qualification",
        60,
        "What age group, start date and weekly schedule are you looking for?",
    ),
    "followup": (
        "Unresponsive parent follow-up",
        1440,
        "Hi #parent_first_name#, are you still looking for childcare? We'd be happy to help.",
    ),
    "invite": (
        "Facility tour invitation",
        2880,
        "Would you like to visit #daycare_name#? Book a tour at #booking_url#",
    ),
    "confirmation": (
        "Tour confirmation",
        0,
        "Your tour of #daycare_name# is booked for #appointment_date# at #appointment_time#.",
    ),
    "reminder": (
        "Tour reminder",
        1440,
        "A reminder about your tour on #appointment_date# at #appointment_time#. See you soon!",
    ),
    "missed": (
        "Missed tour recovery",
        60,
        "Sorry we missed you, #parent_first_name#. Would you like to arrange another tour?",
    ),
    "posttour": (
        "Post-tour follow-up",
        120,
        "Thanks for visiting #daycare_name#. What questions can we answer about enrollment?",
    ),
    "pending": (
        "Pending enrollment reminder",
        1440,
        "Hi #parent_first_name#, do you need help finishing enrollment at #daycare_name#?",
    ),
    "enrolled": (
        "Enrollment welcome",
        0,
        "Welcome to #daycare_name#, #parent_first_name#! We're glad to have your family with us.",
    ),
    "waitlist": (
        "Waitlist notification",
        0,
        "Hi #parent_first_name#, your family is on the waitlist at #daycare_name#. We'll contact you when we have an update.",
    ),
    "space": (
        "Available childcare space",
        None,
        "We currently have #available_spaces# available spaces at #daycare_name#. Would you like to discuss your needs?",
    ),
    "review": (
        "Review request",
        None,
        "Thank you for choosing #daycare_name#! Would you like to share feedback about your experience?",
    ),
    "reactivation": (
        "Old lead reactivation",
        43200,
        "Hi #parent_first_name#, are you still interested in childcare at #daycare_name#?",
    ),
}
variables = {
    "parent_first_name",
    "daycare_name",
    "appointment_date",
    "appointment_time",
    "booking_url",
    "daycare_phone",
    "daycare_address",
    "available_spaces",
}
pattern = re.compile(r"#([a-z_]+)#")
tours = {"confirmation", "reminder", "missed", "posttour"}


def validate(body):
    remainder = pattern.sub("", body)
    if (
        any(char in remainder for char in "#{}")
        or set(pattern.findall(body)) - variables
    ):
        raise HTTPException(
            422,
            "Unknown or malformed variable. Use #parent_first_name# or another listed placeholder.",
        )


def render(body, c, parent, cfg, tour):
    validate(body)
    local = tour.starts.astimezone(ZoneInfo(c.zone)) if tour else None
    values = dict(
        parent_first_name=parent.name.split()[0],
        daycare_name=c.name,
        booking_url=cfg.booking_url,
        daycare_phone=cfg.phone,
        daycare_address=cfg.address,
        available_spaces=max(0, c.capacity - c.enrolled),
        appointment_date=local.strftime("%d %b %Y") if local else None,
        appointment_time=local.strftime("%H:%M %Z") if local else None,
    )

    def replace(match):
        value = values[match[1]]
        if value is None:
            raise HTTPException(422, "Missing value for " + match[1])
        return str(value)

    result = pattern.sub(replace, body)
    if len(result) > 2000:
        raise HTTPException(422, "Rendered message exceeds 2,000 characters")
    return result


def authorize(ctx, cid):
    require(ctx[1], "owner", "admin")
    c = centre(ctx, cid, "conversations")
    membership.check(ctx[0], cid, "automations")
    return c


class Rule(Payload):
    body: Note
    enabled: bool
    channel: Literal["SMS", "Email"]
    delay_minutes: int = Field(ge=0, le=525600)
    exit_stage: (
        Literal[
            "Contacted",
            "Qualified",
            "Tour scheduled",
            "Tour completed",
            "Enrollment pending",
            "Waitlisted",
        ]
        | None
    ) = None
    destinations: list[UUID] = Field(default_factory=list, max_length=100)


@router.get("/{cid}")
def get(cid: UUID, ctx=Depends(session)):
    db, u = ctx
    c = authorize(ctx, cid)
    saved = {
        r.kind: dict(r)
        for r in query(db, "select * from message_rules where centre=:c", c=cid)
    }
    rules = [
        dict(
            {
                "kind": k,
                "title": title,
                "automatic": delay is not None,
                "enabled": False,
                "channel": "SMS",
                "delay_minutes": delay or 0,
                "body": body,
                "exit_stage": None,
                "manager": "Default",
            },
            **saved.get(k, {}),
        )
        for k, (title, delay, body) in catalog.items()
    ]
    jobs = query(
        db,
        """select j.id,j.kind,j.channel,j.due,j.state,j.reason,j.attempts,parent.name from scheduled_messages j join leads parent on parent.id=j.lead where j.centre=:c order by (j.state='Scheduled') desc,j.updated desc limit 200""",
        c=cid,
    )
    return dict(
        rules=rules,
        jobs=[dict(row) for row in jobs],
        zone=c.zone,
        config=messaging.settings(db, cid),
        variables=sorted(variables),
        demo=demo,
    )


@router.post("/{cid}/cancel/{jid}")
def cancel(cid: UUID, jid: UUID, ctx=Depends(session)):
    authorize(ctx, cid)
    if not query(
        ctx[0],
        "update scheduled_messages set state='Cancelled',reason='Cancelled by user',updated=now() where centre=:c and id=:j and state='Scheduled' returning id",
        c=cid,
        j=jid,
    ).first():
        raise HTTPException(409, "Scheduled message unavailable")
    return {"cancelled": True}


@router.post("/{cid}/{kind}")
def save(cid: UUID, kind: str, data: Rule, ctx=Depends(session)):
    db, u = ctx
    if kind not in catalog:
        raise HTTPException(404)
    if data.destinations:
        require(u, "admin")
    validate(data.body)
    if data.enabled:
        if not demo or catalog[kind][1] is None:
            raise HTTPException(403, "Automatic delivery unavailable")
        if kind not in tours and any(
            x.startswith("appointment_") for x in pattern.findall(data.body)
        ):
            raise HTTPException(422, "Appointment fields require a tour workflow")
    for target in sorted(set([cid, *data.destinations])):
        authorize(ctx, target)
        if data.enabled and kind in tours:
            membership.check(db, target, "tours")
        if data.enabled:
            cfg = messaging.settings(db, target)
            for var, value in [
                ("daycare_phone", cfg.phone),
                ("daycare_address", cfg.address),
                ("booking_url", cfg.booking_url),
            ]:
                if var in pattern.findall(data.body) and not value:
                    raise HTTPException(
                        422, "Configure " + var + " in messaging settings first"
                    )
        db.execute(
            text("""insert into message_rules(agency,centre,kind,body,channel,enabled,delay_minutes,exit_stage,editor,manager)
        values(:a,:c,:k,:body,:channel,:enabled,:delay_minutes,:exit_stage,:u,:manager)
        on conflict(centre,kind) do update set body=excluded.body,channel=excluded.channel,enabled=excluded.enabled,
        delay_minutes=excluded.delay_minutes,exit_stage=excluded.exit_stage,editor=excluded.editor,manager=excluded.manager,updated=now()"""),
            dict(
                a=u.agency,
                c=target,
                k=kind,
                u=u.id,
                manager=u.role,
                **data.model_dump(exclude={"destinations"}),
            ),
        )
        db.execute(
            text("""update scheduled_messages set state='Cancelled',reason='Workflow replaced or paused',updated=now()
         where centre=:c and kind=:k and state='Scheduled'"""),
            dict(c=target, k=kind),
        )
    return {"saved": True}


@router.get("/{cid}/templates/{lid}")
def templates(cid: UUID, lid: UUID, ctx=Depends(session)):
    db, u = ctx
    c = centre(ctx, cid, "conversations")
    parent = record(ctx, cid, lid)
    cfg = messaging.settings(db, cid)
    tour = None
    if "tours" in membership.access(db, cid)["enabled"]:
        tour = query(
            db,
            "select * from appointments where centre=:c and lead=:parent and status in ('Scheduled','Confirmed') and starts>now() order by starts limit 1",
            c=cid,
            parent=lid,
        ).first()
    saved = {
        r.kind: r.body
        for r in query(db, "select kind,body from message_rules where centre=:c", c=cid)
    }
    items = []
    for k, (label, _, body) in catalog.items():
        try:
            items.append(
                dict(title=label, body=render(saved.get(k, body), c, parent, cfg, tour))
            )
        except HTTPException as exc:
            items.append(dict(title=label, error=exc.detail))
    return items


def execute(db, j, c):
    rule = query(
        db,
        """select r.enabled,u.id,u.agency,u.role,'Automation' as display_name from message_rules r join users u on u.id=r.editor and u.agency=r.agency
     where r.centre=:c and r.kind=:k and not u.disabled and u.role=r.manager and (u.role='admin' or u.centre=r.centre)""",
        c=j.centre,
        k=j.kind,
    ).first()
    if not rule or not rule.enabled or not demo:
        raise HTTPException(403, "Workflow or manager unavailable")
    ctx = (db, rule)
    authorize(ctx, c.id)
    parent = record(ctx, c.id, j.lead)
    thread = query(
        db, "select * from parent_threads where lead=:parent", parent=parent.id
    ).one()
    if (
        thread.manual
        or thread.archived
        or thread.blocked
        or parent.stage in ("Lost", j.exit_stage)
        or ((parent.stage == "Enrolled") != (j.kind == "enrolled"))
    ):
        raise HTTPException(403, "Exit condition reached")
    tour = None
    if j.tour:
        membership.check(db, c.id, "tours")
        tour = query(
            db,
            "select * from appointments where id=:id and centre=:c and lead=:parent",
            id=j.tour,
            c=c.id,
            parent=parent.id,
        ).one()
        if j.kind in ("confirmation", "reminder") and (
            tour.starts <= datetime.now(timezone.utc)
            or tour.status not in ("Scheduled", "Confirmed")
        ):
            raise HTTPException(403, "Appointment ended")
    cfg = messaging.settings(db, c.id)
    body = render(j.body, c, parent, cfg, tour)
    if j.channel == "SMS" and "STOP" not in body.upper():
        body += "\nReply STOP to opt out."
    if len(body) > 2000:
        raise HTTPException(422, "Message too long")
    msg = messaging.Message(
        centre=c.id,
        lead=parent.id,
        event_id=j.id,
        channel=j.channel,
        body=body,
        direction="Outbound",
    )
    return messaging.transmit(msg, ctx)["id"]


def process_messages(engine, limit=50):
    for _ in range(limit):
        with engine.begin() as db:
            c = query(
                db,
                """select c.* from scheduled_messages j join centres c on c.id=j.centre where j.state='Scheduled' and j.due<=now() order by j.due,j.created limit 1 for update of c skip locked""",
            ).first()
            if not c:
                break
            j = query(
                db,
                "select * from scheduled_messages where centre=:c and state='Scheduled' and due<=now() order by due,created limit 1 for update",
                c=c.id,
            ).first()
            if not j:
                continue
            state, reason, mid, due = "Simulated", None, None, j.due
            try:
                with db.begin_nested():
                    mid = execute(db, j, c)
            except HTTPException as e:
                reason = str(e.detail)
                state = "Cancelled" if e.status_code in (403, 404) else "Failed"
                if e.status_code == 409 and reason == "Outside messaging hours":
                    state = "Scheduled"
                    local = datetime.now(ZoneInfo(c.zone))
                    opening = local.replace(
                        hour=messaging.settings(db, c.id).opens,
                        minute=0,
                        second=0,
                        microsecond=0,
                    )
                    due = opening if opening > local else opening + timedelta(days=1)
                if e.status_code == 429 and j.attempts < 4:
                    state, due = (
                        "Scheduled",
                        datetime.now(timezone.utc) + timedelta(minutes=15),
                    )
            except Exception as exc:
                state = "Scheduled" if j.attempts < 4 else "Failed"
                reason = type(exc).__name__
                due = datetime.now(timezone.utc) + timedelta(
                    seconds=30 * 2 ** min(4, j.attempts)
                )
            db.execute(
                text(
                    """update scheduled_messages set state=:s,reason=:r,attempts=attempts+1,message=:m,due=:due,updated=clock_timestamp() where id=:id"""
                ),
                dict(s=state, r=reason, m=mid, due=due, id=j.id),
            )
