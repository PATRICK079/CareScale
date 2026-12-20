import csv
import io
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    ValidationError,
)
from sqlalchemy import text

from . import membership
from .advertising import AdReport, apply_report
from .main import Name, query, require, session

router = APIRouter(prefix="/api/v1", tags=["Growth"])
Service = Literal["leads", "campaigns", "conversations", "tours", "enrollments"]
Money = Annotated[Decimal, Field(ge=0, max_digits=13, decimal_places=2)]
Stage = Literal[
    "New lead",
    "Contacted",
    "Qualified",
    "Tour scheduled",
    "Tour completed",
    "Enrollment pending",
    "Waitlisted",
    "Enrolled",
    "Lost",
]
Note = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


AGE_BANDS = ("0–5 years", "6–10 years", "11–12 years", "13+ years")
LEGACY_AGES = ("Infant", "Toddler", "Preschool", "School age")


def canonical_ages(value: str | None) -> str | None:
    """Accept stored application labels or the shared non-overlapping age bands."""
    if value is None:
        return None
    if value in LEGACY_AGES or value == "Not sure":
        return value
    parts = [part.strip() for part in value.split("|")]
    if (
        not parts
        or any(part not in AGE_BANDS for part in parts)
        or len(set(parts)) != len(parts)
    ):
        raise ValueError("Choose a listed age group")
    return " | ".join(part for part in AGE_BANDS if part in parts)


class Access(Payload):
    services: list[Service]
    zone: Name


def centre(ctx, cid, service=None):
    db, u = ctx
    c = query(
        db,
        "select * from centres where id=:id and agency=:a"
        + (" for update" if service else ""),
        id=cid,
        a=u.agency,
    ).first()
    if not c:
        raise HTTPException(404, "Centre unavailable")
    if service:
        membership.check(
            db,
            cid,
            service if service in ("campaigns", "tours", "conversations") else None,
            service if u.role in ("admin", "agent") else None,
        )
        if u.role in ("admin", "agent") and service not in c.services:
            raise HTTPException(403, "The owner has not delegated this service")
        if u.role == "staff" and service in ("campaigns", "enrollments"):
            raise HTTPException(403, "Owner access required")
    return c


@router.post("/centres/{cid}/services")
def services(cid: UUID, data: Access, ctx=Depends(session)):
    db, u = ctx
    require(u, "owner")
    if not centre(ctx, cid).partner:
        raise HTTPException(403, "No agency relationship")
    try:
        ZoneInfo(data.zone)
    except (ValueError, ZoneInfoNotFoundError):
        raise HTTPException(422, "Enter a valid IANA time zone") from None
    db.execute(
        text("update centres set services=:services,zone=:zone where id=:id"),
        dict(id=cid, **data.model_dump()),
    )
    return {"saved": True}


@router.get("/growth")
def growth(centre_id: UUID | None = None, ctx=Depends(session)):
    db, u = ctx
    if centre_id:
        centre(ctx, centre_id)
    enabled = membership.available(ctx)
    result: dict[str, list[dict]] = {}
    for table in [
        "campaigns",
        "leads",
        "messages",
        "appointments",
        "enrollments",
        "lead_activities",
    ]:
        feature = {
            "messages": "conversations",
            "campaigns": "campaigns",
            "appointments": "tours",
        }.get(table)
        if feature and feature not in enabled:
            result[table] = []
            continue
        sql = (
            f"select * from {table} where agency=:agency"
            + (" and centre=:cid" if centre_id else "")
            + " order by created desc,id"
        )
        result[table] = [
            dict(row) for row in query(db, sql, agency=u.agency, cid=centre_id)
        ]
    plans = list(membership.rows(db, centre_id))
    campaign_centres = {
        m["centre"] for m in plans if m["active"] and "campaigns" in m["enabled"]
    }
    result["campaigns"] = [
        r for r in result["campaigns"] if r["centre"] in campaign_centres
    ]
    for item in result["campaigns"]:
        item.pop("brief", None)
        item.pop("landing", None)
        item.pop("page_key", None)
        item.pop("approved_budget", None)
    visible = {
        m["centre"] for m in plans if m["active"] and "conversations" in m["enabled"]
    }
    result["messages"] = [m for m in result["messages"] if m["centre"] in visible]
    for item in result["leads"]:
        if item["centre"] not in campaign_centres:
            item["campaign"] = None
    leads = result["leads"]
    enrolled = result["enrollments"]
    spend = sum(r["spend"] for r in result["campaigns"])
    tours = {t["lead"] for t in result["appointments"] if t["status"] == "Completed"}

    targets = (
        query(
            db,
            """select coalesce(sum(target),0) as goal from centres where agency=:a and (cast(:cid as uuid) is null or id=:cid)""",
            a=u.agency,
            cid=centre_id,
        )
        .one()
        .goal
    )
    starts = (
        query(
            db,
            """select count(*) as total from enrollments e join centres c on c.id=e.centre
    where (cast(:cid as uuid) is null or e.centre=:cid) and date_trunc('month',e.start_date::timestamp)=date_trunc('month',timezone(c.zone,now()))""",
            cid=centre_id,
        )
        .one()
        .total
    )

    def ratio(n, d):
        return round(n / d, 2) if d else None

    return {
        **result,
        "metrics": dict(
            month_starts=starts,
            monthly_target=targets,
            achievement=ratio(starts * 100, targets),
            leads=len(leads),
            enrollments=len(enrolled),
            conversion=ratio(100 * len(enrolled), len(leads)),
            tour_conversion=ratio(
                100 * sum(e["lead"] in tours for e in enrolled), len(tours)
            ),
            revenue=sum(e["revenue"] for e in enrolled),
            spend=spend if "campaigns" in enabled else None,
            cpl=ratio(spend, len(leads)) if "campaigns" in enabled else None,
            cpe=ratio(spend, len(enrolled)) if "campaigns" in enabled else None,
        ),
    }


