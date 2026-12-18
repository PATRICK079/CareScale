"""Centre-level advertising agreements, creative versions and client decisions."""

import base64
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, HttpUrl

from . import membership
from .growth import Money, Note, Payload, centre, insert
from .main import Name, query, require, session

router = APIRouter(prefix="/api/v1/campaign-review", tags=["Campaign review"])


class Agreement(Payload):
    mode: Literal["Approval required", "Budget only", "Full management"]
    ceiling: Money | None = None
    version: int


class Creative(Payload):
    headline: Name
    primary_text: Note = Field(alias="copy")
    description: Note | None = None
    cta: Name
    url: HttpUrl
    media: UUID | None = None


def profile_target(location):
    if not all(location.get(k) for k in ("street", "city", "country")):
        return None
    return {
        k: location.get(k)
        for k in ("street", "city", "region", "postal", "country", "radius", "units")
    }


class Brief(Payload):
    objective: Note
    target: int = Field(ge=1, le=100000)
    audience: Note
    location: Name
    offer: Note | None = None
    team: list[UUID] = Field(default_factory=list, max_length=30)
    creatives: list[Creative] = Field(min_length=1, max_length=10)


class Action(Payload):
    version: int
    action: Literal[
        "Save revision",
        "Internal review",
        "Submit",
        "Approve",
        "Request changes",
        "Comment",
    ]
    brief: Brief | None = None
    note: Note | None = None


class Upload(Payload):
    content: str = Field(max_length=12_000_000)


def access(ctx, cid, write=False):
    db, u = ctx
    require(u, "admin", "agent", "owner")
    if write:
        return centre(ctx, cid, "campaigns")
    c = centre(ctx, cid)
    membership.check(db, cid, "campaigns")
    return c


def policy(db, cid):
    row = query(
        db, "select mode,ceiling,proposal,version from ad_policy where centre=:c", c=cid
    ).first()
    return (
        dict(row)
        if row
        else dict(mode="Approval required", ceiling=None, proposal=None, version=0)
    )


def get_campaign(db, cid, key):
    row = query(
        db, "select * from campaigns where id=:k and centre=:c", k=key, c=cid
    ).first()
    if not row:
        raise HTTPException(404, "Campaign unavailable")
    return row


def roster(ctx, cid):
    db, u = ctx
    people = [
        dict(r)
        for r in query(
            db,
            "select id,name,role from roster() where centre=:c and not disabled order by name",
            c=cid,
        )
    ]
    if u.role == "admin":
        people.append(
            dict(id=u.id, name=u.display_name or "Agency administrator", role=u.role)
        )
    return people


def event(ctx, row, action, note=None, snapshot=False):
    db, u = ctx
    fields = (
        "name",
        "platform",
        "budget",
        "starts_on",
        "ends_on",
        "account_id",
        "external_id",
        "brief",
        "landing",
        "review_state",
    )
    data = {k: row[k] for k in fields} if snapshot else None
    if data is not None:
        data["policy"] = policy(db, row.centre)["mode"]
    query(
        db,
        """insert into ad_history(agency,centre,campaign,actor,author,action,note,revision,snapshot)
        values(:a,:c,:k,:u,:name,:action,:note,:v,cast(:snapshot as jsonb))""",
        a=u.agency,
        c=row.centre,
        k=row.id,
        u=u.id,
        name=(u.display_name or u.role.title()) + " · " + u.role,
        action=action,
        note=note,
        v=row.review_version,
        snapshot=json.dumps(data, default=str) if data else None,
    )


