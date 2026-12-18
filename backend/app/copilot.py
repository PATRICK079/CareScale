"""Human-reviewed enrollment suggestions with an opt-in external provider."""

import base64
import json
import re
from contextlib import contextmanager
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import text

from . import autopilot, knowledge, membership, messaging
from . import enrollment_agent as ai
from .growth import Note, Payload, centre, history, record
from .main import account, demo, identify, query, require, session

router = APIRouter(prefix="/api/v1/copilot", tags=["Enrollment Copilot"])
Topic = Literal["pricing", "programs", "policies", "hours", "availability", "meals"]


class Settings(Payload):
    provider: Literal["simulator", "openai"] = "simulator"
    mode: Literal["Manual", "Copilot", "Autopilot"]
    controls: autopilot.Controls | None = None
    confirm_autopilot: bool = False
    facts: dict[Topic, Note]
    voice: knowledge.Voice = Field(default_factory=knowledge.Voice)
    verified: bool = False
    monthly_limit: int = Field(default=100, ge=1, le=10000)


class Review(Payload):
    action: Literal["approve", "dismiss"]
    channel: Literal["SMS", "Email"] = "SMS"
    body: Note | None = None


def access(ctx, cid):
    c = centre(ctx, cid, "conversations")
    membership.check(ctx[0], cid, "copilot")
    return c


def config(db, cid):
    return query(db, "select * from copilot_settings where centre=:c", c=cid).first()


def usage(db, c):
    return query(
        db,
        """select count(*) generated,count(*) filter(where state='Approved') approved,
    count(*) filter(where state='Dismissed') dismissed from copilot_reviews
    where centre=:c and created>=date_trunc('month',now(),:zone)""",
        c=c.id,
        zone=c.zone,
    ).one()


def metering(db, c):
    return query(
        db,
        """select count(*) requests, count(*) filter(where state='Failed') failures,
    count(*) filter(where state='Requested') pending,coalesce(sum(input_tokens),0) input_tokens,
    coalesce(sum(output_tokens),0) output_tokens,coalesce(sum(cached_tokens),0) cached_tokens,
    sum(estimated_usd) estimated_usd,count(*) filter(where estimated_usd is null) unpriced
    from copilot_calls where centre=:c and created>=date_trunc('month',now(),:zone)""",
        c=c.id,
        zone=c.zone,
    ).one()


@router.get("/{cid}")
def dashboard(cid: UUID, ctx=Depends(session)):
    c = access(ctx, cid)
    db, u = ctx
    cfg = config(db, cid)
    recent = query(
        db,
        """select r.id,r.lead,l.name,r.created,r.intent,r.recommendation,r.state,r.provider,r.sentiment,r.approved_body from copilot_reviews r
    join leads l on l.id=r.lead and l.centre=r.centre where r.centre=:c order by r.created desc limit 30""",
        c=cid,
    )
    return dict(
        voice=knowledge.Voice.model_validate(cfg.voice if cfg else {}),
        controls=cfg.autopilot
        if cfg and cfg.autopilot
        else autopilot.Controls().model_dump(),
        automation=autopilot.overview(db, c),
        model=ai.model_name() or None,
        provider=cfg.provider if cfg else "simulator",
        metering=dict(metering(db, c)),
        mode=cfg.mode if cfg else "Manual",
        facts=cfg.facts if cfg and cfg.verified_by else {},
        updated=cfg.updated if cfg else None,
        verified=bool(cfg and cfg.verified_by),
        monthly_limit=cfg.monthly_limit if cfg else 100,
        usage=dict(usage(db, c)),
        recent=[dict(r) for r in recent],
        demo=demo,
    )


