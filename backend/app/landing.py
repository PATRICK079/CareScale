"""Review-bound pages and public, campaign-scoped inquiry intake."""

import json
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import text

from . import membership
from .campaign_review import access, event, get_campaign
from .growth import Note, Payload, canonical_ages, centre
from .main import Name, engine, query, require, session

router = APIRouter(prefix="/api/v1", tags=["Landing pages"])


class Content(Payload):
    headline: Name
    introduction: Note
    location: Name
    highlights: list[Name] = Field(max_length=6)
    programs: list[Name] = Field(max_length=10)
    theme: Literal["Forest", "Ocean", "Plum"]
    button: Name
    thanks: Note
    phone: bool
    start: bool


class Change(Payload):
    version: int
    action: Literal["Save", "Publish", "Unpublish"]
    content: Content | None = None


class Visit(Payload):
    visit: UUID
    version: int
    utm: dict[
        Literal["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"],
        Name,
    ] = Field(default_factory=dict)


class Inquiry(Payload):
    visit: UUID
    version: int
    name: Name
    email: EmailStr
    phone: str | None = Field(default=None, pattern=r"^\+?[0-9 ()-]{7,25}$")
    program: Name | None = None
    age_range: Name | None = None
    desired: date | None = None
    contact: bool
    website: str = Field(default="", max_length=0)

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, value):
        if value and sum(c.isdigit() for c in value) < 7:
            raise ValueError("Invalid number")
        return value

    @field_validator("age_range")
    @classmethod
    def ages(cls, value):
        return canonical_ages(value)


def permitted(plan):
    return (
        plan["active"]
        and "campaigns" in plan["enabled"]
        and (
            plan["partner"] is None
            or all(
                s in plan["services"] and s in plan["agreement"]
                for s in ("campaigns", "leads")
            )
        )
    )


@router.get("/landing/{cid}/{key}")
def dashboard(cid: UUID, key: UUID, ctx=Depends(session)):
    c = access(ctx, cid)
    db, u = ctx
    row = get_campaign(db, cid, key)
    stats = query(
        db,
        """select count(*) visits,count(submitted) inquiries,count(*) filter(where new_lead) leads
        from landing_visits where centre=:c and campaign=:k""",
        c=cid,
        k=key,
    ).one()
    sources = query(
        db,
        """select coalesce(utm->>'utm_source','Direct / unknown') source,count(*) visits,count(submitted) inquiries
        from landing_visits where centre=:c and campaign=:k group by 1 order by 2 desc,1 limit 10""",
        c=cid,
        k=key,
    )
    return dict(
        name=c.name,
        page=row.page_key,
        version=row.review_version,
        content=row.landing,
        status=row.status,
        state=row.review_state,
        published=row.published_at,
        stats=dict(stats),
        delegated=permitted(membership.access(db, cid)),
        sources=[dict(s) for s in sources],
    )


@router.post("/landing/{cid}/{key}")
def change(cid: UUID, key: UUID, data: Change, ctx=Depends(session)):
    db, u = ctx
    access(ctx, cid, True)
    row = get_campaign(db, cid, key)
    if row.review_version != data.version:
        raise HTTPException(409, "Campaign changed. Reload the page editor.")
    if data.action != "Unpublish" and centre(ctx, cid).partner:
        require(u, "admin", "agent")
    if data.action == "Save":
        if not data.content or row.status != "Paused":
            raise HTTPException(409, "Pause the campaign and complete the page first")
        updated = query(
            db,
            """update campaigns set landing=cast(:page as jsonb),review_state='Draft',
            review_version=review_version+1 where centre=:c and id=:k returning *""",
            page=data.content.model_dump_json(),
            c=cid,
            k=key,
        ).one()
        event(ctx, updated, "Landing page saved · Draft", snapshot=True)
    else:
        publish = data.action == "Publish"
        if publish:
            centre(ctx, cid, "leads")
            if (
                not row.landing
                or row.status != "Active"
                or row.review_state != "Ready to launch"
            ):
                raise HTTPException(
                    409, "Complete review and activate the campaign first"
                )
        if bool(row.published_at) == publish:
            raise HTTPException(409, "Publication status changed")
        query(
            db,
            "update campaigns set published_at=case when :publish then clock_timestamp() else null end where centre=:c and id=:k",
            publish=publish,
            c=cid,
            k=key,
        )
        event(
            ctx,
            row,
            "Landing page published" if publish else "Landing page unpublished",
        )
    return {"saved": True}