def insert(ctx, table, **values):
    db, u = ctx
    cols = ",".join(values)
    params = ",".join(":" + k for k in values)
    return (
        query(
            db,
            f"insert into {table}(agency,{cols}) values(:agency,{params}) returning id",
            agency=u.agency,
            **values,
        )
        .one()
        .id
    )


def history(ctx, cid, lead, detail):
    insert(
        ctx, "lead_activities", centre=cid, lead=lead, actor=ctx[1].id, detail=detail
    )


def record(ctx, cid, lid):
    row = query(
        ctx[0],
        "select * from leads where id=:id and centre=:cid for update",
        id=lid,
        cid=cid,
    ).first()
    if not row:
        raise HTTPException(404, "Parent lead unavailable")
    return row


def campaign_check(db, cid, campaign):
    if (
        campaign
        and not query(
            db,
            "select id from campaigns where centre=:cid and id=:id",
            cid=cid,
            id=campaign,
        ).first()
    ):
        raise HTTPException(404, "Unknown campaign")


class Lead(Payload):
    sms_consent: bool = False
    email_consent: bool = False
    evidence: Name | None = None
    program: Name | None = None
    centre: UUID
    name: Name
    email: EmailStr
    phone: Name | None = None
    age_range: Name | None = None
    schedule: Name | None = None
    desired: date | None = None
    source: Name
    campaign: UUID | None = None
    follow_up: date | None = None


@router.post("/leads")
def create_lead(data: Lead, ctx=Depends(session)):
    centre(ctx, data.centre, "leads")
    if data.campaign:
        membership.check(ctx[0], data.centre, "campaigns")
    campaign_check(ctx[0], data.centre, data.campaign)
    lid = insert(
        ctx,
        "leads",
        stage="New lead",
        **data.model_dump(
            exclude={"email", "sms_consent", "email_consent", "evidence"}
        ),
        email=data.email.lower(),
    )
    history(ctx, data.centre, lid, "Inquiry received")
    if data.sms_consent or data.email_consent:
        from .messaging import Action
        from .messaging import change as update_thread

        update_thread(
            Action(
                centre=data.centre,
                lead=lid,
                action="consent",
                sms=data.sms_consent,
                email=data.email_consent,
                body=data.evidence,
            ),
            ctx,
        )
    return {"id": lid}


class Change(Payload):
    centre: UUID
    stage: Stage
    note: Note | None = None
    follow_up: date | None = None
    program: Name | None = None
    revenue: Money | None = None
    start_date: date | None = None


def move(ctx, cid, lid, stage):
    ctx[0].execute(
        text("update leads set stage=:s where id=:id and centre=:c"),
        dict(s=stage, id=lid, c=cid),
    )
    history(ctx, cid, lid, stage)


