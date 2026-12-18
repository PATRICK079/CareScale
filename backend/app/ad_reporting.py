"""Explicit, read-only provider requests for a single mapped campaign."""

import json
import os
import re
from contextlib import contextmanager
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Literal
from uuid import UUID

import httpx
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, SecretStr, ValidationError

from . import membership
from .connectors import seal, unseal, vault
from .growth import Payload, centre
from .main import account, demo, identify, query, require, session

router = APIRouter(prefix="/api/v1/ads", tags=["Advertising reports"])
Platform = Literal["Meta Ads", "Google Ads"]


class Connection(Payload):
    centre: UUID | None = None
    platform: Platform
    account_id: str = Field(pattern=r"^[0-9]{1,32}$")
    token: SecretStr | None = Field(default=None, max_length=8192)
    manager: str | None = Field(default=None, pattern=r"^[0-9]{10}$")
    action: Literal["connect", "disconnect"]


class Pull(Payload):
    centre: UUID | None = None
    campaign: UUID
    start: date
    end: date
    confirm: Literal[True]


class Metrics(Payload):
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    spend: Decimal = Field(ge=0, max_digits=24, decimal_places=6)
    clicks: int = Field(ge=0, le=9007199254740991)
    impressions: int = Field(ge=0, le=9007199254740991)


def version(platform):
    return os.getenv(
        "META_GRAPH_VERSION" if platform == "Meta Ads" else "GOOGLE_ADS_VERSION", ""
    )


def blocked(platform):
    if demo:
        return "Live requests and credentials are disabled in demo mode."
    if os.getenv("ADS_REPORTING_ENABLED") != "1":
        return "Live reporting is disabled on this server."
    if not os.getenv("INTEGRATION_KEY"):
        return "Credential encryption is unavailable."
    if platform == "Google Ads":
        if not re.fullmatch(r"v[0-9]+", version(platform)) or not all(
            os.getenv(k)
            for k in (
                "GOOGLE_ADS_CLIENT_ID",
                "GOOGLE_ADS_CLIENT_SECRET",
                "GOOGLE_ADS_DEVELOPER_TOKEN",
            )
        ):
            return "Google Ads server configuration is incomplete."
    elif not re.fullmatch(r"v[0-9]+\.[0-9]+", version(platform)):
        return "Set the Meta Graph API version on the server."
    return None


def scope(ctx, cid, write=False):
    if write or cid is None:
        require(ctx[1], "admin")
    if cid:
        centre(ctx, cid, "campaigns" if write else None)
        membership.check(ctx[0], cid, "campaigns")


