"""Private parent intake and centre-managed decisions. Links are never stored in plaintext."""

import hashlib
import secrets
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field, field_validator

from . import membership
from .growth import (
    Change,
    Money,
    Note,
    Payload,
    canonical_ages,
    centre,
    change,
    history,
    record,
)
from .main import Name, engine, query, session

router = APIRouter(prefix="/api/v1", tags=["Parent enrollment"])


class Decision(Payload):
    action: Literal[
        "Invite",
        "Replace link",
        "Revoke link",
        "Request changes",
        "Approve",
        "Enroll",
        "Close",
    ]
    version: int = Field(ge=0)
    feedback: Note | None = None
    revenue: Money | None = None


class Answers(Payload):
    guardian: Name | None = None
    relationship: Name | None = None
    child: Name | None = None
    age_group: str | None = None
    program: Name | None = None
    schedule: Name | None = None
    start: date | None = None

    @field_validator("age_group")
    @classmethod
    def ages(cls, value):
        return canonical_ages(value)


class Parent(Payload):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    action: Literal["View", "Save", "Submit"]
    version: int | None = None
    answers: Answers | None = None
    confirmed: bool = False


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def reviewable(ctx, cid):
    db, u = ctx
    return [
        m["centre"]
        for m in membership.rows(db, cid)
        if m["agency"] == u.agency
        and m["active"]
        and (
            u.role == "owner"
            or u.role in ("admin", "agent")
            and "enrollments" in m["services"]
            and "enrollments" in m["agreement"]
        )
    ]


@router.get("/applications")
def applications(
    response: Response, centre_id: UUID | None = None, ctx=Depends(session)
):
    response.headers["Cache-Control"] = "private, no-store"
    db, u = ctx
    if centre_id:
        centre(ctx, centre_id)
    ids = reviewable(ctx, centre_id)
    rows = query(
        db,
        """select lead,centre,state,version,submitted,updated,expires,feedback,
      token_hash is not null and expires>now() as active,
      case when state in ('Submitted','Approved','Enrolled') then answers end as answers
      from parent_applications where agency=:a and centre=any(cast(:ids as uuid[])) order by updated desc""",
        a=u.agency,
        ids=ids,
    )
    return dict(centres=ids, items=[dict(r) for r in rows])


@router.post("/applications/{cid}/{lid}")
def decide(
    cid: UUID, lid: UUID, data: Decision, response: Response, ctx=Depends(session)
):
    response.headers["Cache-Control"] = "no-store"
    db, u = ctx
    centre(ctx, cid, "enrollments")
    lead = record(ctx, cid, lid)
    row = query(
        db,
        "select * from parent_applications where centre=:c and lead=:l for update",
        c=cid,
        l=lid,
    ).first()
    if data.version != (row.version if row else 0):
        raise HTTPException(409, "Application changed. Refresh before continuing.")
    action = data.action
    token = None
    if lead.stage in ("Enrolled", "Lost") and action != "Revoke link":
        raise HTTPException(409, "This lead is closed")
    if action in ("Invite", "Replace link"):
        fresh = not row or row.state == "Closed"
        if fresh != (action == "Invite"):
            raise HTTPException(409, "Check the application status")
        token = secrets.token_urlsafe(32)
        if fresh:
            query(
                db,
                """insert into parent_applications(agency,centre,lead,token_hash,expires)
              values(:a,:c,:l,:h,now()+interval '7 days')
              on conflict(lead) do update set state='Invited',answers='{}',feedback=null,submitted=null,
              token_hash=excluded.token_hash,expires=excluded.expires,updated=clock_timestamp(),version=parent_applications.version+1""",
                a=u.agency,
                c=cid,
                l=lid,
                h=digest(token),
            )
        else:
            query(
                db,
                """update parent_applications set token_hash=:h,expires=now()+interval '7 days',
              updated=clock_timestamp(),version=version+1 where centre=:c and lead=:l""",
                h=digest(token),
                c=cid,
                l=lid,
            )
    elif not row or row.state == "Closed":
        raise HTTPException(409, "Application unavailable")
    elif action in ("Revoke link", "Close"):
        query(
            db,
            """update parent_applications set token_hash=null,expires=null,
          state=case when :closing then 'Closed' else state end,updated=clock_timestamp(),version=version+1
          where centre=:c and lead=:l""",
            closing=action == "Close",
            c=cid,
            l=lid,
        )
    elif action in ("Approve", "Request changes"):
        if row.state != "Submitted" and not (
            row.state == "Approved" and action == "Request changes"
        ):
            raise HTTPException(409, "Review the submitted version first")
        if action == "Request changes" and not data.feedback:
            raise HTTPException(422, "Explain what the parent should update")
        query(
            db,
            """update parent_applications set state=:s,feedback=:note,version=version+1,updated=clock_timestamp()
           where centre=:c and lead=:l""",
            s="Approved" if action == "Approve" else "Changes requested",
            note=data.feedback,
            c=cid,
            l=lid,
        )
    elif action == "Enroll":
        if row.state != "Approved" or data.revenue is None:
            raise HTTPException(
                409, "Approve the application and enter monthly revenue first"
            )
        answers = Answers.model_validate(row.answers)
        change(
            lid,
            Change(
                centre=cid,
                stage="Enrolled",
                program=answers.program,
                start_date=answers.start,
                revenue=data.revenue,
            ),
            ctx,
        )
    history(ctx, cid, lid, "Parent application · " + action)
    return {"token": token}