def check_edit(ctx, data):
    if not data.id:
        if data.status == "Active":
            raise HTTPException(
                409, "Create a paused campaign and complete review first"
            )
        return
    db, u = ctx
    row = get_campaign(db, data.centre, data.id)
    changed = any(
        row[k] != getattr(data, k)
        for k in (
            "name",
            "budget",
            "platform",
            "external_id",
            "account_id",
            "starts_on",
            "ends_on",
        )
    )
    if data.status == "Active" and (
        changed or row.status != "Active" and row.review_state != "Ready to launch"
    ):
        raise HTTPException(
            409, "Pause the campaign and complete review before activation"
        )
    if data.status == "Active" and row.status != "Active":
        current = centre(ctx, row.centre)
        if row.brief and row.brief.get("target_profile") != profile_target(
            current.location
        ):
            raise HTTPException(
                409, "The centre profile changed. Review the campaign again."
            )
        if current.partner:
            require(u, "admin", "agent")
    if changed:
        query(
            db,
            """update campaigns set review_state='Draft',review_version=review_version+1,
            approved_budget=case when budget is distinct from :budget then null else approved_budget end
            where id=:id and centre=:c""",
            budget=data.budget,
            id=row.id,
            c=row.centre,
        )
    return changed


@router.get("/{cid}")
def settings(cid: UUID, ctx=Depends(session)):
    access(ctx, cid)
    return dict(policy=policy(ctx[0], cid), team=roster(ctx, cid))


@router.post("/{cid}")
def configure(cid: UUID, data: Agreement, ctx=Depends(session)):
    db, u = ctx
    require(u, "admin", "owner")
    access(ctx, cid, True)
    old = policy(db, cid)
    if old["version"] != data.version:
        raise HTTPException(409, "Policy changed. Refresh and review it again")
    if data.mode == "Full management" and not data.ceiling:
        raise HTTPException(422, "Enter a positive per-campaign budget limit")
    proposal = data.model_dump_json(exclude={"version"}) if u.role == "admin" else None
    mode = old["mode"] if proposal else data.mode
    cap = (
        old["ceiling"]
        if proposal
        else data.ceiling
        if mode == "Full management"
        else None
    )
    query(
        db,
        """insert into ad_policy(agency,centre,mode,ceiling,proposal,version)
      values(:a,:c,:m,:cap,cast(:p as jsonb),1)
      on conflict(centre) do update set mode=excluded.mode,ceiling=excluded.ceiling,proposal=excluded.proposal,version=ad_policy.version+1""",
        a=u.agency,
        c=cid,
        m=mode,
        cap=cap,
        p=proposal,
    )
    if (mode, cap) != (old["mode"], old["ceiling"]):
        query(
            db,
            """update campaigns set review_state='Draft',approved_budget=null,review_version=review_version+1
            where centre=:c""",
            c=cid,
        )
    return {"saved": True}


@router.get("/{cid}/{key}")
def timeline(cid: UUID, key: UUID, ctx=Depends(session)):
    access(ctx, cid)
    db, u = ctx
    row = get_campaign(db, cid, key)
    return dict(
        brief=row.brief,
        landing=row.landing,
        state=row.review_state,
        version=row.review_version,
        budget=row.budget,
        starts_on=row.starts_on,
        ends_on=row.ends_on,
        platform=row.platform,
        history=[
            dict(r)
            for r in query(
                db,
                """select id,created,author,action,note,revision,snapshot from ad_history
        where centre=:c and campaign=:k order by created desc""",
                c=cid,
                k=key,
            )
        ],
    )


