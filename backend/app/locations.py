"""CareScale business locations. Never accept a tenant scope from a form."""

from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator

from .growth import Payload, centre
from .main import Name, account, query, require, session

router = APIRouter(prefix="/api/v1/business", tags=["CareScale business"])
# ISO 3166-1 alpha-2 (tzdata iso3166.tab) and currency identifiers from ICU.
COUNTRIES = set(
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split()
)
CURRENCIES = set(
    "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL".split()
)


class Zone(Payload):
    zone: Name

    @model_validator(mode="after")
    def timezone_valid(self):
        try:
            ZoneInfo(self.zone)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Enter an IANA time zone") from exc
        return self


class NewLocation(Zone):
    name: Name
    capacity: int = Field(gt=0, le=100000)


class Location(Zone):
    program: Name | None = None
    capacity: int | None = Field(None, ge=1, le=100000)
    country: str
    region: Name | None = None
    city: Name
    street: Name | None = None
    postal: Name | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    currency: str
    language: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$", max_length=35)
    phone: str | None = Field(default=None, pattern=r"^\+[1-9][0-9]{6,14}$")
    radius: float | None = Field(default=None, gt=0, le=50000)
    units: Literal["km", "mi"]
    hours: dict[Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], str] = Field(
        default_factory=dict
    )

    @model_validator(mode="after")
    def valid(self):
        import re

        if self.country not in COUNTRIES or self.currency not in CURRENCIES:
            raise ValueError("Invalid country or currency")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Supply both coordinates")
        for interval in self.hours.values():
            if (
                not re.fullmatch(
                    r"(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d", interval
                )
                or interval[:5] >= interval[6:]
            ):
                raise ValueError("Invalid operating hours")
        return self


@router.get("")
def business(ctx=Depends(session)):
    db, u = ctx
    require(u, "staff", "owner")
    c = centre(ctx, u.centre)
    return dict(
        id=c.organisation,
        name=query(db, "select name from organisations where id=:id", id=c.organisation)
        .one()
        .name,
        independent=c.partner is None,
        partner_available=not query(
            db, "select direct_business from agencies where id=:a", a=u.agency
        )
        .one()
        .direct_business,
        manager=u.manager,
        managers=[r.id for r in query(db, "select location_managers() id")],
        locations=[
            dict(r)
            for r in query(
                db,
                "select location_id,location_name from location_memberships() order by location_name",
            )
        ],
        counts=dict(
            query(
                db,
                """select count(*) filter(where stage='New lead') enquiries,
      count(*) filter(where stage not in ('Lost','Enrolled') and follow_up<=(now() at time zone :z)::date) followups,
      count(*) filter(where stage='Enrolled') enrolled,count(*) total,
      (select count(*) from appointments where centre=:c and status in ('Scheduled','Confirmed') and starts>=now()) tours
      from leads where centre=:c""",
                c=c.id,
                z=c.zone,
            ).one()
        ),
    )


@router.post("/locations")
def add(data: NewLocation, ctx=Depends(session)):
    db, u = ctx
    require(u, "owner")
    return dict(
        query(
            db, "select add_location(:name,:capacity,:zone) id", **data.model_dump()
        ).one()
    )


@router.post("/location")
def update(data: Location, ctx=Depends(session)):
    db, u = ctx
    if not (u.role == "owner" or u.role == "staff" and u.manager):
        raise HTTPException(403, "Business manager required")
    if data.capacity is not None:
        require(u, "owner")
        if not query(
            db,
            "update centres set capacity=:n where id=:id and enrolled<=:n returning id",
            id=u.centre,
            n=data.capacity,
        ).first():
            raise HTTPException(422, "Capacity cannot be below enrolment")
    query(
        db,
        """update centres set zone=:z,
        location=(case when :preserve then location else location - 'program' end) || cast(:loc as jsonb)
        where id=:id""",
        preserve="program" not in data.model_fields_set,
        z=data.zone,
        loc=data.model_dump_json(
            exclude={"zone", "capacity"}
            | ({"program"} if "program" not in data.model_fields_set else set())
        ),
        id=u.centre,
    )
    query(
        db,
        "insert into location_audit(centre,actor,event) values(:c,:u,'Location updated')",
        c=u.centre,
        u=u.id,
    )
    return {"saved": True}


class Partnership(Payload):
    linked: bool
    confirm: Literal[True]


@router.post("/partner")
def partner(data: Partnership, ctx=Depends(account, scope="function")):
    db, u = ctx
    require(u, "owner")
    c = query(db, "select * from centres where id=:id for update", id=u.centre).one()
    if (
        (c.partner is not None) == data.linked
        or data.linked
        and query(db, "select direct_business from agencies where id=:a", a=u.agency)
        .one()
        .direct_business
    ):
        raise HTTPException(409, "Relationship unavailable")
    query(db, "select business_access_change(:c,:linked)", c=c.id, linked=data.linked)
    return {"saved": True}


class Manager(Payload):
    enabled: bool


@router.post("/manager/{uid}")
def manager(uid: UUID, data: Manager, ctx=Depends(session)):
    db, u = ctx
    require(u, "owner")
    if (
        not query(
            db, "select set_manager(:id,:enabled) id", id=uid, enabled=data.enabled
        )
        .one()
        .id
    ):
        raise HTTPException(404, "Staff member unavailable")
    return {"saved": True}


class Representative(Payload):
    representative: UUID
    agency: Name
    confirm: Literal[True]


@router.post("/connect")
def connect(data: Representative, ctx=Depends(session)):
    db, u = ctx
    require(u, "owner")
    if (
        not query(
            db,
            "select connect_partner(:rep,:label) ok",
            rep=data.representative,
            label=data.agency,
        )
        .one()
        .ok
    ):
        raise HTTPException(
            409, "Check the agency name, representative ID and current relationship"
        )
    return {"saved": True}
