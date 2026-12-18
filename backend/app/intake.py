"""Public demo requests, independent of account and CRM records."""

import hashlib
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import EmailStr, Field

from .locations import Zone
from .main import Name, engine, query

router = APIRouter(prefix="/api/v1")


class RequestInfo(Zone):
    id: UUID
    name: Name
    email: EmailStr
    business: Name
    role: Literal["Childcare owner or manager", "Agency", "Other"]
    size: Name
    notes: str = Field(default="", max_length=600)
    preferred: datetime
    consent: Literal[True]


@router.post("/demo-requests")
def demo_request(data: RequestInfo, request: Request):
    zone = ZoneInfo(data.zone)
    if data.preferred.tzinfo:
        raise HTTPException(422, "Use local time")
    when = data.preferred.replace(tzinfo=zone).astimezone(timezone.utc)
    if (
        when <= datetime.now(timezone.utc)
        or when.astimezone(zone).replace(tzinfo=None) != data.preferred
    ):
        raise HTTPException(422, "Choose a valid future time")
    source = hashlib.sha256(
        (request.client.host if request.client else "proxy").encode()
    ).hexdigest()
    with engine.begin() as db:
        query(db, "select pg_advisory_xact_lock(hashtext(:s))", s=source)
        if (
            query(
                db,
                "select count(*) n from demo_requests where source_hash=:s and created>now()-interval '10 minutes'",
                s=source,
            )
            .one()
            .n
            >= 30
        ):
            raise HTTPException(429, "Please retry later")
        query(
            db,
            """insert into demo_requests(id,details,preferred,source_hash) values(:id,cast(:d as jsonb),:t,:s)
        on conflict do nothing""",
            id=data.id,
            d=data.model_dump_json(),
            t=when,
            s=source,
        )
    return {"received": True}