@router.post("/{cid}/{key}")
def transition(cid: UUID, key: UUID, data: Action, ctx=Depends(session)):
    db, u = ctx
    profile = access(ctx, cid, True).location
    row = get_campaign(db, cid, key)
    if row.review_version != data.version:
        raise HTTPException(409, "Campaign changed. Review the latest version")
    state = row.review_state
    action = data.action
    brief = row.brief
    budget = row.approved_budget
    rules = policy(db, cid)
    if (
        action in ("Internal review", "Submit", "Approve")
        and brief
        and brief.get("target_profile") != profile_target(profile)
    ):
        raise HTTPException(
            409, "Centre address or radius changed. Save a new brief before review."
        )
    if action == "Comment":
        if not data.note:
            raise HTTPException(422, "Enter a comment")
        event(ctx, row, action, data.note)
        return {"saved": True}
    if row.status != "Paused":
        raise HTTPException(409, "Pause the campaign before review")
    if (
        action == "Approve"
        or action == "Request changes"
        and state == "Awaiting client approval"
    ):
        require(u, "owner")
    else:
        if centre(ctx, row.centre).partner:
            require(u, "admin", "agent")
    if action == "Save revision":
        if not data.brief:
            raise HTTPException(422, "Complete the campaign brief")
        members = {m["id"] for m in roster(ctx, cid)}
        if not set(data.brief.team) <= members:
            raise HTTPException(422, "Select current team members")
        for creative in data.brief.creatives:
            if (
                creative.media
                and not query(
                    db,
                    "select id from ad_media where id=:m and centre=:c and campaign=:k",
                    m=creative.media,
                    c=cid,
                    k=key,
                ).first()
            ):
                raise HTTPException(422, "Invalid campaign media")
        brief = data.brief.model_dump(mode="json", by_alias=True)
        brief["target_profile"] = profile_target(profile)
        brief["assigned"] = [
            m["name"] for m in roster(ctx, cid) if m["id"] in data.brief.team
        ]
        state = "Draft"
    elif action == "Internal review" and state in ("Draft", "Changes requested"):
        if not brief or not row.budget or not row.starts_on or not row.ends_on:
            raise HTTPException(
                422, "Save a brief, positive budget and both campaign dates first"
            )
        state = "Internal review"
    elif action == "Submit" and state == "Internal review":
        direct = (
            rules["mode"] == "Full management"
            and row.budget <= rules["ceiling"]
            or rules["mode"] == "Budget only"
            and budget == row.budget
        )
        state = (
            "Ready to launch"
            if direct or not centre(ctx, cid).partner
            else "Awaiting client approval"
        )
    elif action == "Approve" and state == "Awaiting client approval":
        state = "Ready to launch"
        budget = row.budget
    elif action == "Request changes" and state in (
        "Internal review",
        "Awaiting client approval",
    ):
        if not data.note:
            raise HTTPException(422, "Describe the changes needed")
        state = "Changes requested"
    else:
        raise HTTPException(409, "Action unavailable for this stage")
    updated = query(
        db,
        """update campaigns set review_state=:s,review_version=review_version+1,
        brief=cast(:brief as jsonb),approved_budget=:budget where id=:k and centre=:c returning *""",
        s=state,
        brief=json.dumps(brief),
        budget=budget,
        k=key,
        c=cid,
    ).one()
    event(ctx, updated, action + " · " + state, data.note, True)
    return {"saved": True}


@router.post("/{cid}/{key}/media")
def upload(cid: UUID, key: UUID, data: Upload, ctx=Depends(session)):
    if access(ctx, cid, True).partner:
        require(ctx[1], "admin", "agent")
    row = get_campaign(ctx[0], cid, key)
    if row.status != "Paused":
        raise HTTPException(409, "Pause before adding media")
    try:
        raw = base64.b64decode(data.content, validate=True)
    except ValueError:
        raise HTTPException(422, "Invalid file") from None
    from .operations import file_type

    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(422, "Use PNG, JPEG or MP4 up to 8 MB")
    suffix = (
        "png"
        if raw.startswith(b"\x89PNG")
        else "jpg"
        if raw.startswith(b"\xff\xd8")
        else "mp4"
    )
    mime = file_type("creative." + suffix, raw)
    return {
        "id": insert(ctx, "ad_media", centre=cid, campaign=key, mime=mime, content=raw)
    }


@router.get("/{cid}/{key}/media/{mid}")
def preview(cid: UUID, key: UUID, mid: UUID, ctx=Depends(session)):
    access(ctx, cid)
    row = query(
        ctx[0],
        "select mime,content from ad_media where id=:m and centre=:c and campaign=:k",
        m=mid,
        c=cid,
        k=key,
    ).first()
    if not row:
        raise HTTPException(404, "Media unavailable")
    return {
        "src": "data:" + row.mime + ";base64," + base64.b64encode(row.content).decode()
    }
