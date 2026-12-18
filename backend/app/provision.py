"""Trusted deployment operator provisioning, without public registration."""

import argparse

from .main import engine, query


def provision(db, business, owner, subject, capacity, zone):
    from .locations import NewLocation

    data = NewLocation(name=business, capacity=capacity, zone=zone)
    partition = (
        query(
            db,
            "insert into agencies(name,direct_business) values(:n,true) returning id",
            n=data.name,
        )
        .one()
        .id
    )
    query(
        db,
        "insert into subscription_plans(agency,name,features) values(:a,'Business',:features)",
        a=partition,
        features=[
            "conversations",
            "reports",
            "campaigns",
            "bulk",
            "tours",
            "automations",
            "copilot",
        ],
    )
    cid = (
        query(
            db,
            """insert into centres(agency,name,owner_name,capacity,enrolled,target,tier,zone)
        values(:a,:name,:o,:capacity,0,0,'Business',:zone) returning id""",
            a=partition,
            o=owner,
            **data.model_dump(),
        )
        .one()
        .id
    )
    query(
        db,
        "insert into users(agency,centre,subject,role) values(:a,:c,:s,'owner')",
        a=partition,
        c=cid,
        s=subject,
    )
    return cid


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for key in ("business", "owner", "subject", "zone"):
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--capacity", type=int, required=True)
    with engine.begin() as db:
        print(provision(db, **vars(parser.parse_args())))