@router.post("/{cid}")
def configure(cid: UUID, data: Settings, ctx=Depends(session)):
    db, u = ctx
    require(u, "owner", "admin")
    c = access(ctx, cid)
    if data.mode == "Autopilot":
        if not data.confirm_autopilot or data.provider != "simulator":
            raise HTTPException(
                422, "Confirm simulated Autopilot with the local simulator"
            )
        autopilot.check_settings(ctx, c, data.controls)
    if (data.facts or data.mode != "Manual") and not data.verified:
        raise HTTPException(
            422, "Confirm that these details were checked with the centre"
        )
    if data.provider == "openai" and data.mode == "Copilot" and not ai.model_name():
        raise HTTPException(503, "OpenAI is not configured on this server")
    if data.mode == "Copilot" and data.provider == "simulator" and not demo:
        raise HTTPException(403, "Simulator requires demo mode")
    if any(len(v) > 450 for v in data.facts.values()):
        raise HTTPException(422, "Limit each entry to 450 characters")
    db.execute(
        text("""insert into copilot_settings(agency,centre,mode,facts,monthly_limit,verified_by,provider,autopilot,voice)
    values(:a,:c,:mode,cast(:facts as jsonb),:n,:uid,:provider,cast(:controls as jsonb),cast(:voice as jsonb))
    on conflict(centre) do update set voice=excluded.voice,autopilot=coalesce(excluded.autopilot,copilot_settings.autopilot),provider=excluded.provider,mode=excluded.mode,facts=excluded.facts,monthly_limit=excluded.monthly_limit,
    verified_by=excluded.verified_by,updated=clock_timestamp()"""),
        dict(
            a=u.agency,
            c=cid,
            mode=data.mode,
            provider=data.provider,
            controls=data.controls.model_dump_json()
            if data.mode == "Autopilot" and data.controls
            else None,
            voice=data.voice.model_dump_json(),
            facts=json.dumps(data.facts),
            n=data.monthly_limit,
            uid=u.id if data.verified else None,
        ),
    )
    return {"saved": True}


patterns = {
    "meals": r"meals?|lunch|snack|breakfast|food",
    "pricing": r"price|pricing|cost|fee|tuition|rate|how much|discount",
    "programs": r"program|infant|toddler|preschool|curriculum|age group",
    "policies": r"policy|policies|refund|sick|allerg|safety|late pickup|deposit",
    "hours": r"hours|open |close|weekend|drop.off|pick.up",
    "availability": r"availability|available|space|spots?|vacanc|waitlist|opening",
}


class Simulator:
    @staticmethod
    def suggest(lead, items, facts, opening, faq):
        incoming = [m for m in items if m.direction == "Inbound"]
        last = incoming[-1].body if incoming else ""
        question = last.casefold()
        topics = [k for k, p in patterns.items() if re.search(p, question)]
        intent = "General inquiry"
        next_step = "Collect the preferred start date and program."
        reply = "What start date and childcare program would work best for your family?"
        if re.search(r"enrol|register|sign up|apply|application", question):
            intent = "Enrollment interest"
            next_step = "Review enrollment requirements and confirm the next step."
            reply = (
                "Would you like our team to walk you through the enrollment process?"
            )
        elif re.search(r"tour|visit|appointment|see the centre", question):
            intent = "Tour request"
            next_step = "Check the calendar and agree on a tour time."
            reply = "What days and times would work for a visit? Our team will confirm a time with you."
        elif topics:
            intent = topics[0].title() + " inquiry"
            next_step = "Review the matching centre information before replying."
            reply = ""
        used = [k for k in topics if k in facts]
        missing = [k for k in topics if k not in facts]
        if missing:
            next_step = "Ask the centre to confirm " + ", ".join(missing) + "."
            reply = "Our team will need to confirm " + ", ".join(missing) + " with you."
        if not topics and question and intent == "General inquiry" and "?" in question:
            next_step = "Ask a staff member to check the parent's question."
            reply = "I'll check with the team about your question."
        if faq:
            intent, next_step, reply, used, missing = (
                "FAQ",
                "Review the approved answer.",
                faq.answer,
                ["FAQ"],
                [],
            )
        if re.search(r"complaint|emergency|injur|allerg|unsafe|incident", question):
            intent = "Staff review"
            next_step = "Escalate to the centre manager before responding."
            reply = (
                "Thank you for letting us know. This needs a review by our centre team."
            )
            used = []
        body = " ".join(
            filter(
                None,
                [
                    opening,
                    *(facts[k] for k in used if k in facts),
                    reply,
                ],
            )
        )
        if len(body) > 1900:
            raise HTTPException(
                422, "Narrow the centre information before generating a reply"
            )
        summary = f"{lead.stage} · {len(incoming)} parent messages and {len(items) - len(incoming)} replies."
        if lead.program:
            summary += " Preferred program: " + lead.program + "."
        if lead.desired:
            summary += f" Desired start: {lead.desired}."
        if last:
            summary += " Latest parent message: " + last[:260]
        return dict(
            summary=summary,
            suggestion=body,
            intent=intent,
            recommendation=next_step,
            topics=used,
            gap=intent != "Staff review"
            and bool(
                missing
                or (not topics and "?" in question and intent == "General inquiry")
            ),
        )


