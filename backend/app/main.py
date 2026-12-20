import asyncio
import hashlib
import json
import os
import secrets
from contextlib import contextmanager
from typing import Annotated, Literal
from uuid import UUID

import jwt
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, EmailStr, Field, HttpUrl, StringConstraints
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from . import membership
from .dispatch import configured
from .plans import assign

engine = create_engine(os.environ["DATABASE_URL"])
app = FastAPI(
    title="CareScale",
    description="Helping childcare businesses grow. Organisation-scoped childcare operations, enrolment and marketing.",
)
demo = os.getenv("DEMO") == "1"
issuer = os.getenv("CLERK_ISSUER", "").rstrip("/")
if demo and (issuer or os.getenv("APP_ENV") == "production"):
    raise RuntimeError("Demo authentication cannot run with Clerk or in production")
keys = jwt.PyJWKClient(issuer + "/.well-known/jwks.json") if issuer else None
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)
]


def query(db, sql, **params):
    return db.execute(text(sql), params).mappings()


def identify(
    authorization: str = Header(""),
    location: UUID | None = Header(None, alias="X-CareScale-Location"),
):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in again")
    token = authorization.removeprefix("Bearer ")
    if demo and (
        token in ("admin", "other") or token.startswith(("owner-", "member-"))
    ):
        return token, None, location
    if keys and token:
        try:
            claims = jwt.decode(
                token,
                keys.get_signing_key_from_jwt(token).key,
                algorithms=["RS256"],
                issuer=issuer,
                options={"require": ["sub", "exp", "azp", "nbf"]},
            )
            origin = os.getenv("WEB_ORIGIN")
            if origin and claims["azp"] == origin and claims.get("sts") != "pending":
                return claims["sub"], claims.get("verified_email"), location
        except jwt.PyJWTError:
            pass
    raise HTTPException(401, "Sign in again")


def account(subject=Depends(identify)):
    with engine.begin() as db:
        db.execute(text("set local role levels_api"))

        def bind(key, value):
            query(
                db,
                "select set_config(:key,:value,true)",
                key="app." + key,
                value=str(value or ""),
            )

        location = subject[2] if len(subject) > 2 else None
        subject = subject[0]
        bind("subject", subject)
        user = query(db, "select * from users where subject=:s", s=subject).first()
        if not user:
            raise HTTPException(403, "Invitation required")
        if user.disabled:
            raise HTTPException(403, "Your workspace access is suspended")
        bind("agency", user.agency)
        bind("uid", user.id)
        if location and user.centre != location:
            target = query(
                db,
                "select account_subject from location_memberships() where location_id=:id union all select account_subject from partner_locations() where location_id=:id",
                id=location,
            ).first()
            if not target:
                raise HTTPException(403, "Location unavailable")
            bind("subject", target.account_subject)
            user = query(
                db,
                "select * from users where subject=:s and not disabled",
                s=target.account_subject,
            ).one()
            bind("uid", user.id)
        bind("agency", user.agency)
        bind("centre", user.centre)
        if (
            user.centre
            and not query(db, "select location_access(:c) ok", c=user.centre).one().ok
        ):
            raise HTTPException(403, "Location access withdrawn")
        yield db, user


app.include_router(membership.routes(account))


def session(ctx=Depends(account, scope="function")):
    db, u = ctx
    if u.role in ("owner", "staff"):
        membership.check(db, u.centre)
    return ctx


def require(user, *roles):
    if user.role not in roles:
        raise HTTPException(403, "Insufficient permissions")


@app.exception_handler(IntegrityError)
def conflict(request, exc):
    return JSONResponse({"detail": "Duplicate or invalid record"}, 409)


@app.get("/health")
def health():
    with engine.connect() as db:
        return {"database": db.scalar(text("select 1")) == 1}


