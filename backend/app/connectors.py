"""Signed inbound events and local credential custody. No vendor network calls."""

import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path
from typing import Literal
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, ValidationError
from sqlalchemy import text

from . import automation, membership
from .main import Name, demo, engine, query, require, session

router = APIRouter(prefix="/api/v1", tags=["Automations and integrations"])
Provider = Literal[
    "Lead webhook",
    "Meta Lead Ads",
    "Google Ads",
    "GoHighLevel",
    "Resend",
    "Twilio",
    "Skool",
]
Kind = Literal["inquiry", "stale", "tour", "target"]


def vault():
    key = os.getenv("INTEGRATION_KEY")
    if not key and demo:
        path = Path(
            os.getenv(
                "DEMO_VAULT_PATH",
                str(Path(__file__).resolve().parents[1] / ".env.demo-vault"),
            )
        )
        if not path.exists():
            try:
                with open(
                    path, "xb", opener=lambda p, flags: os.open(p, flags, 0o600)
                ) as f:
                    f.write(Fernet.generate_key())
            except FileExistsError:
                pass
        key = path.read_text().strip()
    if not key:
        raise HTTPException(503, "Configure the integration encryption key")
    try:
        return Fernet(key)
    except ValueError as exc:
        raise HTTPException(503, "Invalid integration encryption key") from exc


def seal(key, scope, secret):
    return key.encrypt(json.dumps([str(scope), secret]).encode())


def unseal(key, scope, blob):
    tag, secret = json.loads(key.decrypt(bytes(blob)))
    if tag != str(scope):
        raise InvalidToken
    return secret


def admin(ctx=Depends(session)):
    require(ctx[1], "admin")
    return ctx


def permitted(db, cid, kind):
    if not db.scalar(text("select id from centres where id=:c"), dict(c=cid)):
        raise HTTPException(404)
    reason = automation.allowed(membership.access(db, cid), kind)
    if reason:
        raise HTTPException(403, reason)


class Rule(BaseModel):
    enabled: bool
    title: Name
    priority: Literal["High", "Normal", "Urgent"]
    wait_hours: int = Field(default=24, ge=1, le=720)
    due_days: int = Field(default=0, ge=0, le=30)


@router.get("/automations")
def rules(ctx=Depends(admin)):
    db, u = ctx
    subs = {s["centre"]: s for s in membership.rows(db)}
    return dict(
        rules=[
            {**r, "blocked": automation.allowed(subs[r.centre], r.kind)}
            for r in query(db, "select * from automation_rules order by kind")
        ],
        runs=[
            dict(r)
            for r in query(
                db,
                "select id,centre,kind,state,attempts,next_try,result,task,created,updated from automation_runs order by updated desc limit 200",
            )
        ],
        heartbeat=db.scalar(
            text("select checked from worker_health where name='automations'")
        ),
    )


@router.post("/automations/retry/{rid}")
def retry(rid: UUID, ctx=Depends(admin)):
    db, u = ctx
    run = query(
        db,
        "select * from automation_runs where id=:id and state='Failed' for update",
        id=rid,
    ).first()
    if not run:
        raise HTTPException(404, "No failed operation found")
    permitted(db, run.centre, run.kind)
    db.execute(
        text(
            "update automation_runs set state='Pending',next_try=now(),attempts=0,updated=now(),result='Manual retry requested' where id=:id"
        ),
        dict(id=rid),
    )
    return {"queued": True}


@router.post("/automations/{cid}/{kind}")
def save_rule(cid: UUID, kind: Kind, data: Rule, ctx=Depends(admin)):
    db, u = ctx
    if data.enabled:
        permitted(db, cid, kind)
    row = query(
        db,
        """update automation_rules set title=:title,enabled=:enabled,priority=:priority,due_days=:due_days,
 wait_hours=:wait_hours,updated=now() where centre=:cid and kind=:kind returning id""",
        cid=cid,
        kind=kind,
        **data.model_dump(),
    ).first()
    if not row:
        raise HTTPException(404)
    if not data.enabled:
        db.execute(
            text("""update automation_runs set state='Skipped',updated=now(),result='Rule disabled'
  where centre=:cid and kind=:kind and state in ('Pending','Retrying')"""),
            dict(cid=cid, kind=kind),
        )
    return dict(row)


