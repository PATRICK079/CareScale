"""Only reviewed, exact-match answers are used in replies."""

import base64
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field, field_validator

from .growth import Note, Payload
from .main import query


class Voice(Payload):
    tone: Literal["Default", "Warm", "Professional", "Concise"] = "Default"
    greeting: str = Field(default="", max_length=140)
    instructions: str = Field(default="", max_length=400)

    @field_validator("greeting")
    @classmethod
    def allowed_tokens(cls, value):
        remainder = value.replace("#parent_first_name#", "").replace(
            "#daycare_name#", ""
        )
        if any(token in remainder for token in "#{}"):
            raise ValueError("Use #parent_first_name# or #daycare_name#")
        return value

    def opening(self, lead, centre, default):
        template = (
            self.greeting.strip()
            or {
                "Warm": "Hi #parent_first_name#, thanks for getting in touch!",
                "Professional": "Hello #parent_first_name#, thank you for contacting #daycare_name#.",
                "Concise": "Hi #parent_first_name#,",
                "Default": default,
            }[self.tone]
        )
        return template.replace("#parent_first_name#", lead.name.split()[0]).replace(
            "#daycare_name#", centre.name
        )


class Submission(Payload):
    title: Note = Field(max_length=240)
    answer: Note | None = Field(default=None, max_length=650)
    attachment: str | None = Field(default=None, max_length=2796204)
    source: UUID | None = None


class Decision(Payload):
    state: Literal["Approved", "Rejected", "Archived"]


def normalize(title):
    return " ".join(title.casefold().split()).rstrip("?.! ")


def match(db, cid, question):
    return query(
        db,
        "select answer from assistant_library where centre=:c and normalized=:q and state='Approved' and answer is not null",
        c=cid,
        q=normalize(question),
    ).first()


def library(db, cid):
    entries = query(
        db,
        """select id,author,title,answer,source,state,created,reviewed,octet_length(attachment) bytes
    from assistant_library where centre=:c order by created desc""",
        c=cid,
    )
    gaps = query(
        db,
        """select m.body,max(m.created) created from messages m
    where m.centre=:c and m.direction='Inbound' and (
    exists(select from autopilot_runs r where r.centre=:c and r.inbound=m.id and r.intent='Unknown' and r.state='Escalated')
    or exists(select from copilot_reviews r where r.centre=:c and r.lead=m.lead and r.position=m.position and r.gap))
    group by m.body order by created desc limit 100""",
        c=cid,
    )
    rows = [dict(e) for e in entries]
    known = {
        normalize(e["title"])
        for e in rows
        if e["answer"] and e["state"] in ("Approved", "Pending")
    }
    return dict(
        entries=rows, gaps=[dict(g) for g in gaps if normalize(g.body) not in known]
    )


def submit(ctx, cid, data):
    db, u = ctx
    file = None
    if not normalize(data.title) or bool(data.answer) == bool(data.attachment):
        raise HTTPException(422, "Provide one FAQ or document")
    if data.attachment:
        try:
            file = base64.b64decode(data.attachment, validate=True)
            if len(file) > 2097152 or data.source:
                raise ValueError
            if data.title.lower().endswith(".txt"):
                file.decode("utf8")
            elif not (
                data.title.lower().endswith(".pdf") and file.startswith(b"%PDF-")
            ):
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Use a PDF or UTF-8 text file up to 2 MB") from None
    if (
        data.source
        and not query(
            db,
            "select id from assistant_library where centre=:c and id=:s and attachment is not null and state='Approved'",
            c=cid,
            s=data.source,
        ).first()
    ):
        raise HTTPException(409, "Select an approved reference")
    query(
        db,
        """insert into assistant_library(agency,centre,author,title,normalized,answer,attachment,source)
    values(:a,:c,:u,:t,:n,:v,:f,:s) returning id""",
        a=u.agency,
        c=cid,
        u=u.id,
        t=data.title,
        n=normalize(data.title),
        v=data.answer,
        f=file,
        s=data.source,
    ).one()
    return {"saved": True}


def decide(ctx, cid, eid, state):
    db, u = ctx
    entry = query(
        db,
        "select normalized,answer,source,state,author from assistant_library where centre=:c and id=:e",
        c=cid,
        e=eid,
    ).first()
    if not entry or entry.state != ("Approved" if state == "Archived" else "Pending"):
        raise HTTPException(409, "Item unavailable or already reviewed")
    if state == "Approved" and entry.author == u.id:
        raise HTTPException(
            403,
            "Another owner or authorized agency administrator must approve this submission",
        )
    if state == "Approved" and entry.answer:
        if (
            entry.source
            and not query(
                db,
                "select id from assistant_library where centre=:c and id=:s and state='Approved'",
                c=cid,
                s=entry.source,
            ).first()
        ):
            raise HTTPException(409, "Reference has been archived")
        query(
            db,
            "update assistant_library set state='Archived' where centre=:c and normalized=:n and answer is not null and state='Approved'",
            c=cid,
            n=entry.normalized,
        )
    if state == "Archived" and not entry.answer:
        query(
            db,
            "update assistant_library set state='Archived' where centre=:c and source=:e and state in ('Pending','Approved')",
            c=cid,
            e=eid,
        )
    query(
        db,
        "update assistant_library set state=:v,reviewer=:u,reviewed=now() where centre=:c and id=:e",
        v=state,
        u=u.id,
        c=cid,
        e=eid,
    )
    if state == "Archived" or (state == "Approved" and entry.answer):
        query(
            db,
            "update copilot_settings set updated=clock_timestamp() where centre=:c",
            c=cid,
        )
    return {"saved": True}
