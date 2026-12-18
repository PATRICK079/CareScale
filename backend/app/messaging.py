"""Demo-only parent messaging. No network transports are registered."""

import hmac
import os
import time
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from typing import Literal, Protocol
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import EmailStr, Field, HttpUrl, ValidationError
from sqlalchemy import text

from . import membership
from .growth import Note, Payload, centre, history, insert, record
from .main import Name, account, demo, query, require, session

router = APIRouter(prefix="/api/v1/inbox", tags=["Parent messaging"])


class Settings(Payload):
    address: Name | None = None
    phone: str | None = Field(default=None, pattern=r"^\+[1-9]\d{7,14}$")
    sender: Name | None = None
    email: EmailStr | None = None
    signature: Name | None = None
    booking_url: HttpUrl | None = None
    opens: int = Field(default=0, ge=0, le=23)
    closes: int = Field(default=24, ge=1, le=24)
    daily_limit: int = Field(default=12, ge=1, le=100)
    monthly_limit: int = Field(default=5000, ge=1, le=1000000)
    funding: Literal["Centre", "Agency"] = "Centre"
    sms_cost: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=6
    )
    email_cost: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=6
    )


def settings(db, cid):
    row = query(
        db, "select * from communication_settings where centre=:c", c=cid
    ).first()
    return (
        Settings.model_validate({k: row[k] for k in Settings.model_fields})
        if row
        else Settings()
    )


