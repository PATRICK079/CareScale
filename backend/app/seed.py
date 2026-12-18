from sqlalchemy import text

from .fixtures import PARENTS
from .main import demo, engine, query

if not demo:
    raise RuntimeError("Demo only")
with engine.begin() as db:
    for subject, name in [
        ("admin", "Harbour Growth Studio"),
        ("other", "Test Agency"),
    ]:
        if query(db, "select id from users where subject=:s", s=subject).first():
            continue
        agency = (
            query(db, "insert into agencies(name) values(:n) returning id", n=name)
            .one()
            .id
        )
        query(
            db,
            "insert into users(subject,agency,role) values(:s,:a,'admin')",
            s=subject,
            a=agency,
        )
        for name in ["Standard", "Premium", "VIP"]:
            features = (
                ["conversations"]
                if name == "Standard"
                else [
                    "conversations",
                    "reports",
                    "campaigns",
                    "bulk",
                    "tours",
                    "automations",
                    "copilot",
                ]
            )
            db.execute(
                text(
                    "insert into subscription_plans(agency,name,features) values(:a,:name,:f)"
                ),
                dict(a=agency, name=name, f=features),
            )
        if subject == "other":
            continue
        for i, (centre, owner) in enumerate(
            zip(
                [
                    "Acorn House",
                    "Bright Beginnings",
                    "Little Oaks",
                    "Meadow Lane",
                    "Willow Garden",
                ],
                ["Ella Brown", "Maya Chen", "Ava Green", "Lucas Silva", "Sam Patel"],
                strict=True,
            )
        ):
            cid = (
                query(
                    db,
                    "insert into centres(agency,name,owner_name,capacity,enrolled,target,tier) values(:a,:n,:o,:cap,:e,:t,:tier) returning id",
                    a=agency,
                    n=centre,
                    o=owner,
                    cap=60 + i * 10,
                    e=[48, 52, 74, 63, 91][i],
                    t=i + 4,
                    tier=["Premium", "Standard", "VIP", "Premium", "Standard"][i],
                )
                .one()
                .id
            )
            query(
                db,
                "insert into users(subject,agency,centre,role) values(:s,:a,:c,'owner')",
                s="owner-" + str(cid),
                a=agency,
                c=cid,
            )

from .plans import assign

with engine.begin() as db:
    for i, c in enumerate(
        query(
            db,
            "select * from centres where agency=(select agency from users where subject='admin') order by name",
        )
    ):
        if query(db, "select id from tasks where centre=:c", c=c.id).first():
            continue
        assign(db, c.agency, c.id)
        query(
            db,
            "update tasks set status='Completed' where centre=:c and due<=current_date+:n",
            c=c.id,
            n=[3, 7, 9, 2, 6][i % 5],
        )
        query(db, "update tasks set due=due-6 where centre=:c", c=c.id)

with engine.begin() as db:
    db.execute(
        text("""insert into demo_access(account)
        select id from users where role='owner' and subject='owner-'||centre::text
        on conflict do nothing""")
    )

with engine.begin() as db:
    db.execute(
        text(
            "update users set display_name='Jordan Ellis' where subject='admin' and display_name is null"
        )
    )

with engine.begin() as db:
    agency = query(db, "select agency from users where subject='admin'").one().agency
    if not query(
        db, "select id from acquisition_campaigns where agency=:a", a=agency
    ).first():
        campaign = (
            query(
                db,
                "insert into acquisition_campaigns(agency,name,status,spend) values(:a,'Director growth workshop','Active',430) returning id",
                a=agency,
            )
            .one()
            .id
        )
        query(
            db,
            "insert into prospects(agency,name,business,email,stage,campaign) values(:a,'Morgan Lee','Oak Street Nursery','morgan@example.org','Proposal',:campaign)",
            a=agency,
            campaign=campaign,
        )
    centres = query(
        db,
        "select * from centres where agency=:a and name in ('Acorn House','Bright Beginnings','Little Oaks','Meadow Lane','Willow Garden') order by name",
        a=agency,
    )
    for i, c in enumerate(centres):
        if query(db, "select id from campaigns where centre=:c", c=c.id).first():
            continue
        params = {"a": agency, "c": c.id}
        if c.name != "Bright Beginnings":
            query(
                db,
                "update centres set services=array['leads','campaigns','conversations','tours','enrollments'] where id=:c",
                **params,
            )
        db.execute(
            text(
                "update client_subscriptions set agreement=(select services from centres where id=:cid) where centre=:cid"
            ),
            dict(cid=c.id),
        )
        campaign = (
            query(
                db,
                "insert into campaigns(agency,centre,name,spend,status) values(:a,:c,:n,:s,'Active') returning id",
                **params,
                n=c.name + " open day",
                s=140 + 35 * i,
            )
            .one()
            .id
        )
        for j, (name, stage) in enumerate(
            zip(
                PARENTS[i % len(PARENTS)],
                [
                    "New lead",
                    "Contacted",
                    "Qualified",
                    "Tour scheduled",
                    "Tour completed",
                    "Enrolled",
                ],
                strict=True,
            )
        ):
            lead = (
                query(
                    db,
                    """insert into leads(agency,centre,name,email,stage,source,campaign,age_range,schedule)
            values(:a,:c,:name,:email,:stage,'Open day',:campaign,'2–4 years','Full time') returning id""",
                    **params,
                    name=name,
                    email=f"parent{i}{j}@example.org",
                    stage=stage,
                    campaign=campaign,
                )
                .one()
                .id
            )
            info = {**params, "lead": lead}
            query(
                db,
                "insert into lead_activities(agency,centre,lead,detail) values(:a,:c,:lead,:stage)",
                **info,
                stage=stage,
            )
            if j == 1:
                query(
                    db,
                    "insert into messages(agency,centre,lead,direction,body) values(:a,:c,:lead,'Inbound','Do you offer a three-day schedule?')",
                    **info,
                )
            if j >= 3:
                query(
                    db,
                    "insert into appointments(agency,centre,lead,starts,status) values(:a,:c,:lead,current_date+cast(:days as int)+time '10:00',:status)",
                    **info,
                    days=1 if j == 3 else -j,
                    status="Scheduled" if j == 3 else "Completed",
                )
            if j == 5 and c.enrolled > 0:
                query(
                    db,
                    "insert into enrollments(agency,centre,lead,program,revenue,start_date) values(:a,:c,:lead,'Preschool',850,current_date)",
                    **info,
                )

# Keep the independent owner outside agency client lists.
with engine.begin() as db:
    if (
        query(db, "select to_regclass('public.organisations') as id").one().id
        and not query(
            db, "select id from users where subject='member-carescale-demo'"
        ).first()
    ):
        from .provision import provision

        provision(
            db,
            "Willow Park Nursery",
            "Drew Morgan",
            "member-carescale-demo",
            36,
            "America/New_York",
        )