def log(db, row, action, actor=None):
    db.execute(
        text(
            "insert into integration_activity(agency,centre,provider,action,actor) values(:a,:c,:p,:msg,:actor)"
        ),
        dict(a=row.agency, c=row.centre, p=row.provider, msg=action, actor=actor),
    )


@router.get("/integrations")
def connections(ctx=Depends(admin)):
    db, u = ctx
    items = []
    for r in query(db, "select * from integrations order by updated desc"):
        state = "Disconnected"
        if r.secret:
            try:
                unseal(vault(), r.id, r.secret)
                state = (
                    "Credential stored · unverified"
                    if r.provider != "Lead webhook"
                    else (
                        "Signature verified" if r.verified else "Awaiting signed event"
                    )
                )
            except (InvalidToken, HTTPException):
                state = "Key unavailable"
        items.append(
            dict(
                id=r.id,
                centre=r.centre,
                provider=r.provider,
                status=state,
                verified=r.verified,
                updated=r.updated,
            )
        )
    return dict(
        items=items,
        activity=[
            dict(r)
            for r in query(
                db,
                "select id,centre,provider,action,created from integration_activity order by created desc limit 150",
            )
        ],
        demo=demo,
        blocked={
            str(s["centre"]): automation.allowed(s, "webhook")
            for s in membership.rows(db)
        },
    )


class Config(BaseModel):
    centre: UUID
    provider: Provider
    action: Literal["configure", "disconnect"]
    credential: SecretStr | None = Field(default=None, max_length=8192)


@router.post("/integrations")
def configure(data: Config, ctx=Depends(admin)):
    db, u = ctx
    if not db.scalar(text("select id from centres where id=:id"), dict(id=data.centre)):
        raise HTTPException(404)
    native = data.provider == "Lead webhook"
    args = dict(a=u.agency, c=data.centre, p=data.provider)
    if data.action == "disconnect":
        row = query(
            db,
            """update integrations set secret=null,generation=generation+1,verified=null,updated=now()
  where centre=:c and provider=:p returning *""",
            **args,
        ).first()
        if not row:
            raise HTTPException(404)
        log(db, row, "Disconnected", u.id)
        return {"disconnected": True}
    if native:
        permitted(db, data.centre, "webhook")
    if not native and (
        demo or not data.credential or not data.credential.get_secret_value().strip()
    ):
        raise HTTPException(
            422, "Provider credentials require non-demo mode and a token"
        )
    row = query(
        db,
        """insert into integrations(agency,centre,provider) values(:a,:c,:p)
 on conflict(centre,provider) do update set updated=now(),verified=null,generation=integrations.generation+1 returning *""",
        **args,
    ).one()
    secret = (
        secrets.token_urlsafe(32)
        if native
        else data.credential.get_secret_value()
        if data.credential
        else ""
    )
    db.execute(
        text("update integrations set secret=:key where id=:id"),
        dict(key=seal(vault(), row.id, secret), id=row.id),
    )
    log(
        db,
        row,
        "Signing key issued" if native else "Credential encrypted · not verified",
        u.id,
    )
    return JSONResponse(
        {"id": str(row.id), "signing_key": secret if native else None},
        headers={"Cache-Control": "no-store"},
    )


class Attribution(BaseModel):
    model_config = ConfigDict(extra="forbid")
    platform: Literal["Meta Ads", "Google Ads"]
    account_id: str = Field(pattern=r"^[0-9]{1,32}$")
    external_id: str = Field(pattern=r"^[0-9]{1,32}$")


def resolve_campaign(db, row, ad):
    if not ad:
        return None
    plan = membership.access(db, row.centre)
    if not plan["active"] or "campaigns" not in plan["enabled"]:
        return None
    return db.scalar(
        text("""select id from campaigns where centre=:c and agency=:a
        and platform=:platform and account_id=:account_id and external_id=:external_id"""),
        dict(c=row.centre, a=row.agency, **ad.model_dump()),
    )


class Inquiry(BaseModel):
    attribution: Attribution | None = None
    model_config = ConfigDict(extra="forbid")
    name: Name
    email: EmailStr
    source: Name = "Signed webhook"
    phone: Name | None = None
    age_range: Name | None = None
    program: Name | None = None