def context(ctx, cid, lid):
    db, u = ctx
    c = access(ctx, cid)
    cfg = config(db, cid)
    if (
        not cfg
        or (not demo and cfg.provider == "simulator")
        or cfg.mode != "Copilot"
        or not cfg.verified_by
    ):
        raise HTTPException(403, "Enable Copilot in AI Assistant settings first")
    lead = record(ctx, cid, lid)
    thread = query(
        db,
        "select blocked,manual,archived from parent_threads where lead=:l and centre=:c",
        l=lid,
        c=cid,
    ).one()
    if (
        thread.blocked
        or thread.archived
        or thread.manual
        or lead.stage in ("Lost", "Enrolled")
    ):
        raise HTTPException(409, "Copilot is paused for this conversation")
    items = query(
        db,
        "select position,direction,body from messages where lead=:l and centre=:c and direction in ('Inbound','Outbound') and status<>'Failed' order by position",
        l=lid,
        c=cid,
    ).all()
    return c, cfg, lead, items, items[-1].position if items else 0


class DraftRequest(Payload):
    confirm_external: bool = False


def persist(ctx, cfg, lead, pos, result):
    db, u = ctx
    row = query(
        db,
        """insert into copilot_reviews(agency,centre,lead,actor,position,stage,revision,summary,intent,suggestion,recommendation,topics,provider,sentiment,qualification,gap)
    values(:a,:c,:l,:uid,:pos,:stage,:rev,:summary,:intent,:suggestion,:recommendation,:topics,:provider,:sentiment,:qualification,:gap) returning id""",
        a=u.agency,
        c=lead.centre,
        l=lead.id,
        uid=u.id,
        pos=pos,
        stage=lead.stage,
        rev=cfg.updated,
        provider=cfg.provider,
        **({"sentiment": None, "qualification": None, "gap": False} | result),
    ).one()
    return dict(id=row.id, provider=cfg.provider, **result)


@router.post("/{cid}/draft/{lid}")
def draft(
    cid: UUID, lid: UUID, data: DraftRequest | None = None, identity=Depends(identify)
):
    # Reserve capacity and release all database locks before a network call.
    with contextmanager(account)(identity) as ctx:
        db, u = ctx
        c, cfg, lead, items, pos = context(ctx, cid, lid)
        if usage(db, c).generated + metering(db, c).pending >= cfg.monthly_limit:
            raise HTTPException(429, "Monthly Copilot limit reached")
        voice = knowledge.Voice.model_validate(cfg.voice)
        last = next((m.body for m in reversed(items) if m.direction == "Inbound"), "")
        faq = knowledge.match(db, cid, last)
        if cfg.provider == "simulator":
            return persist(
                ctx,
                cfg,
                lead,
                pos,
                Simulator.suggest(
                    lead,
                    items,
                    cfg.facts,
                    voice.opening(
                        lead, c, "Hi #parent_first_name#, thanks for reaching out!"
                    ),
                    faq,
                ),
            )
        model = ai.model_name()
        if not model:
            raise HTTPException(503, "OpenAI is not configured on this server")
        if not data or not data.confirm_external:
            raise HTTPException(409, "Confirm sharing this thread with OpenAI")
        if metering(db, c).requests >= cfg.monthly_limit:
            raise HTTPException(429, "Monthly OpenAI request limit reached")
        prompt = ai.payload(lead, items, cfg.facts, voice)
        call = (
            query(
                db,
                """insert into copilot_calls(agency,centre,lead,actor,model) values(:a,:c,:l,:u,:m) returning id""",
                a=u.agency,
                c=cid,
                l=lid,
                u=u.id,
                m=model,
            )
            .one()
            .id
        )
    try:
        response, inputs, cached, outputs = ai.run(model, prompt)
    except Exception:
        with contextmanager(account)(identity) as (db, u):
            db.execute(
                text("update copilot_calls set state='Failed' where id=:id"),
                dict(id=call),
            )
        raise HTTPException(
            502, "OpenAI draft unavailable. No message was sent."
        ) from None
    with contextmanager(account)(identity) as ctx:
        db, u = ctx
        db.execute(
            text("""update copilot_calls set state='Discarded',input_tokens=:i,cached_tokens=:cached,
        output_tokens=:o,estimated_usd=:cost where id=:id"""),
            dict(
                i=inputs,
                cached=cached,
                o=outputs,
                cost=ai.estimate(inputs, cached, outputs),
                id=call,
            ),
        )
        try:
            _, current, parent, _, latest = context(ctx, cid, lid)
            if (current.updated, parent.stage, latest) != (
                cfg.updated,
                lead.stage,
                pos,
            ):
                raise HTTPException(409, "Thread changed")
        except HTTPException:
            result = None
        else:
            result = persist(
                ctx,
                current,
                parent,
                latest,
                ai.compose(response, current.facts, voice.opening(parent, c, ""), faq),
            )
            db.execute(
                text(
                    "update copilot_calls set state='Generated',review=:r where id=:id"
                ),
                dict(r=result["id"], id=call),
            )
    if result is None:
        raise HTTPException(409, "Context or permissions changed. Draft discarded.")
    return result