@router.post("/settings/{cid}")
def configure(cid: UUID, data: Settings, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    centre(ctx, cid, "conversations")
    if data.opens >= data.closes:
        raise HTTPException(422, "Closing hour must follow opening hour")
    fields = data.model_dump()
    if data.booking_url:
        fields["booking_url"] = str(data.booking_url)
    updates = ",".join(f"{k}=excluded.{k}" for k in fields)
    db.execute(
        text(f"""insert into communication_settings(agency,centre,{",".join(fields)})
    values(:a,:c,{",".join(":" + k for k in fields)}) on conflict(centre) do update set updated=clock_timestamp(),{updates}"""),
        dict(a=u.agency, c=cid, **fields),
    )
    return {"saved": True}


class Ref(Payload):
    centre: UUID
    lead: UUID


class Action(Ref):
    action: Literal[
        "archive",
        "restore",
        "takeover",
        "resume",
        "assign",
        "consent",
        "note",
        "task",
        "read",
    ]
    assignee: UUID | None = None
    sms: bool = False
    email: bool = False
    body: Note | None = None
    position: int = Field(default=0, ge=0)


def writable(ctx, data):
    c = centre(ctx, data.centre, "conversations")
    lead = record(ctx, c.id, data.lead)
    t = query(
        ctx[0],
        "select * from parent_threads where centre=:c and lead=:l for update",
        c=c.id,
        l=lead.id,
    ).one()
    return c, lead, t


@router.post("/thread")
def change(data: Action, ctx=Depends(session)):
    db, u = ctx
    cid, lid = data.centre, data.lead
    args = dict(c=cid, l=lid, a=u.agency, uid=u.id)
    if data.action == "read":
        centre(ctx, cid)
        membership.check(db, cid, "conversations")
        if not query(
            db,
            "select id from messages where lead=:l and centre=:c and position=:pos and direction='Inbound'",
            **args,
            pos=data.position,
        ).first():
            raise HTTPException(404)
        db.execute(
            text("""insert into thread_reads(agency,centre,lead,reader,position) values(:a,:c,:l,:uid,:pos)
        on conflict(reader,lead) do update set position=greatest(thread_reads.position,excluded.position),updated=clock_timestamp()"""),
            dict(**args, pos=data.position),
        )
        return {"read": True}
    c, lead, t = writable(ctx, data)
    action = data.action
    detail = "Conversation " + action
    if action == "task":
        if not data.body or len(data.body) > 150:
            raise HTTPException(422, "Enter a task title up to 150 characters")
        tid = insert(
            ctx,
            "tasks",
            centre=cid,
            title=data.body,
            priority="High",
            category="Lead management",
            parent_lead=lid,
            due=datetime.now(ZoneInfo(c.zone)).date(),
        )
        history(ctx, cid, lid, "Follow-up task created")
        return {"id": tid}
    if action == "note":
        if not data.body:
            raise HTTPException(422, "Enter note")
        mid = insert(
            ctx,
            "messages",
            centre=cid,
            lead=lid,
            actor=u.id,
            staff_name=u.display_name or u.role,
            direction="Internal",
            body=data.body,
            channel="Note",
            status="Internal",
        )
        history(ctx, cid, lid, "Internal note added")
        return {"id": mid}
    if action == "assign":
        if (
            data.assignee
            and not query(
                db,
                "select id from roster() where id=:id and centre=:c and not disabled and role in ('owner','staff','agent')",
                id=data.assignee,
                c=cid,
            ).first()
        ):
            raise HTTPException(422, "Select an active team member at this centre")
        patch = "assignee=:person"
        detail = "Assigned to " + str(data.assignee) if data.assignee else "Unassigned"
    elif action == "consent":
        if t.blocked and (data.sms or data.email):
            raise HTTPException(409, "Parent opted out")
        if not data.body:
            raise HTTPException(422, "Record where consent was obtained or withdrawn")
        patch = "sms=:sms,email=:email"
        detail = f"Consent SMS={data.sms}, email={data.email} · {data.body}"
    elif action == "resume":
        if t.blocked or t.archived:
            raise HTTPException(409, "Thread is blocked or archived")
        patch = "manual=false"
        detail = "Manual takeover released for future messages"
    elif action == "takeover":
        patch = "manual=true"
    else:
        patch = "archived=:archived"
    db.execute(
        text(
            f"update parent_threads set {patch},updated=clock_timestamp() where centre=:c and lead=:l"
        ),
        dict(
            **args,
            person=data.assignee,
            sms=data.sms,
            email=data.email,
            archived=action == "archive",
        ),
    )
    history(ctx, cid, lid, detail)
    return {"saved": True}


class Message(Ref):
    event_id: UUID
    channel: Literal["SMS", "Email"]
    body: Note
    direction: Literal["Inbound", "Outbound"]
    fail: bool = False


class Provider(Protocol):
    def send(
        self,
        source: str,
        destination: str,
        channel: str,
        body: str,
        request_id: UUID,
        fail: bool,
    ) -> str: ...


class Simulator:
    def send(self, source, destination, channel, body, request_id, fail):
        if not demo:
            raise HTTPException(403, "Live messaging is disabled")
        return "Failed" if fail else "Simulated"


def deliver(provider: Provider, data, lead, config, body):
    sms = data.channel == "SMS"
    sender = (config.phone if sms else config.email) or "Demo · " + str(lead.centre)
    return provider.send(
        sender,
        lead.phone if sms else lead.email,
        data.channel,
        body,
        data.event_id,
        data.fail,
    )


@router.post("/messages")
def send(data: Message, ctx=Depends(session)):
    if not demo:
        raise HTTPException(403, "Live messaging is disabled")
    return transmit(data, ctx)


def transmit(data, ctx, *, autonomous=False):
    if not demo:
        raise HTTPException(403, "Live messaging is disabled")
    db, u = ctx
    c, lead, t = writable(ctx, data)
    cfg = settings(db, c.id)
    args = dict(c=c.id, l=lead.id)
    prior = query(
        db,
        "select * from messages where centre=:c and event_id=:e",
        c=c.id,
        e=data.event_id,
    ).first()
    if prior:
        if (prior.lead, prior.actor, prior.direction, prior.channel) != (
            lead.id,
            u.id,
            data.direction,
            data.channel,
        ):
            raise HTTPException(409, "Event already used")
        return {"id": prior.id, "duplicate": True}
    if data.channel == "SMS" and not lead.phone:
        raise HTTPException(422, "A mobile phone number is required")
    inbound = data.direction == "Inbound"
    if not inbound:
        if (
            data.channel == "SMS"
            and db.scalar(
                text(
                    "select count(*) from leads where centre=:c and regexp_replace(phone,'[^0-9]','','g')=regexp_replace(:phone,'[^0-9]','','g')"
                ),
                dict(c=c.id, phone=lead.phone),
            )
            != 1
        ):
            raise HTTPException(409, "Resolve duplicate phone numbers before sending")
        if t.blocked or not (t.sms if data.channel == "SMS" else t.email):
            raise HTTPException(403, "Record channel consent before sending")
        if not cfg.opens <= datetime.now(ZoneInfo(c.zone)).hour < cfg.closes:
            raise HTTPException(409, "Outside messaging hours")
        used = query(
            db,
            """select count(*) filter(where lead=:l and created>now()-interval '24 hours') as daily,count(*) filter(where created>=date_trunc('month',now(),:zone)) as monthly
        from messages where centre=:c and direction='Outbound' and provider='demo'""",
            **args,
            zone=c.zone,
        ).one()
        if used.daily >= cfg.daily_limit or used.monthly >= cfg.monthly_limit:
            raise HTTPException(429, "Message limit reached")
    elif data.fail:
        raise HTTPException(422, "Only outgoing messages can fail")
    if (
        db.scalar(
            text(
                "select count(*) from messages where centre=:c and provider='demo' and created>now()-interval '1 minute'"
            ),
            args,
        )
        >= 60
    ):
        raise HTTPException(429, "Too many demo messages")
    body = data.body
    if not inbound and cfg.signature:
        body += "\n" + cfg.signature
    status = "Received" if inbound else deliver(Simulator(), data, lead, cfg, body)
    mid = insert(
        ctx,
        "messages",
        **data.model_dump(exclude={"fail", "body"}),
        body=body,
        status=status,
        autonomous=autonomous,
        provider="demo",
        actor=u.id,
        staff_name=None if inbound else u.display_name or u.role,
    )
    cost = cfg.sms_cost if data.channel == "SMS" else cfg.email_cost
    billable = not inbound and not data.fail
    insert(
        ctx,
        "delivery_events",
        centre=c.id,
        lead=lead.id,
        message=mid,
        status=status,
        units=int(not data.fail),
        cost=cost if billable else None,
    )
    if inbound and body.strip().upper() in {
        "STOP",
        "UNSUBSCRIBE",
        "CANCEL",
        "END",
        "QUIT",
        "STOPALL",
        "REVOKE",
        "OPT OUT",
    }:
        db.execute(
            text(
                "update parent_threads set blocked=true,sms=false,email=false,updated=clock_timestamp() where centre=:c and lead=:l"
            ),
            args,
        )
        history(ctx, c.id, lead.id, "Parent opted out of messaging")
    history(ctx, c.id, lead.id, f"Demo {data.channel} · {data.direction} · {status}")
    return {"id": mid, "status": status}


@router.get("")
def inbox(centre_id: UUID | None = None, ctx=Depends(session)):
    db, u = ctx
    if centre_id:
        centre(ctx, centre_id)
    ids = [
        m["centre"]
        for m in membership.rows(db, centre_id)
        if m["active"] and "conversations" in m["enabled"]
    ]
    permitted = [
        m["centre"]
        for m in membership.rows(db, centre_id)
        if demo
        and m["centre"] in ids
        and {"automations", "copilot"}.issubset(m["enabled"])
    ]
    args = dict(ids=ids, uid=u.id, permitted=permitted)
    threads = query(
        db,
        """select t.*, (t.centre=any(cast(:permitted as uuid[])) and not (t.archived or t.manual or t.blocked)
        and exists(select 1 from copilot_settings s where s.centre=t.centre and s.mode='Autopilot' and s.provider='simulator' and s.verified_by is not null)
        and exists(select 1 from leads l where l.id=t.lead and l.stage not in ('Enrolled','Lost'))) as managed,
        (select count(*) from messages m where m.lead=t.lead and m.direction='Inbound' and m.position>coalesce(r.position,0)) as unread
    from parent_threads t left join thread_reads r on r.lead=t.lead and r.reader=:uid where t.centre=any(cast(:ids as uuid[])) order by t.updated desc""",
        **args,
    )
    usage = query(
        db,
        """select m.centre,count(*) filter(where direction='Outbound' and m.status='Simulated' and channel='SMS') sms,
    count(*) filter(where direction='Inbound' and channel='SMS') received,count(*) filter(where direction='Outbound' and m.status='Simulated' and channel='Email') email,
    count(*) filter(where m.status='Failed') failed,sum(e.cost) estimate from messages m join delivery_events e on m.id=e.message join centres c on c.id=m.centre
    where m.centre=any(cast(:ids as uuid[])) and m.created>=date_trunc('month',now(),c.zone) group by m.centre""",
        **args,
    )
    return dict(
        threads=[dict(r) for r in threads],
        usage=[dict(r) for r in usage],
        demo=demo,
        settings={str(cid): settings(db, cid) for cid in ids},
        tasks=[
            dict(r)
            for r in query(
                db,
                "select id,centre,title,due,status,parent_lead as lead from tasks where parent_lead is not null and centre=any(cast(:ids as uuid[]))",
                **args,
            )
        ],
    )


class Incoming(Payload):
    event_id: UUID
    channel: Literal["SMS", "Email"]
    contact: Name
    body: Note


def receive(cid: UUID, event: Incoming):
    with contextmanager(account)(("owner-" + str(cid), None)) as ctx:
        db, u = ctx
        require(u, "owner")
        centre(ctx, cid, "conversations")
        field = "phone" if event.channel == "SMS" else "email"
        matches = query(
            db,
            f"select id from leads where centre=:c and lower({field})=lower(:value) limit 2",
            c=cid,
            value=event.contact,
        ).all()
        if len(matches) != 1:
            raise HTTPException(409, "Expected exactly one matching parent")
        return send(
            Message(
                centre=cid,
                lead=matches[0].id,
                direction="Inbound",
                **event.model_dump(exclude={"contact"}),
            ),
            ctx,
        )


@router.post("/demo-webhook/{cid}")
async def webhook(cid: UUID, request: Request):
    secret = os.getenv("DEMO_MESSAGE_KEY_" + cid.hex, "")
    if not demo or len(secret) < 32:
        raise HTTPException(404)
    stamp = request.headers.get("x-carescale-timestamp") or request.headers.get(
        "x-levels-timestamp", ""
    )
    signature = request.headers.get("x-carescale-signature") or request.headers.get(
        "x-levels-signature", ""
    )
    if not (
        stamp.isascii()
        and stamp.isdigit()
        and len(stamp) <= 11
        and abs(time.time() - int(stamp)) < 300
    ):
        raise HTTPException(401, "Timestamp rejected")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 16384:
            raise HTTPException(413)
        raw.extend(chunk)
    signed = (stamp + "." + str(cid) + ".").encode() + raw
    if not hmac.compare_digest(
        hmac.digest(secret.encode(), signed, "sha256").hex().encode(),
        signature.encode(),
    ):
        raise HTTPException(401, "Invalid signature")
    try:
        event = Incoming.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(422, "Invalid demo reply") from None
    return await run_in_threadpool(receive, cid, event)