@router.post("/leads/{lid}")
def change(lid: UUID, data: Change, ctx=Depends(session)):
    db, u = ctx
    cid = data.centre
    enroll = data.stage == "Enrolled"
    c = centre(ctx, cid, "enrollments" if enroll else "leads")
    lead = record(ctx, cid, lid)
    if lead.stage == "Enrolled":
        raise HTTPException(409, "Already enrolled")
    if (
        data.stage in ("Enrolled", "Lost")
        and query(
            db,
            "select id from appointments where lead=:lid and status in ('Scheduled','Confirmed')",
            lid=lid,
        ).first()
    ):
        raise HTTPException(
            409, "Close this parent’s scheduled tour before closing the lead"
        )
    if enroll:
        if data.note or "follow_up" in data.model_fields_set:
            centre(ctx, cid, "leads")
        if not data.program or data.revenue is None or not data.start_date:
            raise HTTPException(422, "Enter program, monthly revenue and start date")
        application = query(
            db,
            "select state,answers from parent_applications where centre=:c and lead=:l and state<>'Closed' for update",
            c=cid,
            l=lid,
        ).first()
        if application and (
            application.state != "Approved"
            or application.answers.get("program") != data.program
            or application.answers.get("start") != str(data.start_date)
        ):
            raise HTTPException(
                409,
                "Review the parent application and enroll with its approved program and start date.",
            )
        if c.enrolled >= c.capacity:
            raise HTTPException(409, "No available spaces")
        insert(
            ctx,
            "enrollments",
            lead=lid,
            centre=cid,
            program=data.program,
            revenue=data.revenue,
            start_date=data.start_date,
        )
        db.execute(
            text("update centres set enrolled=enrolled+1 where id=:id"), dict(id=cid)
        )
    elif (
        data.stage in ("Tour scheduled", "Tour completed") and data.stage != lead.stage
    ):
        raise HTTPException(422, "Update the appointment to change tour status")
    if data.stage != lead.stage:
        move(ctx, cid, lid, data.stage)
    if data.note:
        history(ctx, cid, lid, data.note)
    if "follow_up" in data.model_fields_set:
        db.execute(
            text("update leads set follow_up=:d where id=:id"),
            dict(d=data.follow_up, id=lid),
        )
    return {"id": lid}


class Log(Payload):
    centre: UUID
    lead: UUID
    direction: Literal["Inbound", "Outbound"]
    body: Note


@router.post("/conversations")
def log(data: Log, ctx=Depends(session)):
    centre(ctx, data.centre, "conversations")
    record(ctx, data.centre, data.lead)
    history(ctx, data.centre, data.lead, data.direction + " conversation logged")
    return {"id": insert(ctx, "messages", actor=ctx[1].id, **data.model_dump())}


class Booking(Payload):
    centre: UUID
    lead: UUID
    starts: AwareDatetime
    status: Literal["Scheduled", "Confirmed", "Completed", "Cancelled", "No show"] = (
        "Scheduled"
    )
    outcome: Note | None = None
    id: UUID | None = None


@router.post("/appointments")
def book(data: Booking, ctx=Depends(session)):
    db, u = ctx
    cid = data.centre
    centre(ctx, cid, "tours")
    lead = record(ctx, cid, data.lead)
    if lead.stage in ("Enrolled", "Lost"):
        raise HTTPException(409, "Lead is closed")
    if data.id:
        old = query(
            db,
            "select * from appointments where id=:id and centre=:centre and lead=:lead",
            **data.model_dump(),
        ).first()
        if not old:
            raise HTTPException(404)
        if old.status in ("Cancelled", "Completed", "No show"):
            raise HTTPException(409, "Tour already closed")
    live = data.status in ("Scheduled", "Confirmed")
    if (
        live
        and query(
            db,
            """select id from appointments where centre=:c and status in ('Scheduled','Confirmed')
 and id is distinct from :id and (lead=:lead or (starts<:end and starts>:begin))""",
            c=cid,
            lead=data.lead,
            id=data.id,
            end=data.starts + timedelta(minutes=30),
            begin=data.starts - timedelta(minutes=30),
        ).first()
    ):
        raise HTTPException(409, "Overlapping tour or parent already booked")
    if data.id:
        db.execute(
            text(
                "update appointments set starts=:starts,status=:status,outcome=:outcome where id=:id"
            ),
            data.model_dump(),
        )
        aid = data.id
    else:
        aid = insert(ctx, "appointments", **data.model_dump(exclude={"id"}))
    move(
        ctx,
        cid,
        data.lead,
        "Tour scheduled"
        if live
        else "Tour completed"
        if data.status == "Completed"
        else "Contacted",
    )
    history(ctx, cid, data.lead, "Tour · " + data.status)
    return {"id": aid}