@router.post("/{cid}/review/{rid}")
def review(cid: UUID, rid: UUID, data: Review, ctx=Depends(session)):
    db, u = ctx
    access(ctx, cid)
    row = query(
        db,
        "select * from copilot_reviews where centre=:c and id=:id and actor=:uid and state='Draft' for update",
        c=cid,
        id=rid,
        uid=u.id,
    ).first()
    if not row:
        raise HTTPException(404, "Draft unavailable or already reviewed")
    mid = None
    if data.action == "approve":
        _, cfg, lead, _, pos = context(ctx, cid, row.lead)
        if (cfg.updated, pos, lead.stage) != (row.revision, row.position, row.stage):
            raise HTTPException(
                409, "The thread or centre details changed. Generate a new draft."
            )
        if not data.body:
            raise HTTPException(422, "Review the message first")
        msg = messaging.Message(
            centre=cid,
            lead=row.lead,
            body=data.body,
            event_id=uuid4(),
            direction="Outbound",
            channel=data.channel,
        )
        mid = messaging.transmit(msg, ctx)["id"] if demo else None
        db.execute(
            text("update messages set assisted=true where id=:m and centre=:c"),
            dict(m=mid, c=cid),
        )
        history(ctx, cid, row.lead, "Copilot draft approved by staff")
    db.execute(
        text(
            "update copilot_reviews set reviewed=now(),state=:s,message=:m,approved_body=:body where id=:id"
        ),
        dict(
            s="Approved" if data.action == "approve" else "Dismissed",
            m=mid,
            id=rid,
            body=data.body if data.action == "approve" else None,
        ),
    )
    return {"message": mid}


@router.get("/{cid}/library")
def library(cid: UUID, ctx=Depends(session)):
    access(ctx, cid)
    require(ctx[1], "owner", "admin")
    return knowledge.library(ctx[0], cid)


@router.post("/{cid}/library")
def submit(cid: UUID, data: knowledge.Submission, ctx=Depends(session)):
    access(ctx, cid)
    require(ctx[1], "owner", "admin")
    return knowledge.submit(ctx, cid, data)


@router.post("/{cid}/library/{eid}")
def decide(cid: UUID, eid: UUID, data: knowledge.Decision, ctx=Depends(session)):
    access(ctx, cid)
    require(ctx[1], "owner", "admin")
    return knowledge.decide(ctx, cid, eid, data.state)


@router.get("/{cid}/library/{eid}")
def download(cid: UUID, eid: UUID, ctx=Depends(session)):
    access(ctx, cid)
    require(ctx[1], "owner", "admin")
    row = query(
        ctx[0],
        "select attachment from assistant_library where centre=:c and id=:e and attachment is not null",
        c=cid,
        e=eid,
    ).first()
    if not row:
        raise HTTPException(404, "Reference unavailable")
    return {"file": base64.b64encode(row.attachment).decode()}