@app.get("/api/v1/centres")
def dashboard(ctx=Depends(session)):
    db, u = ctx
    business_name = query(
        db,
        "select o.name from organisations o join centres c on c.organisation=o.id where c.id=:id and c.partner is null",
        id=u.centre,
    ).first()
    return dict(
        user_id=u.id,
        partner_locations=[
            dict(r)
            for r in query(
                db, "select location_id,location_name from partner_locations()"
            )
        ]
        if u.role == "admin"
        else [],
        representative=u.role == "agent" and u.principal is not None,
        role=u.role,
        agency=business_name.name
        if business_name
        else query(db, "select coalesce(partner_name(),name) name from agencies")
        .one()
        .name,
        centres=[dict(c) for c in query(db, "select * from centres order by name")],
    )


class Centre(BaseModel):
    template: UUID | None = None
    name: Name
    owner_name: Name
    capacity: int = Field(gt=0, le=100000)
    enrolled: int = Field(ge=0, le=100000)
    target: int = Field(ge=0, le=100000)
    tier: Name


class NewCentre(Centre):
    profile: dict[str, str | None] | None = None


@app.post("/api/v1/centres")
def create(data: NewCentre, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    if data.enrolled > data.capacity:
        raise HTTPException(422, "Enrollment exceeds capacity")
    from .locations import Location

    profile = None
    if data.profile is not None:
        try:
            profile = Location.model_validate(data.profile)
        except ValueError as exc:
            raise HTTPException(
                422, "Check the centre address, phone and local preferences."
            ) from exc
    row = query(
        db,
        """insert into centres(agency,name,owner_name,capacity,enrolled,target,tier,zone,location)
        values(:a,:name,:owner_name,:capacity,:enrolled,:target,:tier,:zone,cast(:location as jsonb)) returning id""",
        a=u.agency,
        zone=profile.zone if profile else "UTC",
        location=profile.model_dump_json(exclude={"capacity", "zone"})
        if profile
        else "{}",
        **data.model_dump(exclude={"profile"}),
    ).one()
    assign(db, u.agency, row.id, data.template)
    if demo:
        db.execute(text("reset role"))
        db.execute(
            text(
                "insert into users(subject,agency,centre,role) values(:s,:a,:c,'owner')"
            ),
            dict(s="owner-" + str(row.id), a=u.agency, c=row.id),
        )
        db.execute(
            text(
                "insert into demo_access(account) select id from users where subject=:s"
            ),
            dict(s="owner-" + str(row.id)),
        )
    return dict(row)


class Invite(BaseModel):
    centre: UUID
    email: EmailStr
    role: Literal["owner", "agent", "staff"]


@app.post("/api/v1/users/invite")
def invite(data: Invite, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    if u.role == "owner" and data.role != "staff":
        raise HTTPException(403)
    if not query(db, "select id from centres where id=:cid", cid=data.centre).first():
        raise HTTPException(403)
    membership.check(db, data.centre)
    code = secrets.token_urlsafe()
    db.execute(
        text(
            "insert into invitations(agency,centre,email,role,digest,issued_by) values(:a,:centre,:email,:role,:digest,:issuer)"
        ),
        dict(
            a=u.agency,
            **data.model_dump(),
            digest=hashlib.sha256(code.encode()).hexdigest(),
            issuer=u.id,
        ),
    )
    return {"code": code}


class Claim(BaseModel):
    code: Name


@app.post("/api/v1/users/accept")
def accept(data: Claim, identity=Depends(identify)):
    subject, email = identity[:2]
    if not isinstance(email, str) or not email:
        raise HTTPException(403, "Verified email required")
    with engine.begin() as db:
        db.execute(text("set local role levels_api"))
        uid = db.scalar(
            text("select accept_invite(:d,:e,:s)"),
            dict(d=hashlib.sha256(data.code.encode()).hexdigest(), e=email, s=subject),
        )
        if not uid:
            raise HTTPException(403, "Invitation invalid or expired")
        return {"id": uid}


@app.get("/api/v1/tasks")
def tasks(ctx=Depends(session)):
    db, u = ctx
    return dict(
        roster=[dict(row) for row in query(db, "select * from roster() order by name")],
        tasks=[
            dict(t)
            for t in query(
                db,
                "select *,due<current_date and status in ('Open','Rejected') as overdue from tasks order by due,title",
            )
        ],
        templates=[dict(t) for t in query(db, "select * from templates order by name")]
        if u.role == "admin"
        else [],
        events=[
            dict(t) for t in query(db, "select * from events order by created desc")
        ],
    )


class Template(BaseModel):
    name: Name
    steps: list[Name] = Field(min_length=1, max_length=50)


@app.post("/api/v1/task-templates")
def save(data: Template, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    return dict(
        query(
            db,
            "insert into templates(agency,name,steps) values(:a,:name,:steps) on conflict(agency,name) do update set steps=excluded.steps returning id",
            a=u.agency,
            **data.model_dump(),
        ).one()
    )


class Batch(BaseModel):
    centres: list[UUID] = Field(min_length=1, max_length=100)
    template: UUID


@app.post("/api/v1/tasks")
def batch(data: Batch, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "agent")
    for cid in set(data.centres):
        if not query(db, "select id from centres where id=:c", c=cid).first():
            raise HTTPException(404)
        membership.check(db, cid)
        assign(db, u.agency, cid, data.template, onboarding=False)
    return {"assigned": len(set(data.centres))}


class Action(BaseModel):
    action: Literal["Review", "Rejected", "Completed"]
    note: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)
    ]


@app.post("/api/v1/tasks/{tid}")
def update(tid: UUID, data: Action, ctx=Depends(session)):
    db, u = ctx
    submit = data.action == "Review"
    if submit:
        require(u, "owner", "staff")
    else:
        require(u, "admin", "agent")
    t = query(db, "select * from tasks where id=:tid for update", tid=tid).first()
    if not t:
        raise HTTPException(404)
    membership.check(db, t.centre)
    if submit and t.assignee and t.assignee != u.id:
        raise HTTPException(403, "Assigned to another member")
    if t.status not in (["Open", "Rejected"] if submit else ["Review"]):
        raise HTTPException(409, "Task has changed. Refresh and retry.")
    db.execute(
        text("update tasks set status=:s where id=:id"), dict(s=data.action, id=tid)
    )
    db.execute(
        text(
            "insert into events(agency,centre,task,actor,action,note) values(:a,:c,:t,:actor,:action,:note)"
        ),
        dict(a=u.agency, c=t.centre, t=tid, actor=u.id, **data.model_dump()),
    )
    if data.action == "Completed":
        from .operations import repeat

        repeat(db, tid)
    return {"status": data.action}


@app.post("/api/v1/centres/{cid}")
def edit(cid: UUID, data: Centre, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    if data.enrolled > data.capacity:
        raise HTTPException(422, "Enrollment exceeds capacity")
    previous = query(
        db, "select enrolled,services from centres where id=:id for update", id=cid
    ).first()
    if not previous:
        raise HTTPException(404, "Centre unavailable")
    if data.enrolled != previous.enrolled:
        membership.check(db, cid, delegated="enrollments")
        if "enrollments" not in previous.services:
            raise HTTPException(
                403, "The owner has not delegated enrollment management"
            )
        if query(
            db, "select id from enrollments where centre=:id limit 1", id=cid
        ).first():
            raise HTTPException(
                409,
                "Tracked enrollment changed. Refresh and use the enrollment register.",
            )
    updated = query(
        db,
        """update centres set name=:name,owner_name=:owner_name,capacity=:capacity,
 enrolled=:enrolled,target=:target,tier=:tier where id=:cid and agency=:agency returning id""",
        cid=cid,
        agency=u.agency,
        **data.model_dump(),
    ).first()
    if not updated:
        raise HTTPException(404, "Centre unavailable")
    return dict(updated)


if demo:

    @app.post("/api/v1/auth/demo-owner")
    def owner_signin(data: Claim):
        with engine.begin() as db:
            subject = db.scalar(
                text("""select u.subject from demo_access d join users u on d.account=u.id
                where d.code=:code and not u.disabled and (u.subject like 'member-%' or u.subject='owner-'||u.centre::text)"""),
                dict(code=data.code.lower()),
            )
            if not subject:
                raise HTTPException(401, "Invalid owner code")
            return JSONResponse(
                {"token": subject}, headers={"Cache-Control": "no-store"}
            )

    @app.get("/api/v1/auth/demo-owner/{cid}")
    def owner_code(cid: UUID, ctx=Depends(session)):
        db, u = ctx
        require(u, "admin")
        if not query(db, "select id from centres where id=:c", c=cid).first():
            raise HTTPException(404)
        db.execute(text("reset role"))
        code = db.scalar(
            text("""select d.code from demo_access d join users u on d.account=u.id
            where u.agency=:a and u.centre=:c and u.subject='owner-'||u.centre::text"""),
            dict(a=u.agency, c=cid),
        )
        if not code:
            raise HTTPException(404)
        return JSONResponse({"code": code}, headers={"Cache-Control": "no-store"})


Category = Literal[
    "Assigned",
    "Submitted",
    "Approved",
    "Changes requested",
    "Overdue",
    "Enrollment",
    "Membership",
    "Parent inquiry",
    "Follow-up",
    "Integration failure",
    "Enrollment target",
    "Conversation",
    "Campaign",
    "Tour",
]


class Preferences(BaseModel):
    name: Name
    appearance: Literal["light", "dark", "system"]
    muted: list[Category]
    email: bool = False


@app.get("/api/v1/me")
def profile(ctx=Depends(account, scope="function")):
    db, u = ctx
    a = query(db, "select * from agencies").one()
    centre = query(db, "select * from centres where id=:c", c=u.centre).first()
    independent = bool(centre and not centre.partner)
    return dict(
        name=u.display_name
        or (centre.owner_name if centre and u.role == "owner" else u.role.title()),
        appearance=u.appearance,
        muted=u.muted,
        email=bool(u.mail_to),
        mail_available=configured(),
        community=None if independent else a.community,
        upgrade=None if independent else a.upgrade_url,
        role=u.role,
        enabled=membership.available(ctx),
        brand_name=None if independent else a.brand_name,
        logo=None if independent else a.logo,
        accent=None if independent else a.accent,
        reports="reports" in membership.available(ctx),
        active=not centre
        or u.role == "agent"
        or membership.access(db, u.centre)["active"],
    )


@app.post("/api/v1/me")
def preferences(data: Preferences, ctx=Depends(session), identity=Depends(identify)):
    db, u = ctx
    if data.email and (not configured() or not isinstance(identity[1], str)):
        raise HTTPException(422, "Email requires SMTP and a verified address")
    db.execute(
        text(
            "update users set display_name=:name,appearance=:appearance,muted=:muted,mail_to=:address where id=:id"
        ),
        dict(**data.model_dump(), id=u.id, address=identity[1] if data.email else None),
    )
    return {"saved": True}


class AgencySettings(BaseModel):
    community: HttpUrl | None = None
    upgrade: HttpUrl | None = None


@app.post("/api/v1/settings")
def settings(data: AgencySettings, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    for url in (data.community, data.upgrade):
        if url and (
            url.scheme != "https"
            or url.host not in ("www.skool.com", "skool.com")
            or url.username
        ):
            raise HTTPException(422, "Use a secure Skool URL")
    db.execute(
        text(
            "update agencies set community=:community,upgrade_url=:upgrade where id=:id"
        ),
        dict(**data.model_dump(mode="json"), id=u.agency),
    )
    return {"saved": True}


@app.get("/api/v1/reports")
def reports(ctx=Depends(session)):
    if not profile(ctx)["reports"]:
        raise HTTPException(403, "Reports are unavailable on this membership")
    db, u = ctx
    return [
        dict(row)
        for row in query(
            db,
            """select c.id,c.name,count(t.id) as total,
 count(*) filter(where t.status='Completed') as completed,
 count(*) filter(where t.status='Review') as awaiting,
 count(*) filter(where t.status in ('Rejected','Open') and t.due<current_date) as overdue
 from centres c left join tasks t on t.centre=c.id group by c.id order by c.name""",
        )
    ]


@app.get("/api/v1/notifications")
def inbox(ctx=Depends(session)):
    db, u = ctx
    return [
        dict(n)
        for n in query(
            db,
            "select id,category,task,parent_lead,centre,message,created,seen from notifications where recipient=:uid order by created desc,id",
            uid=u.id,
        )
    ]


class Read(BaseModel):
    id: UUID | None = None


@app.post("/api/v1/notifications/read")
def mark(data: Read, ctx=Depends(session)):
    db, u = ctx
    if (
        data.id
        and not query(
            db,
            "select id from notifications where id=:id and recipient=:uid",
            id=data.id,
            uid=u.id,
        ).first()
    ):
        raise HTTPException(404)
    db.execute(
        text(
            "update notifications set seen=now() where recipient=:uid and seen is null and (cast(:id as uuid) is null or id=:id)"
        ),
        dict(id=data.id, uid=u.id),
    )
    return {"read": True}


def version(identity):
    with contextmanager(account)(identity) as (db, u):
        row = db.execute(
            text("""select count(*),max(created),max(seen),
           (select max(created) from events),(select max(created) from tasks),
           (select md5(string_agg(c::text,'' order by id)) from centres c),
           (select md5(a::text) from agencies a),
           (select md5(u::text) from users u),
           (select max(updated) from client_subscriptions),
           (select max(updated) from subscription_plans),
           (select max(created) from documents),
           (select max(updated) from parent_threads),(select max(updated) from thread_reads),(select max(updated) from communication_settings),
           (select md5(string_agg(r::text,'' order by id)) from roster() r)
           from notifications""")
        ).one()
        return hashlib.sha256(str(tuple(row)).encode()).hexdigest()


@app.get("/api/v1/notifications/stream")
async def stream(identity=Depends(identify)):
    first = await run_in_threadpool(version, identity)

    async def updates():
        previous = None
        for i in range(15):
            try:
                current = await run_in_threadpool(version, identity) if i else first
            except HTTPException:
                yield 'data: "access-changed"\n\n'
                return
            if current != previous:
                yield "data: " + json.dumps(current) + "\n\n"
                previous = current
            else:
                yield ": keepalive\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(
        updates(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"},
    )


def mount_growth():
    from .campaign_review import router as reviews
    from .growth import router
    from .landing import router as landing
    from .locations import router as locations

    app.include_router(locations)
    from .parent_portal import router as portal

    app.include_router(portal)

    app.include_router(landing)
    app.include_router(reviews)

    app.include_router(router)


mount_growth()


def mount_operations():
    from .operations import router

    app.include_router(router)


mount_operations()


def mount_connectors():
    from .ad_reporting import router as reporting
    from .connectors import router

    app.include_router(reporting)

    app.include_router(router)


mount_connectors()


@app.exception_handler(RequestValidationError)
async def safe_validation(request, exc):
    if request.url.path.rstrip("/") == "/api/v1/parent-portal":
        return JSONResponse(
            {"detail": "Invalid invitation or application fields."}, status_code=422
        )
    if request.url.path.startswith("/api/v1/p/"):
        return JSONResponse(
            {"detail": "Invalid inquiry or page details"}, status_code=422
        )
    if request.url.path.rstrip("/") in ("/api/v1/integrations", "/api/v1/ads/accounts"):
        return JSONResponse({"detail": "Invalid connection settings"}, status_code=422)
    return await request_validation_exception_handler(request, exc)


def mount_messaging():
    from .messaging import router

    app.include_router(router)


mount_messaging()


def mount_workflows():
    from .workflows import router

    app.include_router(router)


mount_workflows()


def mount_copilot():
    from .copilot import router

    app.include_router(router)


mount_copilot()


@app.get("/api/v1/platform", tags=["CareScale administration"])
def platform(identity=Depends(identify)):
    with engine.begin() as db:
        if not query(
            db, "select 1 from platform_administrators where subject=:s", s=identity[0]
        ).first():
            raise HTTPException(403, "Platform administrator required")
        return [
            dict(row)
            for row in query(
                db,
                "select kind,count(*) organisations from organisations group by kind",
            )
        ]


def mount_intake():
    from .intake import router

    app.include_router(router)


mount_intake()


def mount_setup():
    from .setup import router

    app.include_router(router)


mount_setup()