def public(db, token, lock=False):
    # Public clients supply only an opaque page identifier. All write scope comes from this lookup.
    row = query(
        db,
        """select a.id,a.centre,a.agency,a.review_version,a.landing,c.name,c.zone
      from campaigns a join centres c on c.agency=a.agency and c.id=a.centre
      where a.page_key=:t and a.published_at is not null and a.status='Active'
      and a.review_state='Ready to launch' and a.landing is not null"""
        + (" for update of c" if lock else ""),
        t=token,
    ).first()
    if not row or not permitted(membership.access(db, row.centre)):
        raise HTTPException(404, "Page unavailable")
    if lock:
        # Re-read after waiting for concurrent campaign or agreement changes.
        return public(db, token)
    return row


@router.get("/p/{token}")
def page(token: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.begin() as db:
        row = public(db, token)
        return dict(name=row.name, content=row.landing, version=row.review_version)


@router.post("/p/{token}/visit")
def visit(token: UUID, data: Visit):
    with engine.begin() as db:
        row = public(db, token, True)
        if data.version != row.review_version:
            raise HTTPException(409, "Reload this page")
        if (
            query(
                db,
                "select count(*) n from landing_visits where campaign=:k and created>now()-interval '1 minute'",
                k=row.id,
            )
            .one()
            .n
            >= 300
        ):
            raise HTTPException(429, "Please try again shortly")
        query(
            db,
            """insert into landing_visits(agency,centre,campaign,revision,visit,utm)
            values(:a,:c,:k,:v,:id,cast(:utm as jsonb)) on conflict do nothing""",
            a=row.agency,
            c=row.centre,
            k=row.id,
            v=data.version,
            id=data.visit,
            utm=json.dumps(data.utm),
        )
        return {"saved": True}


@router.post("/p/{token}/inquiry")
def capture(token: UUID, data: Inquiry):
    with engine.begin() as db:
        row = public(db, token, True)
        info = row.landing
        if (
            not data.contact
            or (data.phone and not info["phone"])
            or (data.desired and not info["start"])
            or (data.program and data.program not in info["programs"])
        ):
            raise HTTPException(422, "Check the selected fields and contact permission")
        v = query(
            db,
            """select submitted from landing_visits where campaign=:k and centre=:c and visit=:id
          and revision=:v and created>now()-interval '1 day' for update""",
            k=row.id,
            c=row.centre,
            id=data.visit,
            v=row.review_version,
        ).first()
        if not v or row.review_version != data.version:
            raise HTTPException(409, "Page changed or expired. Reload to continue.")
        if v.submitted:
            return {"received": True}
        if (
            query(
                db,
                "select count(*) n from landing_visits where campaign=:k and submitted>now()-interval '1 minute'",
                k=row.id,
            )
            .one()
            .n
            >= 30
        ):
            raise HTTPException(429, "Please try again shortly")
        email = data.email.lower()
        lid = db.scalar(
            text("""insert into leads(agency,centre,campaign,name,email,phone,program,age_range,desired,stage,source)
          values(:a,:c,:k,:n,:e,:p,:program,:ages,:desired,'New lead','Campaign landing page')
          on conflict(centre,email) do nothing returning id"""),
            dict(
                a=row.agency,
                c=row.centre,
                k=row.id,
                n=data.name,
                e=email,
                p=data.phone,
                program=data.program,
                ages=data.age_range,
                desired=data.desired,
            ),
        )
        new = bool(lid)
        if not lid:
            lid = (
                query(
                    db,
                    "select id from leads where agency=:a and centre=:c and email=:e",
                    a=row.agency,
                    c=row.centre,
                    e=email,
                )
                .one()
                .id
            )
        note = (
            "Landing page inquiry · "
            + info["headline"]
            + " · Contact requested for this inquiry only"
        )
        if not new:
            query(
                db,
                """insert into notifications(agency,centre,recipient,category,message,parent_lead,mail_pending)
                select :a,:c,u.id,'Parent inquiry','New landing page inquiry from an existing lead',:lead,u.mail_to is not null
                from users u where u.agency=:a and (u.centre=:c or u.role='admin') and not u.disabled
                and not 'Parent inquiry'=any(u.muted)""",
                a=row.agency,
                c=row.centre,
                lead=lid,
            )
            note += " · Submitted by " + data.name
            if data.phone:
                note += " · Phone " + data.phone
        if data.program:
            note += " · " + data.program
        if data.age_range:
            note += " · Ages " + data.age_range
        if data.desired:
            note += " · Start " + str(data.desired)
        query(
            db,
            """update landing_visits set submitted=clock_timestamp(),lead=:l,new_lead=:new,request_note=:note
            where campaign=:k and centre=:c and visit=:id""",
            l=lid,
            new=new,
            note=note,
            k=row.id,
            c=row.centre,
            id=data.visit,
        )
        query(
            db,
            "insert into lead_activities(agency,centre,lead,detail) values(:a,:c,:l,:note)",
            a=row.agency,
            c=row.centre,
            l=lid,
            note=note,
        )
        return {"received": True}