class Campaign(Payload):
    platform: Literal["Other", "Meta Ads", "Google Ads"] = "Other"
    account_id: str | None = Field(default=None, pattern=r"^[0-9]{1,32}$")
    external_id: str | None = Field(default=None, pattern=r"^[0-9]{1,32}$")
    starts_on: date | None = None
    ends_on: date | None = None
    impressions: int | None = Field(default=None, ge=0, le=9007199254740991)
    clicks: int | None = Field(default=None, ge=0, le=9007199254740991)

    def validate_campaign(self):
        if (
            bool(self.account_id) != bool(self.external_id)
            or self.external_id
            and self.platform == "Other"
        ):
            raise HTTPException(
                422,
                "Choose Meta Ads or Google Ads and enter both numeric IDs, or leave both blank",
            )
        if self.starts_on and self.ends_on and self.ends_on < self.starts_on:
            raise HTTPException(422, "Campaign end must follow its start")

    budget: Money | None = None
    contribution: Money | None = None
    name: Name
    spend: Money
    status: Literal["Active", "Paused", "Finished"]
    id: UUID | None = None


class ClientCampaign(Campaign):
    centre: UUID


@router.post("/campaigns")
def campaign(data: ClientCampaign, ctx=Depends(session)):
    data.validate_campaign()
    centre(ctx, data.centre, "campaigns")
    from .campaign_review import check_edit, event, get_campaign

    changed = check_edit(ctx, data)
    if data.id:
        campaign_check(ctx[0], data.centre, data.id)
        ctx[0].execute(
            text(
                "update campaigns set platform=:platform,account_id=:account_id,external_id=:external_id,starts_on=:starts_on,ends_on=:ends_on,impressions=:impressions,clicks=:clicks,ad_updated=clock_timestamp(),metric_source='Manual',budget=:budget,contribution=:contribution,spend=:spend,status=:status,name=:name where id=:id and centre=:centre"
            ),
            data.model_dump(),
        )
        if changed:
            event(
                ctx,
                get_campaign(ctx[0], data.centre, data.id),
                "Campaign terms updated · Draft",
                snapshot=True,
            )
        return {"id": data.id}
    return {"id": insert(ctx, "campaigns", **data.model_dump(exclude={"id"}))}


