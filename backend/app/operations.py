from datetime import date
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text

from . import membership
from .main import Name, app, demo, engine, query, require, session

router = APIRouter(prefix="/api/v1", tags=["Operations"])


@router.get("/team")
def roster(ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    pending = query(
        db,
        """select id,centre,email,role,created+interval '7 days' as expires from invitations
 where created>now()-interval '7 days' and (role='staff' or :admin) order by created desc""",
        admin=u.role == "admin",
    )
    return {
        "members": [dict(m) for m in query(db, "select * from roster() order by name")],
        "pending": [dict(p) for p in pending],
    }


class Switch(BaseModel):
    disabled: bool


@router.post("/team/{uid}/access")
def toggle(uid: UUID, data: Switch, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    if not db.scalar(
        text("select team_access(:id,:off)"), dict(id=uid, off=data.disabled)
    ):
        raise HTTPException(404, "Member unavailable")
    return {"disabled": data.disabled}


@router.post("/team/{iid}/revoke")
def revoke(iid: UUID, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    if not db.scalar(
        text(
            "delete from invitations where id=:id and (role='staff' or :admin) returning id"
        ),
        dict(id=iid, admin=u.role == "admin"),
    ):
        raise HTTPException(404, "Invitation unavailable")
    return {"revoked": True}


class Work(BaseModel):
    centre: UUID
    title: Name
    due: date
    priority: Literal["Normal", "High", "Urgent"] = "Normal"
    category: Name = "General"
    instructions: str = Field(default="", max_length=3000)
    cadence: Literal["Once", "Weekly", "Monthly"] = "Once"
    assignee: UUID | None = None
    onboarding: bool = False
    id: UUID | None = None


@router.post("/work")
def work(data: Work, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "agent")
    if not query(db, "select id from centres where id=:id", id=data.centre).first():
        raise HTTPException(404)
    membership.check(db, data.centre)
    if (
        data.assignee
        and not query(
            db,
            "select id from roster() where id=:id and centre=:c and not disabled and role in ('owner','staff')",
            id=data.assignee,
            c=data.centre,
        ).first()
    ):
        raise HTTPException(422, "Choose an active member of this centre")
    args = dict(**data.model_dump(), agency=u.agency)
    if data.id:
        sql = """update tasks set title=:title,due=:due,priority=:priority,category=:category,instructions=:instructions,cadence=:cadence,assignee=:assignee,onboarding=:onboarding,modified=now() where id=:id and centre=:centre and status in ('Open','Rejected') returning id"""
    else:
        sql = """insert into tasks(agency,centre,title,due,priority,category,instructions,cadence,assignee,onboarding)
  values(:agency,:centre,:title,:due,:priority,:category,:instructions,:cadence,:assignee,:onboarding) returning id"""
    tid = db.scalar(text(sql), args)
    if not tid:
        raise HTTPException(409, "Task unavailable or already submitted")
    db.execute(
        text(
            "insert into events(agency,centre,task,actor,action,note) values(:a,:c,:t,:u,:action,:note)"
        ),
        dict(
            a=u.agency,
            c=data.centre,
            t=tid,
            u=u.id,
            action="Edited" if data.id else "Assigned",
            note=f"{data.priority} · {data.due} · {data.cadence}",
        ),
    )
    return {"id": tid}


def repeat(db, tid):
    db.execute(
        text("""insert into tasks(agency,centre,title,due,priority,category,instructions,cadence,assignee,onboarding,previous_task)
 select agency,centre,title,(due+case when cadence='Weekly' then interval '7 days' else interval '1 month' end)::date,
 priority,category,instructions,cadence,assignee,onboarding,id from tasks where id=:id and cadence<>'Once'
 on conflict(previous_task) do nothing"""),
        dict(id=tid),
    )


@router.get("/documents")
def documents(ctx=Depends(session)):
    db, u = ctx
    return [
        dict(row)
        for row in query(
            db,
            "select id,centre,filename,mime,octet_length(content) as size,task,created,uploader from documents order by created desc",
        )
    ]


def file_type(filename, body):
    suffix = filename.lower().rsplit(".", 1)[-1]
    if suffix == "pdf" and body.startswith(b"%PDF-") and b"%%EOF" in body[-1024:]:
        return "application/pdf"
    if (
        suffix == "png"
        and body.startswith(b"\x89PNG\r\n\x1a\n")
        and b"IEND" in body[-16:]
    ):
        return "image/png"
    if (
        suffix in ("jpg", "jpeg")
        and body.startswith(b"\xff\xd8\xff")
        and body.endswith(b"\xff\xd9")
    ):
        return "image/jpeg"
    if suffix == "mp4" and body[4:8] == b"ftyp" and b"moov" in body and b"mdat" in body:
        return "video/mp4"
    raise HTTPException(422, "Choose a valid PDF, PNG, JPEG or MP4")


def store_document(ctx, cid, task, filename, body):
    db, u = ctx
    membership.check(db, cid)
    if task:
        t = query(
            db,
            "select * from tasks where id=:id and centre=:c for update",
            id=task,
            c=cid,
        ).first()
        if not t:
            raise HTTPException(404)
        if t.status not in ("Open", "Rejected"):
            raise HTTPException(409, "Task already submitted")
        if t.assignee and t.assignee != u.id:
            raise HTTPException(403, "Assigned to another member")
        require(u, "owner", "staff")
    if any(ord(ch) < 32 or ch in "/\\" for ch in filename):
        raise HTTPException(422, "Invalid file name")
    mime = file_type(filename, body)
    uid = db.scalar(
        text("""insert into documents(agency,centre,task,uploader,filename,mime,content)
 values(:a,:c,:t,:u,:f,:m,:body) returning id"""),
        dict(a=u.agency, c=cid, t=task, u=u.id, f=filename, m=mime, body=bytes(body)),
    )
    if task:
        from .main import Action, update

        update(
            task, Action(action="Review", note="Evidence uploaded · " + filename), ctx
        )
    return {"id": uid}


@router.post("/documents/{cid}")
async def upload(
    cid: UUID,
    filename: Name,
    request: Request,
    task: UUID | None = None,
    ctx=Depends(session),
):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 16 * 1024 * 1024:
            raise HTTPException(413, "File exceeds 16 MiB")
        body.extend(chunk)
    return await run_in_threadpool(store_document, ctx, cid, task, filename, body)


@router.get("/documents/{doc}")
def download(doc: UUID, ctx=Depends(session)):
    row = query(
        ctx[0], "select filename,content from documents where id=:id", id=doc
    ).first()
    if not row:
        raise HTTPException(404)
    return Response(
        bytes(row.content),
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": "attachment; filename*=UTF-8''"
            + quote(row.filename),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


if demo:
    import hashlib
    import secrets

    class Join(BaseModel):
        email: EmailStr
        code: Name
        name: Name

    @app.post("/api/v1/auth/demo-join")
    def join(data: Join):
        with engine.begin() as db:
            token = "member-" + secrets.token_urlsafe()
            uid = db.scalar(
                text("select accept_invite(:digest,:email,:token)"),
                dict(
                    digest=hashlib.sha256(data.code.encode()).hexdigest(),
                    email=data.email,
                    token=token,
                ),
            )
            if not uid:
                raise HTTPException(403, "Invalid or expired invitation")
            db.execute(
                text("update users set display_name=:name where id=:id"),
                dict(name=data.name, id=uid),
            )
            code = db.scalar(
                text("insert into demo_access(account) values(:id) returning code"),
                dict(id=uid),
            )
            return {"code": code}


class Brand(BaseModel):
    brand_name: Name | None = None
    accent: Literal["Indigo", "Forest", "Ocean", "Berry"] | None = None
    logo: str | None = Field(default=None, max_length=140000)


@router.post("/branding")
def branding(data: Brand, ctx=Depends(session)):
    import base64

    db, u = ctx
    require(u, "admin")
    if data.logo:
        try:
            body = base64.b64decode(data.logo, validate=True)
            file_type("logo.png", body)
            if len(body) > 102400 or not all(
                0 < int.from_bytes(body[i : i + 4], "big") <= 2048 for i in (16, 20)
            ):
                raise ValueError()
        except (ValueError, HTTPException) as exc:
            raise HTTPException(
                422, "Choose a PNG up to 100 KiB and 2048 pixels per side"
            ) from exc
    db.execute(
        text(
            "update agencies set brand_name=:brand_name,accent=:accent,logo=:logo where id=:id"
        ),
        dict(id=u.agency, **data.model_dump()),
    )
    return {"saved": True}