def receive(connector, raw, stamp, signature, event):
    with engine.begin() as db:
        row = query(
            db,
            "select * from integrations where id=:id and provider='Lead webhook' and secret is not null for update",
            id=connector,
        ).first()
        if not row:
            raise HTTPException(404)
        key = vault()
        try:
            secret = unseal(key, connector, row.secret)
        except InvalidToken as exc:
            raise HTTPException(503, "Signing key unavailable") from exc
        sign = hmac.new(
            secret.encode(),
            stamp.encode() + b"." + str(event).encode() + b"." + raw,
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sign.encode(), signature.encode()):
            raise HTTPException(401, "Signature rejected")
        permitted(db, row.centre, "webhook")
        try:
            lead = Inquiry.model_validate_json(raw)
        except ValidationError as exc:
            raise HTTPException(
                422, "Expected a parent name, email and optional source"
            ) from exc
        if lead.attribution and not resolve_campaign(db, row, lead.attribution):
            raise HTTPException(422, "Campaign mapping unavailable for this centre")
        source = str(event)
        queued = db.scalar(
            text("""insert into automation_runs(agency,centre,kind,source,connector,generation,payload)
    values(:a,:c,'webhook',:s,:id,:g,:payload) on conflict do nothing returning id"""),
            dict(
                a=row.agency,
                c=row.centre,
                s=source,
                id=row.id,
                g=row.generation,
                payload=seal(key, str(connector) + source, lead.model_dump()),
            ),
        )
        db.execute(
            text("update integrations set verified=now(),updated=now() where id=:id"),
            dict(id=row.id),
        )
        log(db, row, "Signed event queued" if queued else "Duplicate event ignored")
        return {"queued": bool(queued)}


@router.post("/webhooks/lead/{connector}", status_code=202)
async def webhook(connector: UUID, request: Request):
    stamp = request.headers.get("x-carescale-timestamp") or request.headers.get(
        "x-levels-timestamp", ""
    )
    signature = request.headers.get("x-carescale-signature") or request.headers.get(
        "x-levels-signature", ""
    )
    try:
        event = UUID(
            request.headers.get("x-carescale-event")
            or request.headers.get("x-levels-event", "")
        )
    except ValueError as exc:
        raise HTTPException(400, "Event UUID required") from exc
    if (
        not stamp.isascii()
        or not stamp.isdigit()
        or len(stamp) > 11
        or abs(time.time() - int(stamp)) > 300
    ):
        raise HTTPException(401, "Timestamp rejected")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 16384:
            raise HTTPException(413)
        raw.extend(chunk)
    return await run_in_threadpool(
        receive, connector, bytes(raw), stamp, signature, event
    )


def import_event(db, run):
    row = query(
        db,
        "select * from integrations where id=:id and centre=:c and agency=:a for update",
        id=run.connector,
        c=run.centre,
        a=run.agency,
    ).one()
    if not row.secret or row.generation != run.generation:
        return "Skipped", "Connection revoked or rotated", None
    data = Inquiry.model_validate(
        unseal(vault(), str(row.id) + run.source, run.payload)
    )
    campaign = resolve_campaign(db, row, data.attribution)
    if data.attribution and not campaign:
        return "Skipped", "Campaign mapping no longer available", None
    lid = db.scalar(
        text("""insert into leads(agency,centre,name,email,source,stage,phone,age_range,program,campaign)
 values(:a,:c,:name,:email,:source,'New lead',:phone,:age_range,:program,:campaign) on conflict(centre,email) do nothing returning id"""),
        dict(
            a=row.agency,
            c=row.centre,
            name=data.name,
            email=data.email.lower(),
            source=data.source,
            phone=data.phone,
            age_range=data.age_range,
            program=data.program,
            campaign=campaign,
        ),
    )
    if lid:
        db.execute(
            text(
                "insert into lead_activities(agency,centre,lead,detail) values(:a,:c,:id,'Signed inquiry received')"
            ),
            dict(a=row.agency, c=row.centre, id=lid),
        )
    result = "Parent lead imported" if lid else "Existing parent email ignored"
    log(db, row, result)
    return "Completed" if lid else "Skipped", result, None
