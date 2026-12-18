"""Membership policy shared by API reads, mutations and manual reconciliation."""

import json
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints
from sqlalchemy import text

Feature = Literal[
    "copilot", "automations", "reports", "tours", "conversations", "campaigns", "bulk"
]
Service = Literal["leads", "enrollments", "tours", "conversations", "campaigns"]
Label = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)
]


class Plan(BaseModel):
    name: Label
    features: list[Feature]
    id: UUID | None = None


class Subscription(BaseModel):
    tier: Label
    status: Literal["active", "cancelled", "trialing", "expired", "suspended"]
    paid_until: AwareDatetime | None = None
    billing: Literal["monthly", "quarterly", "annual", "manual"] = "monthly"
    grace_days: int = Field(default=0, ge=0, le=90)
    export_days: int = Field(default=0, ge=0, le=365)
    overrides: dict[Feature, bool] = {}
    agreement: list[Service] = []
    external_id: Label | None = None
    reconcile: bool = False
    updated: AwareDatetime | None = None


class SkoolAdapter:
    """Accept only a manual review until a verified provider feed is available."""

    @staticmethod
    def reconcile(data: Subscription):
        if data.reconcile and not data.external_id:
            raise HTTPException(
                422, "Enter the external member ID before confirming a manual review"
            )
        return "manually reviewed" if data.reconcile else "manual"


def evaluate(s, now=None):
    now = now or datetime.now(timezone.utc)
    end = s["paid_until"]
    state = s["status"]
    grace_end = end + timedelta(days=s["grace_days"]) if end else None
    if state not in ("suspended", "expired") and end and now >= end:
        state = "grace" if now < grace_end else "expired"
    allowed = state not in ("suspended", "expired")
    export_end = (
        (end if s["status"] == "expired" else (grace_end or end))
        + timedelta(days=s["export_days"])
        if end
        else None
    )
    features = set(s["features"])
    for key, value in s["overrides"].items():
        if value:
            features.add(key)
        else:
            features.discard(key)
    return dict(
        effective=state,
        active=allowed,
        access_until=grace_end if state not in ("expired", "suspended") else None,
        export_until=export_end
        if state == "expired" and export_end and now < export_end
        else None,
        enabled=sorted(features) if allowed else [],
    )


def rows(db, cid=None):
    sql = """select s.*,c.name,c.tier,c.services,c.partner,c.independent_features,p.features from client_subscriptions s
 join centres c on c.id=s.centre and c.agency=s.agency
 join subscription_plans p on p.name=c.tier and p.agency=c.agency"""
    if cid:
        sql += " where s.centre=:cid"
    for s in db.execute(text(sql + " order by c.name"), dict(cid=cid)).mappings():
        if s["partner"] is None and s["independent_features"] is not None:
            s = dict(
                s,
                status="active",
                paid_until=None,
                overrides={},
                agreement=[],
                features=s["independent_features"],
                external_id=None,
                billing="independent",
            )
        yield {**s, **evaluate(s)}


def access(db, cid):
    result = next(rows(db, cid), None)
    if not result:
        raise HTTPException(403, "Membership unavailable")
    return result


def check(db, cid, feature=None, delegated=None):
    m = access(db, cid)
    if not m["active"]:
        raise HTTPException(403, "Membership inactive")
    if feature and feature not in m["enabled"]:
        raise HTTPException(403, "Feature unavailable on this plan")
    if delegated and delegated not in m["agreement"]:
        raise HTTPException(403, "Service is outside the agency agreement")
    return m


def available(ctx):
    db, u = ctx
    if u.role in ("admin", "agent"):
        return ["reports", "tours", "campaigns", "bulk", "conversations"]
    return access(db, u.centre)["enabled"]


def public(m):
    return {
        k: m[k]
        for k in [
            "centre",
            "name",
            "tier",
            "effective",
            "active",
            "enabled",
            "billing",
            "paid_until",
            "access_until",
            "export_until",
            "agreement",
            "services",
        ]
    }


def routes(account):
    router = APIRouter(prefix="/api/v1", tags=["Memberships"])

    def admin(ctx=Depends(account, scope="function")):
        if ctx[1].role != "admin":
            raise HTTPException(403, "Agency administrator required")
        return ctx

    @router.get("/memberships")
    def memberships(ctx=Depends(account, scope="function")):
        db, u = ctx
        if u.role != "admin":
            if not u.centre:
                raise HTTPException(403)
            return {
                "subscriptions": [public(access(db, u.centre))],
                "plans": [],
                "history": [],
            }
        return dict(
            subscriptions=list(rows(db)),
            plans=[
                dict(p)
                for p in db.execute(
                    text("select * from subscription_plans order by name")
                ).mappings()
            ],
            history=[
                dict(h)
                for h in db.execute(
                    text(
                        "select * from membership_history order by created desc limit 200"
                    )
                ).mappings()
            ],
        )

    @router.post("/plans")
    def plans(data: Plan, ctx=Depends(admin)):
        db, u = ctx
        params = dict(
            a=u.agency, name=data.name, features=sorted(set(data.features)), id=data.id
        )
        sql = "insert into subscription_plans(agency,name,features) values(:a,:name,:features) returning id"
        if data.id:
            sql = "update subscription_plans set name=:name,features=:features,updated=clock_timestamp() where id=:id and agency=:a returning id"
        uid = db.scalar(text(sql), params)
        if not uid:
            raise HTTPException(404, "Unknown plan")
        return {"id": uid}

    @router.post("/memberships/{cid}")
    def update(cid: UUID, data: Subscription, ctx=Depends(admin)):
        db, u = ctx
        if not db.scalar(
            text("select id from centres where id=:c and agency=:a for update"),
            dict(c=cid, a=u.agency),
        ):
            raise HTTPException(404)
        previous = access(db, cid)
        if data.updated and data.updated != previous["updated"]:
            raise HTTPException(409, "Membership changed. Reload before editing.")
        if data.status in ("trialing", "expired", "cancelled") and not data.paid_until:
            raise HTTPException(422, "Choose an access end date")
        if (
            data.status == "expired"
            and data.paid_until
            and data.paid_until > datetime.now(timezone.utc)
        ):
            raise HTTPException(422, "Expired access requires a past date")
        sync = SkoolAdapter.reconcile(data)
        if previous["tier"] != data.tier:
            db.execute(
                text("update centres set tier=:tier where id=:id"),
                dict(tier=data.tier, id=cid),
            )
        db.execute(
            text("""update client_subscriptions set status=:status,paid_until=:paid_until,grace_days=:grace_days,
  export_days=:export_days,billing=:billing,external_id=:external_id,overrides=cast(:changes as jsonb),agreement=:agreement,
  sync_status=:sync,reconciled_at=case when :reconcile then now() else null end,updated=clock_timestamp()
  where centre=:cid and agency=:a"""),
            dict(
                **data.model_dump(),
                cid=cid,
                a=u.agency,
                changes=json.dumps(data.overrides),
                sync=sync,
            ),
        )
        return public(access(db, cid))

    @router.get("/memberships/export/archive")
    def export(ctx=Depends(account, scope="function")):
        db, u = ctx
        if u.role != "owner" or not access(db, u.centre)["export_until"]:
            raise HTTPException(403, "No active export window")
        return {
            table: [
                dict(row)
                for row in db.execute(
                    text(f"select * from {table} where centre=:c"), dict(c=u.centre)
                ).mappings()
            ]
            for table in (
                "tasks",
                "events",
                "leads",
                "lead_activities",
                "messages",
                "appointments",
                "enrollments",
                "campaigns",
            )
        }

    return router
