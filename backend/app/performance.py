"""Aggregate assistant activity without exposing conversations or parent records."""

from collections import Counter, defaultdict
from decimal import Decimal

from . import membership
from .main import query

SOURCES = {
    "copilot_reviews": """
      count(*) drafts, count(*) filter(where provider='openai') external_drafts,
      count(*) filter(where state='Approved') approved,
      count(*) filter(where state='Dismissed') dismissed,
      count(*) filter(where state='Approved' and approved_body is not null and approved_body<>suggestion) edited,
      count(*) filter(where gap) gaps,
      count(*) filter(where 'FAQ'=any(topics)) faq_drafts,
      count(reviewed) reviewed_count,
      coalesce(sum(extract(epoch from reviewed-r.created)) filter(where reviewed is not null),0) review_seconds""",
    "autopilot_runs": """
      count(*) runs, count(*) filter(where state='Simulated') replies,
      count(*) filter(where state='Escalated') escalations,
      count(*) filter(where state='Cancelled') cancelled,
      count(*) filter(where state='Pending') pending,
      count(*) filter(where state='Simulated' and intent='FAQ') faq_replies,
      count(*) filter(where state='Simulated' and intent='Qualified' and r.centre=any(cast(:leads as uuid[]))) qualified,
      count(*) filter(where state='Simulated' and appointment is not null and r.centre=any(cast(:tours as uuid[]))) bookings,
      coalesce(sum(extract(epoch from r.updated-r.created)) filter(where state='Simulated'),0) reply_seconds""",
    "copilot_calls": """
      count(*) requests, count(*) filter(where state='Failed') failures,
      count(*) filter(where state='Discarded') discarded,
      count(*) filter(where state='Requested') outstanding,
      count(estimated_usd) priced,coalesce(sum(estimated_usd),0) cost,
      coalesce(sum(input_tokens),0) input_tokens,coalesce(sum(output_tokens),0) output_tokens,
      coalesce(sum(cached_tokens),0) cached_tokens""",
}


def report(ctx, start, end, cid):
    db, user = ctx
    agency = user.role in ("admin", "agent")

    def allowed(m, service):
        return not agency or service in m["agreement"] and service in m["services"]

    plans = [
        m
        for m in membership.rows(db, cid)
        if m["agency"] == user.agency
        and m["active"]
        and {"copilot", "conversations"}.issubset(m["enabled"])
        and allowed(m, "conversations")
    ]
    if not plans:
        return {"centres": [], "days": [], "total": {}}
    centres: dict[object, Counter[str]] = {m["centre"]: Counter() for m in plans}
    days: dict[str,Counter[str]] = defaultdict(Counter)
    total:Counter[str] = Counter()
    automatic = [m["centre"] for m in plans if "automations" in m["enabled"]]
    tours = [
        m["centre"] for m in plans if "tours" in m["enabled"] and allowed(m, "tours")
    ]
    leads = [m["centre"] for m in plans if allowed(m, "leads")]
    for table, columns in SOURCES.items():
        ids = automatic if table == "autopilot_runs" else list(centres)
        if not ids:
            continue
        # Aggregate each stream separately so unrelated rows cannot multiply counts.
        rows = query(
            db,
            f"""select r.centre,(r.created at time zone c.zone)::date as day,{columns}
            from {table} r join centres c on c.id=r.centre and c.agency=r.agency
            where r.agency=:agency and r.centre=any(cast(:ids as uuid[]))
            and (r.created at time zone c.zone)::date between :start and :end
            group by 1,2""",
            agency=user.agency,
            ids=ids,
            start=start,
            end=end,
            tours=tours,
            leads=leads,
        )
        for row in rows:
            values = {k: v for k, v in row.items() if k not in ("day", "centre")}
            centres[row.centre].update(values)
            days[row.day].update(values)
            total.update(values)

    def metrics(counts):
        def ratio(n, d, scale=1):
            return round(float(n) * scale / d, 1) if d else None

        result = {
            k: int(counts[k])
            for k in (
                "drafts",
                "external_drafts",
                "approved",
                "dismissed",
                "edited",
                "gaps",
                "faq_drafts",
                "runs",
                "replies",
                "escalations",
                "cancelled",
                "pending",
                "faq_replies",
                "qualified",
                "bookings",
                "requests",
                "failures",
                "discarded",
                "outstanding",
                "priced",
                "input_tokens",
                "output_tokens",
                "cached_tokens",
            )
        }
        return dict(
            **result,
            approval=ratio(
                counts["approved"], counts["approved"] + counts["dismissed"], 100
            ),
            escalation=ratio(
                counts["escalations"], counts["replies"] + counts["escalations"], 100
            ),
            review_time=ratio(counts["review_seconds"], counts["reviewed_count"]),
            reply_time=ratio(counts["reply_seconds"], counts["replies"]),
            cost=str(Decimal(counts["cost"])) if counts["priced"] else None,
        )

    return dict(
        total=metrics(total),
        centres=[
            dict(
                id=m["centre"],
                name=m["name"],
                automatic=m["centre"] in automatic,
                tours=m["centre"] in tours and m["centre"] in automatic,
                leads=m["centre"] in leads and m["centre"] in automatic,
                **metrics(centres[m["centre"]]),
            )
            for m in plans
        ],
        days=[
            dict(
                day=day,
                drafts=counts["drafts"],
                replies=counts["replies"],
                escalations=counts["escalations"],
            )
            for day, counts in sorted(days.items())
            if counts["drafts"] or counts["runs"]
        ],
    )