@router.get("/acquisition")
def acquisition(ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    return {
        table: [
            dict(r)
            for r in query(
                db,
                f"select * from {table} where agency=:a order by created desc",
                a=u.agency,
            )
        ]
        for table in ["prospects", "acquisition_campaigns", "sales_activity"]
    } | {
        "sales_team": [
            dict(r) for r in query(db, "select * from sales_team() order by name")
        ]
    }


@router.post("/acquisition/campaigns")
def acquire(data: Campaign, ctx=Depends(session)):
    data.validate_campaign()
    db, u = ctx
    require(u, "admin")
    if data.id:
        row = query(
            db,
            "update acquisition_campaigns set platform=:platform,account_id=:account_id,external_id=:external_id,starts_on=:starts_on,ends_on=:ends_on,impressions=:impressions,clicks=:clicks,ad_updated=clock_timestamp(),metric_source='Manual',name=:name,status=:status,spend=:spend,budget=:budget,contribution=:contribution where id=:id and agency=:a returning id",
            a=u.agency,
            **data.model_dump(),
        ).first()
        if not row:
            raise HTTPException(404)
        return dict(row)
    return {
        "id": insert(ctx, "acquisition_campaigns", **data.model_dump(exclude={"id"}))
    }


class Prospect(Payload):
    name: Name
    business: Name
    email: EmailStr
    campaign: UUID | None = None
    stage: Literal[
        "New",
        "Contacted",
        "Discovery",
        "Qualified",
        "Proposal",
        "Negotiation",
        "Won",
        "Lost",
    ]
    id: UUID | None = None
    version: int | None = None
    phone: Name | None = None
    source: Name | None = None
    assigned: UUID | None = None
    follow_up: date | None = None
    discovery: AwareDatetime | None = None
    next_action: Name | None = None
    value: Money | None = None
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    loss_reason: Note | None = None
    client: UUID | None = None
    kind: Literal["Note", "Call", "Email", "Meeting"] = "Note"
    note: Note | None = None


@router.post("/acquisition/leads")
def prospect(data: Prospect, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    old = None
    if data.id:
        old = query(
            db,
            "select * from prospects where agency=:a and id=:id for update",
            a=u.agency,
            id=data.id,
        ).first()
        if not old:
            raise HTTPException(404, "Prospect unavailable")
        if data.version is not None and old.version != data.version:
            raise HTTPException(409, "This opportunity changed. Reload before saving.")
    fields = data.model_dump(
        exclude={"id", "version", "note", "kind"}, exclude_unset=bool(old)
    )
    fields["email"] = data.email.lower()

    def current(k):
        return fields.get(k, old[k] if old else None)

    if (
        current("assigned")
        and not query(
            db, "select id from sales_team() where id=:id", id=current("assigned")
        ).first()
    ):
        raise HTTPException(422, "Choose a current agency administrator")
    if (
        current("campaign")
        and not query(
            db,
            "select id from acquisition_campaigns where id=:id and agency=:a",
            id=current("campaign"),
            a=u.agency,
        ).first()
    ):
        raise HTTPException(422, "Select an agency acquisition campaign")
    if current("client"):
        if data.stage != "Won":
            raise HTTPException(422, "Unlink the client before reopening this deal")
        centre(ctx, current("client"))
    if data.stage == "Lost":
        if not current("loss_reason"):
            raise HTTPException(422, "Record why this opportunity was lost")
    else:
        fields["loss_reason"] = None
    closed = data.stage in ("Won", "Lost")
    if closed:
        fields.update(follow_up=None, next_action=None, discovery=None)
    if old:
        changed = [k.replace("_", " ") for k, v in fields.items() if v != old[k]]
        if not changed and not data.note:
            raise HTTPException(422, "Change the opportunity or record an activity")
        assignments = ",".join(f"{k}=:{k}" for k in fields)
        query(
            db,
            f"""update prospects set {assignments},updated=clock_timestamp(),version=version+1,
          closed=case when :is_closed then case when stage=:stage then coalesce(closed,now()) else now() end end
          where id=:id and agency=:a""",
            **fields,
            id=data.id,
            a=u.agency,
            is_closed=closed,
        )
        pid = data.id
        detail = (
            old.stage + " → " + data.stage if old.stage != data.stage else "Updated"
        )
        if changed:
            detail += " · " + ", ".join(changed)
    else:
        if closed:
            raise HTTPException(422, "Create an open opportunity first")
        pid = insert(ctx, "prospects", **fields)
        detail = "Created · " + data.stage
    for key, label in (
        ("follow_up", "Follow-up"),
        ("discovery", "Discovery call"),
        ("next_action", "Next action"),
    ):
        if fields.get(key) and (not old or old[key] != fields[key]):
            detail += f" · {label} {fields[key]}"
    if data.stage == "Lost":
        detail += " · " + current("loss_reason")
    if data.note:
        detail += " · " + data.note
    insert(
        ctx,
        "sales_activity",
        prospect=pid,
        actor=u.id,
        author=u.display_name or "Admin " + str(u.id)[:6],
        kind=data.kind if data.note else "Pipeline",
        detail=detail,
    )
    return {"id": pid}


class CsvUpload(Payload):
    centre: UUID
    content: str = Field(min_length=1, max_length=200000)


@router.post("/imports/parent-leads")
def import_leads(data: CsvUpload, ctx=Depends(session)):
    centre(ctx, data.centre, "leads")
    membership.check(ctx[0], data.centre, "bulk")
    reader = csv.DictReader(io.StringIO(data.content.lstrip("\ufeff")), strict=True)
    required = {"name", "email", "source"}
    allowed = required | {
        "phone",
        "age_range",
        "schedule",
        "desired",
        "follow_up",
        "program",
    }
    rows: list[Lead] = []
    try:
        fields = reader.fieldnames or []
        if (
            not required.issubset(fields)
            or set(fields) - allowed
            or len(set(fields)) != len(fields)
        ):
            raise HTTPException(
                422, "Use name,email,source and supported optional columns"
            )
        for row in reader:
            if len(rows) >= 250 or None in row:
                raise HTTPException(422, "Use at most 250 records and match the header")
            rows.append(
                Lead.model_validate(
                    {"centre": data.centre, **{k: v or None for k, v in row.items()}}
                )
            )
    except (csv.Error, ValidationError) as exc:
        raise HTTPException(422, f"Invalid CSV at line {reader.line_num}") from exc
    if not rows:
        raise HTTPException(422, "Include at least one parent inquiry")
    for lead in rows:
        create_lead(lead, ctx)
    return {"imported": len(rows)}


class FollowUps(Payload):
    centre: UUID
    ids: list[UUID] = Field(min_length=1, max_length=250)
    follow_up: date


@router.post("/follow-ups")
def follow_ups(data: FollowUps, ctx=Depends(session)):
    centre(ctx, data.centre, "leads")
    membership.check(ctx[0], data.centre, "bulk")
    for lid in set(data.ids):
        lead = record(ctx, data.centre, lid)
        if lead.stage in ("Enrolled", "Lost"):
            raise HTTPException(409, "Choose open leads only")
        ctx[0].execute(
            text("update leads set follow_up=:day where id=:id"),
            dict(day=data.follow_up, id=lid),
        )
        history(ctx, data.centre, lid, "Follow-up scheduled for " + str(data.follow_up))
    return {"scheduled": len(set(data.ids))}


@router.get("/analytics")
def analytics(
    start: date, end: date, centre_id: UUID | None = None, ctx=Depends(session)
):
    db, u = ctx
    if end < start:
        raise HTTPException(422, "End date must be on or after the start date")
    if centre_id:
        centre(ctx, centre_id)
    return [
        dict(r)
        for r in query(
            db,
            """select c.id,c.name,
 count(l.id) as inquiries,count(e.id) as conversions,
 coalesce(sum(e.revenue),0) as monthly_revenue,
 round(100.0*count(e.id)/nullif(count(l.id),0),1) as rate
 from centres c left join leads l on c.id=l.centre
 and timezone(c.zone,l.created)::date between :start and :end
 left join enrollments e on l.id=e.lead and c.id=e.centre
 where c.agency=:a and (cast(:cid as uuid) is null or c.id=:cid)
 group by c.id order by c.name""",
            start=start,
            end=end,
            cid=centre_id,
            a=u.agency,
        )
    ]


@router.get("/lead-priorities")
def lead_priorities(centre_id: UUID | None = None, ctx=Depends(session)):
    from .priority import priorities

    if centre_id:
        centre(ctx, centre_id)
    return priorities(ctx, centre_id)


@router.get("/assistant-performance")
def assistant_performance(
    start: date, end: date, centre_id: UUID | None = None, ctx=Depends(session)
):
    from .performance import report

    if end < start:
        raise HTTPException(422, "Choose an end date on or after the start date")
    if centre_id:
        centre(ctx, centre_id)
    return report(ctx, start, end, centre_id)


@router.post("/campaigns/import")
def import_campaigns(data: AdReport, ctx=Depends(session)):
    return apply_report(ctx, data, False)


@router.post("/acquisition/campaigns/import")
def import_agency_campaigns(data: AdReport, ctx=Depends(session)):
    return apply_report(ctx, data, True)


@router.get("/overview")
def overview(centre_id: UUID | None = None, ctx=Depends(session)):
    from datetime import datetime, timedelta

    db, u = ctx
    if centre_id:
        c = centre(ctx, centre_id)
        membership.check(db, c.id)
        source = "select id,name,stage,source,created from leads where centre=:cid"
        zone = c.zone
        outcome = "Enrolled"
    else:
        require(u, "admin")
        source = "select id,name,stage,business as source,created from prospects where agency=:agency"
        zone = "UTC"
        outcome = "Won"
    params = dict(cid=centre_id, agency=u.agency)
    today = datetime.now(ZoneInfo(zone)).date()
    days = [today - timedelta(days=i) for i in reversed(range(7))]
    totals = {
        r.day: r
        for r in query(
            db,
            f"""select (created at time zone :z)::date as day,count(*) n,
        count(*) filter(where stage=:stage) wins from ({source}) s
        where (created at time zone :z)::date between :start and :end group by 1""",
            **params,
            z=zone,
            stage=outcome,
            start=days[0],
            end=today,
        )
    }
    return dict(
        labels=[day.strftime("%a") for day in days],
        series=[
            [totals[day][key] if day in totals else 0 for day in days]
            for key in ["n", "wins"]
        ],
        stages=[
            [r.stage, r.n]
            for r in query(
                db,
                f"select stage,count(*) n from ({source}) s group by stage order by n desc,stage",
                **params,
            )
        ],
        recent=[
            dict(r)
            for r in query(db, source + " order by created desc,id limit 5", **params)
        ],
    )