@router.get("/accounts")
def connections(centre_id: UUID | None = None, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    if centre_id:
        centre(ctx, centre_id)
    accounts = query(
        db,
        """select platform,account_id,verified,updated from ad_accounts where agency=:a
        and centre is not distinct from cast(:c as uuid) and secret is not null order by platform,account_id""",
        a=u.agency,
        c=centre_id,
    )
    reason = None
    if centre_id:
        m = membership.access(db, centre_id)
        if not m["active"] or "campaigns" not in m["enabled"]:
            reason = "Campaigns membership required."
        elif "campaigns" not in m["agreement"] or "campaigns" not in m["services"]:
            reason = "Campaign delegation and service agreement required."
    return dict(
        items=[dict(r) for r in accounts],
        blocked={p: reason or blocked(p) for p in ("Meta Ads", "Google Ads")},
    )


@router.post("/accounts")
def configure(data: Connection, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin")
    params = dict(a=u.agency, c=data.centre, p=data.platform, n=data.account_id)
    if data.action == "disconnect":
        row = query(
            db,
            """update ad_accounts set secret=null,generation=generation+1,verified=null,updated=now()
          where agency=:a and centre is not distinct from cast(:c as uuid) and platform=:p and account_id=:n returning id""",
            **params,
        ).first()
        if not row:
            raise HTTPException(404, "Account unavailable")
        return {"saved": True}
    scope(ctx, data.centre, True)
    reason = blocked(data.platform)
    if reason:
        raise HTTPException(403, reason)
    token = data.token.get_secret_value().strip() if data.token else ""
    if not token or not token.isascii() or not token.isprintable():
        raise HTTPException(422, "Supply a valid provider token")
    if data.platform == "Google Ads" and len(data.account_id) != 10:
        raise HTTPException(422, "Google customer IDs must contain ten digits")
    row = query(
        db,
        """insert into ad_accounts(agency,centre,platform,account_id) values(:a,:c,:p,:n)
        on conflict(agency,centre,platform,account_id) do update set generation=ad_accounts.generation+1,verified=null,updated=now() returning id""",
        **params,
    ).one()
    query(
        db,
        "update ad_accounts set secret=:s where id=:id",
        s=seal(vault(), row.id, dict(token=token, manager=data.manager)),
        id=row.id,
    )
    return {"saved": True}


def mapping(ctx, cid, key, write=False):
    scope(ctx, cid, write)
    table = "campaigns" if cid else "acquisition_campaigns"
    row = query(
        ctx[0],
        f"select platform,account_id,external_id from {table} where agency=:a and id=:k"
        + (" and centre=:c" if cid else "")
        + (" for update" if write else ""),
        k=key,
        c=cid,
        a=ctx[1].agency,
    ).first()
    if not row or not row.external_id:
        raise HTTPException(404, "Mapped campaign unavailable")
    return row


def credential(ctx, cid, m):
    return query(
        ctx[0],
        """select id,generation,secret from ad_accounts where agency=:a and centre is not distinct from cast(:c as uuid)
        and platform=:p and account_id=:n and secret is not null for update""",
        a=ctx[1].agency,
        c=cid,
        p=m.platform,
        n=m.account_id,
    ).first()


@router.get("/reports/{key}")
def history(key: UUID, centre_id: UUID | None = None, ctx=Depends(session)):
    m = mapping(ctx, centre_id, key)
    db, u = ctx
    reason = "Only an agency administrator can request a report."
    if u.role == "admin":
        reason = blocked(m.platform)
        if not reason:
            try:
                scope(ctx, centre_id, True)
            except HTTPException as exc:
                reason = exc.detail
            else:
                if not credential(ctx, centre_id, m):
                    reason = "Connect the mapped account first."
    rows = query(
        db,
        """select id,starts,ends,created,spend,currency,impressions,clicks,error from ad_reports
       where agency=:a and centre is not distinct from cast(:c as uuid) and coalesce(client_campaign,agency_campaign)=:k
       and platform=:p and account_id=:n and external_id=:e order by created desc limit 30""",
        a=u.agency,
        c=centre_id,
        k=key,
        p=m.platform,
        n=m.account_id,
        e=m.external_id,
    )
    return dict(blocked=reason, items=[dict(r) for r in rows])


class Rejected(Exception):
    pass


def response(r):
    if r.status_code == 429:
        raise Rejected("Provider rate limit reached")
    if r.status_code in (401, 403):
        raise Rejected("Provider authorization rejected")
    if not r.is_success:
        raise Rejected("Provider rejected the report request")
    return r.json()


def fetch(m, auth, data):
    v = version(m.platform)
    with httpx.Client(timeout=15, follow_redirects=False, trust_env=False) as client:
        if m.platform == "Meta Ads":
            result = response(
                client.get(
                    f"https://graph.facebook.com/{v}/act_{m.account_id}/insights",
                    headers={"Authorization": "Bearer " + auth["token"]},
                    params={
                        "fields": "account_id,account_currency,campaign_id,spend,clicks,impressions,date_start,date_stop",
                        "level": "campaign",
                        "filtering": json.dumps(
                            [
                                {
                                    "field": "campaign.id",
                                    "operator": "IN",
                                    "value": [m.external_id],
                                }
                            ]
                        ),
                        "time_range": json.dumps(
                            {"since": str(data.start), "until": str(data.end)}
                        ),
                    },
                )
            )
            rows = result["data"]
            if not rows:
                raise Rejected("No report rows for these dates")
            if len(rows) != 1 or result.get("paging", {}).get("next"):
                raise Rejected("Unexpected multiple report rows")
            row = rows[0]
            if (
                row["account_id"],
                row["campaign_id"],
                row["date_start"],
                row["date_stop"],
            ) != (m.account_id, m.external_id, str(data.start), str(data.end)):
                raise Rejected("Report account, campaign or dates did not match")
            return Metrics(
                currency=row["account_currency"],
                spend=row["spend"],
                clicks=row["clicks"],
                impressions=row["impressions"],
            )
        oauth = response(
            client.post(
                "https://oauth2.googleapis.com/token",
                data=dict(
                    client_id=os.environ["GOOGLE_ADS_CLIENT_ID"],
                    client_secret=os.environ["GOOGLE_ADS_CLIENT_SECRET"],
                    refresh_token=auth["token"],
                    grant_type="refresh_token",
                ),
            )
        )
        headers = {
            "Authorization": "Bearer " + oauth["access_token"],
            "developer-token": os.environ["GOOGLE_ADS_DEVELOPER_TOKEN"],
        }
        if auth["manager"]:
            headers["login-customer-id"] = auth["manager"]
        gaql = f"""SELECT customer.id,customer.currency_code,campaign.id,metrics.cost_micros,metrics.impressions,metrics.clicks
          FROM campaign WHERE campaign.id = {m.external_id} AND segments.date BETWEEN '{data.start}' AND '{data.end}'"""
        result = response(
            client.post(
                f"https://googleads.googleapis.com/{v}/customers/{m.account_id}/googleAds:search",
                headers=headers,
                json={"query": gaql},
            )
        )
        rows = result.get("results", [])
        if not rows:
            raise Rejected("No report rows for these dates")
        if len(rows) != 1 or result.get("nextPageToken"):
            raise Rejected("Unexpected multiple report rows")
        row = rows[0]
        if (row["customer"]["id"], row["campaign"]["id"]) != (
            m.account_id,
            m.external_id,
        ):
            raise Rejected("Report account or campaign did not match")
        values = row["metrics"]
        return Metrics(
            currency=row["customer"]["currencyCode"],
            spend=Decimal(values["costMicros"]) / 1000000,
            impressions=values["impressions"],
            clicks=values["clicks"],
        )


@router.post("/reports")
def pull(data: Pull, identity=Depends(identify)):
    if data.end < data.start or (data.end - data.start).days >= 90:
        raise HTTPException(422, "Select 1 to 90 days")
    with contextmanager(account)(identity) as ctx:
        m = mapping(ctx, data.centre, data.campaign, True)
        reason = blocked(m.platform)
        if reason:
            raise HTTPException(403, reason)
        if not all(
            re.fullmatch("[0-9]{1,32}", v) for v in (m.account_id, m.external_id)
        ):
            raise HTTPException(422, "Invalid campaign mapping")
        conn = credential(ctx, data.centre, m)
        if not conn:
            raise HTTPException(409, "Connect this account first")
        try:
            auth = unseal(vault(), conn.id, conn.secret)
        except InvalidToken:
            raise HTTPException(409, "Replace the account credential") from None
    error = None
    metrics = {}
    try:
        metrics = fetch(m, auth, data).model_dump()
    except Rejected as exc:
        error = str(exc)
    except (
        httpx.HTTPError,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
        AttributeError,
        InvalidOperation,
        ValidationError,
    ):
        error = "Report unavailable or incomplete"
    with contextmanager(account)(identity) as ctx:
        current = mapping(ctx, data.centre, data.campaign, True)
        latest = credential(ctx, data.centre, current)
        if (
            dict(m) != dict(current)
            or not latest
            or latest.id != conn.id
            or latest.generation != conn.generation
        ):
            raise HTTPException(
                409, "Mapping or credentials changed. Report discarded."
            )
        db, u = ctx
        query(
            db,
            """insert into ad_reports(agency,centre,client_campaign,agency_campaign,platform,account_id,external_id,actor,starts,ends,error,spend,currency,impressions,clicks)
          values(:a,:c,:client,:agency_campaign,:platform,:account_id,:external_id,:u,:start,:end,:error,:spend,:currency,:impressions,:clicks)""",
            a=u.agency,
            c=data.centre,
            client=data.campaign if data.centre else None,
            agency_campaign=None if data.centre else data.campaign,
            **dict(m),
            u=u.id,
            start=data.start,
            end=data.end,
            error=error,
            **(
                dict(spend=None, currency=None, impressions=None, clicks=None) | metrics
            ),
        )
        if not error:
            query(db, "update ad_accounts set verified=now() where id=:id", id=conn.id)
    return {"error": error}
