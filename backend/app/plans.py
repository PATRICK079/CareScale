from fastapi import HTTPException
from sqlalchemy import text

steps = [
    "Complete business information",
    "Provide facility address and contact details",
    "Enter current enrollment",
    "Enter maximum capacity",
    "Define monthly enrollment targets",
    "Connect Facebook advertising via authorized access",
    "Provide facility photo and video links",
    "Provide operating hours",
    "Share programs and pricing",
    "Approve advertising creatives",
    "Complete onboarding review",
]


def assign(db, agency, centre, template=None, onboarding=True):
    if not template:
        db.execute(
            text(
                "insert into templates(agency,name,steps) values(:a,'Centre onboarding',:steps) on conflict do nothing"
            ),
            dict(a=agency, steps=steps),
        )
        template = db.scalar(
            text(
                "select id from templates where agency=:a and name='Centre onboarding'"
            ),
            dict(a=agency),
        )
    titles = db.scalar(
        text("select steps from templates where agency=:a and id=:t"),
        dict(a=agency, t=template),
    )
    if not titles:
        raise HTTPException(404, "Unknown template")
    for i, title in enumerate(titles):
        db.execute(
            text("""insert into tasks(agency,centre,template,title,due,onboarding)
  values(:a,:c,:t,:title,current_date+:days,:onboarding) on conflict do nothing"""),
            dict(
                a=agency,
                c=centre,
                t=template,
                title=title,
                days=i + 1,
                onboarding=onboarding,
            ),
        )
