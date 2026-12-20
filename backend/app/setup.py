"""Verified self-service setup. Clients cannot choose a tenant or user ID."""

import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import EmailStr, Field, HttpUrl, ValidationError

from .growth import Payload
from .locations import COUNTRIES, CURRENCIES, Zone
from .main import Name, demo, engine, identify, query
from .provision import provision

router = APIRouter(prefix="/api/v1/setup")


def verified(identity=Depends(identify)):
    if (
        demo
        or os.getenv("CARESCALE_SELF_SERVICE") != "1"
        or not os.getenv("CARESCALE_LEGAL_VERSION")
        or not all(
            os.getenv(key, "").startswith("https://")
            for key in ("CARESCALE_TERMS_URL", "CARESCALE_PRIVACY_URL")
        )
    ):
        raise HTTPException(403, "Workspace registration is currently closed.")
    if not isinstance(identity[1], str) or not identity[1].strip():
        raise HTTPException(403, "Verify your email with the sign-in provider first.")
    return identity[0]


class Draft(Payload):
    step: int = Field(ge=1, le=5)
    draft: dict[str, str] = Field(max_length=24)


class Profile(Zone):
    role: Literal["care", "agency"]
    name: Name
    contact: Name
    email: EmailStr
    country: str
    currency: str
    city: Name | None = None
    street: Name | None = None
    postal: Name | None = None
    region: Name | None = None
    phone: str | None = Field(None, pattern=r"^\+[1-9][0-9]{6,14}$")
    website: HttpUrl | None = None
    units: Literal["km", "mi"]
    capacity: int | None = Field(None, ge=1, le=100000)
    enrolled: int = Field(default=0, ge=0)
    clients: int | None = Field(None, ge=0)
    program: Name | None = None
    priority: Name | None = None
    legal: Name


def existing(db, subject):
    return (
        query(db, "select id from users where subject=:s", s=subject).first()
        is not None
    )


@router.get("")
def load(subject=Depends(verified)):
    with engine.begin() as db:
        row = query(
            db, "select step,draft from setup_drafts where subject=:s", s=subject
        ).first()
        return dict(
            existing=existing(db, subject),
            legal=os.getenv("CARESCALE_LEGAL_VERSION"),
            terms=os.getenv("CARESCALE_TERMS_URL"),
            privacy=os.getenv("CARESCALE_PRIVACY_URL"),
            **(dict(row) if row else dict(step=1, draft={})),
        )


def serialize(db, subject):
    query(db, "select pg_advisory_xact_lock(hashtext(:s))", s=subject)


@router.post("")
def save(data: Draft, subject=Depends(verified)):
    if any(len(k) > 40 or len(v) > 500 for k, v in data.draft.items()):
        raise HTTPException(422, "Shorten the profile fields.")
    with engine.begin() as db:
        serialize(db, subject)
        if existing(db, subject):
            raise HTTPException(409, "Open your existing workspace.")
        query(
            db,
            """insert into setup_drafts(subject,step,draft) values(:s,:step,cast(:d as jsonb)->'draft')
            on conflict(subject) do update set step=excluded.step,draft=excluded.draft,updated=now()""",
            s=subject,
            step=data.step,
            d=data.model_dump_json(),
        )
    return {"saved": True}


@router.post("/complete")
def finish(data: Draft, subject=Depends(verified)):
    with engine.begin() as db:
        serialize(db, subject)
        if existing(db, subject):
            return {"existing": True}
        try:
            p = Profile.model_validate(
                {k: v.strip() for k, v in data.draft.items() if v.strip()}
            )
        except ValidationError as exc:
            raise HTTPException(422, "Check " + str(exc.errors()[0]["loc"][0])) from exc
        if (
            p.legal != os.getenv("CARESCALE_LEGAL_VERSION")
            or p.country not in COUNTRIES
            or p.currency not in CURRENCIES
        ):
            raise HTTPException(422, "Check country, currency and current terms.")
        if p.role == "care":
            if (
                not (p.street and p.city)
                or (p.country in {"US", "CA", "AU"} and not (p.region and p.postal))
                or (p.country == "GB" and not p.postal)
            ):
                raise HTTPException(422, "Complete your centre address.")
            if p.enrolled > (p.capacity or 0):
                raise HTTPException(422, "Enter a capacity covering current enrolment.")
            cid = provision(db, p.name, p.contact, subject, p.capacity or 1, p.zone)
            org = (
                query(
                    db,
                    """update centres set location=cast(:loc as jsonb),capacity=:cap,enrolled=:n where id=:id returning organisation""",
                    loc=p.model_dump_json(
                        include={
                            "country",
                            "street",
                            "region",
                            "city",
                            "postal",
                            "phone",
                            "program",
                            "currency",
                            "units",
                        }
                    ),
                    cap=p.capacity or 0,
                    n=p.enrolled,
                    id=cid,
                )
                .one()
                .organisation
            )
            query(
                db,
                "update centres set location=location||jsonb_build_object('language','en') where id=:c",
                c=cid,
            )
        else:
            org = (
                query(
                    db,
                    "insert into agencies(name) values(:name) returning id",
                    name=p.name,
                )
                .one()
                .id
            )
            query(
                db,
                "insert into users(subject,role,agency) values(:s,'admin',:a)",
                s=subject,
                a=org,
            )
            query(
                db,
                "insert into subscription_plans(agency,name,features) values(:a,'Standard',array['conversations'])",
                a=org,
            )
        uid = (
            query(
                db,
                "update users set display_name=:n where subject=:s returning id",
                n=p.contact,
                s=subject,
            )
            .one()
            .id
        )
        query(
            db,
            "insert into organisation_profiles(organisation,creator,profile,legal_version) values(:o,:u,cast(:p as jsonb),:v)",
            o=org,
            u=uid,
            p=p.model_dump_json(),
            v=p.legal,
        )
        query(db, "delete from setup_drafts where subject=:s", s=subject)
    return {"existing": False, "role": p.role}
