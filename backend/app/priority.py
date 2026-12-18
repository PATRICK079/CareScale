"""Follow-up triage only. No admissions decisions or automated outreach."""

from datetime import timedelta

from . import membership
from .main import query


def rank(row):
    today = row.today
    due = row.follow_up
    overdue = bool(due and due < today)
    pending = row.direction == "Inbound"
    missed = row.status == "No show"
    booked = row.status in ("Scheduled", "Confirmed")
    completed = row.status == "Completed"
    upcoming = booked and row.starts > row.instant
    stale = booked and row.starts <= row.instant
    start = (row.desired - today).days if row.desired else None
    points = {}
    if row.inbound:
        days = (today - row.inbound).days
        points["Parent response"] = 10
        if days <= 14:
            points["Recent reply"] = 15 if days <= 3 else 5
    if start is not None and 0 <= start <= 90:
        points[
            "Requested start within " + ("30" if start <= 30 else "90") + " days"
        ] = 20 if start <= 30 else 10
    if completed or upcoming:
        points["Tour attended" if completed else "Tour scheduled"] = (
            25 if completed else 15
        )
    if row.stage == "Enrollment pending" or row.enquiry:
        points[
            "Enrollment pending"
            if row.stage == "Enrollment pending"
            else "Enrollment inquiry"
        ] = 20
    elif row.stage == "Qualified":
        points["Qualified stage"] = 10
    if due and due <= today:
        points["Overdue follow-up" if overdue else "Follow-up today"] = 10
    if pending:
        points["Unanswered inquiry"] = 10
    score = min(100, sum(points.values()))
    tier = (
        "Hot"
        if score >= 80
        else "Warm"
        if score >= 60
        else "Interested"
        if score >= 30
        else "Low engagement"
    )
    flags = []
    if pending:
        flags.append("Unanswered")
    if overdue:
        flags.append("Overdue")
    if missed:
        flags.append("Missed tour")
    if stale:
        flags.append("Tour outcome needed")
    if due == today:
        flags.append("Due today")
    if row.restricted:
        action = "Review contact restrictions with staff before outreach"
    elif pending:
        action = "Review the unanswered parent inquiry"
    elif stale:
        action = "Record the tour outcome"
    elif missed:
        action = "Review whether to offer another tour"
    elif row.stage == "Enrollment pending":
        action = "Review outstanding enrollment steps"
    elif completed:
        action = "Review tour feedback and next steps"
    elif upcoming:
        action = "Review upcoming tour arrangements"
    elif row.stage == "New lead":
        action = "Review the new inquiry and contact consent"
    else:
        action = "Check the preferred start date and next step"
    risk = bool(overdue or pending or missed or stale)
    suggested = due or (
        row.tour_day - timedelta(days=1)
        if upcoming
        else today
        if completed or score >= 60 or row.stage in ("New lead", "Enrollment pending")
        else row.created_day + timedelta(days=3)
    )
    when = today if risk else max(today, suggested)
    return dict(
        id=row.id,
        centre=row.centre,
        name=row.name,
        stage=row.stage,
        score=score,
        tier=tier,
        points=points,
        flags=flags,
        action=action,
        when=when,
        today=when == today,
        risk=risk,
        due=due,
        received=row.inbound is not None,
        unanswered=pending,
        overdue=overdue,
        missed=missed,
    )


def priorities(ctx, cid):
    db, user = ctx
    plans = [
        m
        for m in membership.rows(db, cid)
        if m["agency"] == user.agency and m["active"] and "copilot" in m["enabled"]
    ]
    if not plans:
        return {"enabled": False, "items": []}

    def ids(feature=None):
        return [m["centre"] for m in plans if not feature or feature in m["enabled"]]

    rows = query(
        db,
        """select l.id,l.centre,l.name,l.stage,l.desired,l.follow_up,
      now() instant,(now() at time zone c.zone)::date today,(l.created at time zone c.zone)::date created_day,
      t.status,t.starts,(t.starts at time zone c.zone)::date tour_day,
      (m.inbound at time zone c.zone)::date inbound,m.direction,m.enquiry,
      (p.blocked or p.archived or not(p.sms or p.email)) restricted
      from leads l join centres c on c.agency=l.agency and c.id=l.centre
      left join parent_threads p on p.centre=l.centre and p.lead=l.id and l.centre=any(cast(:inbox as uuid[]))
      left join lateral (
        select status,starts from appointments where centre=l.centre and lead=l.id
        and l.centre=any(cast(:tours as uuid[])) order by starts desc,created desc limit 1
      ) t on true
      left join lateral (
        select max(created) filter(where direction='Inbound') inbound,
        (array_agg(direction order by position desc))[1] direction,
        bool_or(direction='Inbound' and created>=now()-interval '30 days'
          and body ~* '(how (do|can) (i|we) (apply|register|enrol)|enrol+l?ment (form|process|steps)|send (me |us )?(an |the )?application)') enquiry
        from messages where centre=l.centre and lead=l.id and l.centre=any(cast(:inbox as uuid[]))
        and direction in ('Inbound','Outbound') and status<>'Failed'
      ) m on true
      where l.agency=:agency and l.centre=any(cast(:ids as uuid[])) and l.stage not in ('Lost','Enrolled')
      order by l.id""",
        agency=user.agency,
        ids=ids(),
        inbox=ids("conversations"),
        tours=ids("tours"),
    )
    items = sorted(
        map(rank, rows), key=lambda x: (not x["risk"], x["when"], -x["score"])
    )
    return {"enabled": True, "items": items, "centres": len(plans)}