@router.post("/parent-portal")
def parent(data: Parent, response: Response):
    response.headers["Cache-Control"] = "no-store"
    denied = HTTPException(
        404, "Link unavailable. Ask the centre for a new invitation."
    )
    with engine.begin() as db:
        h = digest(data.token)
        c = query(
            db,
            """select c.id,c.name,c.agency from centres c join parent_applications a
          on a.centre=c.id and a.agency=c.agency where a.token_hash=:h and a.expires>now() for update of c""",
            h=h,
        ).first()
        if not c or not membership.access(db, c.id)["active"]:
            raise denied
        row = query(
            db,
            """select * from parent_applications where centre=:c and agency=:a and token_hash=:h
          and expires>clock_timestamp() and state<>'Closed' for update""",
            a=c.agency,
            c=c.id,
            h=h,
        ).first()
        if not row:
            raise denied
        if data.action != "View":
            if row.version != data.version or row.state not in (
                "Invited",
                "Draft",
                "Changes requested",
            ):
                raise HTTPException(409, "Application changed. Reload before editing.")
            submit = data.action == "Submit"
            if (
                not data.answers
                or submit
                and (not data.confirmed or not all(data.answers.model_dump().values()))
            ):
                raise HTTPException(
                    422,
                    "Complete all fields and confirm your details before submitting.",
                )
            state = (
                "Submitted"
                if submit
                else "Changes requested"
                if row.state == "Changes requested"
                else "Draft"
            )
            row = query(
                db,
                """update parent_applications set answers=cast(:answers as jsonb),state=:s,
               submitted=case when :submit then clock_timestamp() else submitted end,
               feedback=case when :submit then null else feedback end,
               updated=clock_timestamp(),version=version+1 where lead=:l and centre=:c returning *""",
                answers=data.answers.model_dump_json(),
                s=state,
                submit=submit,
                c=c.id,
                l=row.lead,
            ).one()
            if submit:
                query(
                    db,
                    "insert into lead_activities(agency,centre,lead,detail) values(:a,:c,:l,'Enrollment application submitted')",
                    a=c.agency,
                    c=c.id,
                    l=row.lead,
                )
        return dict(
            centre=c.name,
            state=row.state,
            version=row.version,
            answers=row.answers,
            feedback=row.feedback,
            expires=row.expires,
        )
