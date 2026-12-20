from uuid import uuid4

from fastapi.testclient import TestClient

from app.dispatch import deadlines
from app.main import app, demo, engine, identify, text

assert demo
client = TestClient(app)


def auth(subject):
    return {"Authorization": "Bearer " + subject}


def centres(subject):
    return client.get("/api/v1/centres", headers=auth(subject)).json()["centres"]


def test_scope():
    assert client.get("/api/v1/centres").status_code == 401
    a, b = centres("admin")[:2]
    owner = "owner-" + a["id"]
    assert centres(owner) == [a]
    assert b not in centres("other")
    assert (
        client.post("/api/v1/centres", headers=auth(owner), json=a).status_code == 403
    )


def test_review():
    url = "/api/v1/tasks"
    admin = auth("admin")
    created = client.post(
        "/api/v1/centres",
        headers=admin,
        json=dict(
            name=str(uuid4()),
            owner_name="Test",
            capacity=10,
            enrolled=4,
            target=2,
            tier="Standard",
        ),
    )
    cid = created.json()["id"]
    try:
        owner = auth("owner-" + cid)

        def read(headers):
            return client.get(url, headers=headers).json()["tasks"]

        tasks = read(owner)
        assert len(tasks) == 11
        batch = dict(centres=[cid], template=tasks[0]["template"])
        assert client.post(url, headers=admin, json=batch).is_success
        assert len(read(owner)) == 11
        path = url + "/" + tasks[0]["id"]

        def act(headers, action):
            return client.post(
                path, headers=headers, json=dict(action=action, note="Written evidence")
            ).status_code

        assert (
            act(
                auth(
                    "owner-" + centres("admin")[0]["id"]
                    if centres("admin")[0]["id"] != cid
                    else "owner-" + centres("admin")[1]["id"]
                ),
                "Review",
            )
            == 404
        )
        assert act(owner, "Review") == 200
        assert act(owner, "Completed") == 403
        assert act(auth("other"), "Completed") == 404
        assert act(admin, "Rejected") == 200
        assert act(owner, "Review") == 200
        assert act(admin, "Completed") == 200
        assert act(admin, "Completed") == 409
        feed = "/api/v1/notifications"

        def notices(h):
            return client.get(feed, headers=h).json()

        assert len([n for n in notices(owner) if n["category"] == "Assigned"]) == 11
        assert notices(owner)[0]["category"] == "Approved"
        assert any(
            n["task"] == tasks[0]["id"] and n["category"] == "Submitted"
            for n in notices(admin)
        )
        notice = notices(owner)[0]["id"]
        for h in (admin, auth("other")):
            assert (
                client.post(feed + "/read", headers=h, json={"id": notice}).status_code
                == 404
            )
        assert client.post(
            feed + "/read", headers=owner, json={"id": notice}
        ).is_success
        assert notices(owner)[0]["seen"] and not notices(owner)[1]["seen"]
        assert client.post(feed + "/read", headers=owner, json={}).is_success
        assert all(n["seen"] for n in notices(owner))
        assert client.get("/api/v1/reports", headers=owner).status_code == 403
        assert (
            client.post(
                "/api/v1/settings", headers=owner, json={"report_tiers": ["Trial"]}
            ).status_code
            == 403
        )
        assert client.get("/api/v1/me", headers=owner).json()["name"] == "Test"
        assert client.post(
            "/api/v1/me",
            headers=owner,
            json=dict(name="Eva", appearance="dark", muted=[]),
        ).is_success
        assert client.get("/api/v1/me", headers=owner).json()["appearance"] == "dark"
        centre = centres("owner-" + cid)[0]
        assert client.post(
            "/api/v1/memberships/" + cid,
            headers=admin,
            json=dict(status="active", tier="Standard", agreement=["enrollments"]),
        ).is_success
        centre.update(tier="Premium", enrolled=5)
        assert (
            client.post(
                "/api/v1/centres/" + cid, headers=admin, json=centre
            ).status_code
            == 403
        )
        assert client.post(
            "/api/v1/centres/" + cid + "/services",
            headers=owner,
            json=dict(services=["enrollments"], zone="UTC"),
        ).is_success
        assert client.post(
            "/api/v1/centres/" + cid, headers=admin, json=centre
        ).is_success
        assert {n["category"] for n in notices(owner)} >= {"Enrollment", "Membership"}
        assert [
            r["id"] for r in client.get("/api/v1/reports", headers=owner).json()
        ] == [cid]
        for h in [admin, owner]:
            assert (
                next(t for t in read(h) if t["id"] == tasks[0]["id"])["status"]
                == "Completed"
            )
        with engine.begin() as db:
            db.execute(
                text("update tasks set due=current_date-1 where id=:id"),
                dict(id=tasks[1]["id"]),
            )
        deadlines(engine)
        deadlines(engine)
        assert len([n for n in notices(owner) if n["category"] == "Overdue"]) == 1
    finally:
        with engine.begin() as db:
            for table in ["events", "tasks", "users"]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_invitation():
    cid = centres("admin")[0]["id"]
    user = str(uuid4())
    email = "invite@example.org"
    payload = dict(centre=cid, role="staff", email=email)
    assert (
        client.post(
            "/api/v1/users/invite",
            headers=auth("owner-" + centres("admin")[1]["id"]),
            json=payload,
        ).status_code
        == 403
    )
    code = client.post(
        "/api/v1/users/invite", headers=auth("admin"), json=payload
    ).json()
    try:
        app.dependency_overrides[identify] = lambda: (user, "wrong@example.org")
        assert client.post("/api/v1/users/accept", json=code).status_code == 403
        app.dependency_overrides[identify] = lambda: (user, email)
        assert client.post("/api/v1/users/accept", json=code).is_success
        assert [c["id"] for c in centres(user)] == [cid]
        assert client.post("/api/v1/users/accept", json=code).status_code == 403
    finally:
        app.dependency_overrides.clear()
        with engine.begin() as db:
            db.execute(text("delete from users where subject=:s"), dict(s=user))


def test_independent_owner():
    centre = centres("admin")[0]
    url = "/api/v1/auth/demo-owner"
    path = url + "/" + centre["id"]
    assert client.get(path, headers=auth("other")).status_code == 404
    assert client.post(url, json={"code": "admin"}).status_code == 401
    code = client.get(path, headers=auth("admin")).json()
    token = client.post(url, json=code).json()["token"]
    assert centres(token) == [centre]
    assert client.get(path, headers=auth(token)).status_code == 403


def test_growth_boundaries():
    admin = auth("admin")
    cid = client.post(
        "/api/v1/centres",
        headers=admin,
        json=dict(
            name=str(uuid4()),
            owner_name="Owner",
            capacity=1,
            enrolled=0,
            target=1,
            tier="Premium",
        ),
    ).json()["id"]
    owner = auth("owner-" + cid)
    other = auth("other")

    def post(path, body, h=owner):
        return client.post("/api/v1/" + path, json=body, headers=h)

    def get(path, h=owner):
        return client.get("/api/v1/" + path, headers=h)

    try:
        assert get("acquisition").status_code == 403
        assert get("acquisition", other).json()["prospects"] == []
        assert get("growth?centre_id=" + cid, other).status_code == 404
        assert get("growth", other).json()["leads"] == []
        other_centre = next(c for c in centres("admin") if c["id"] != cid)
        foreign = auth("owner-" + other_centre["id"])
        assert get("growth?centre_id=" + cid, foreign).status_code == 404
        campaign = dict(
            name="Open day", spend=80, status="Active", budget=100, contribution=120
        )
        assert post("acquisition/campaigns", campaign).status_code == 403
        assert post("campaigns", dict(**campaign, centre=cid), admin).status_code == 403
        route = "centres/" + cid + "/services"
        grant = dict(services=["leads"], zone="Africa/Lagos")
        assert post(route, grant, admin).status_code == 403
        assert post(route, grant, foreign).status_code == 404
        assert post(route, grant).is_success
        assert (
            post(
                "leads",
                dict(centre=cid, name="Pat", email="pat@example.org", source="Visit"),
                admin,
            ).status_code
            == 403
        )
        assert post(
            "memberships/" + cid,
            dict(status="active", tier="Premium", agreement=["leads"]),
            admin,
        ).is_success
        assert post("campaigns", dict(**campaign, centre=cid)).status_code == 409
        event = post("campaigns", dict(campaign, centre=cid, status="Paused")).json()[
            "id"
        ]
        data = dict(
            name="Test",
            email="example@example.org",
            source="Open day",
            centre=cid,
            campaign=event,
        )
        assert post("leads", data, foreign).status_code == 404
        assert (
            post("leads", dict(data, centre=other_centre["id"]), foreign).status_code
            == 404
        )
        assert (
            post(
                "leads",
                dict(
                    data,
                    campaign=get("acquisition", admin).json()["acquisition_campaigns"][
                        0
                    ]["id"],
                ),
            ).status_code
            == 404
        )
        lead = post("leads", data, admin).json()["id"]
        assert post("leads", data).status_code == 409
        second = post("leads", dict(data, email="second@example.org")).json()["id"]
        message = dict(centre=cid, lead=lead, direction="Inbound", body="Tour request")
        assert post("conversations", message, admin).status_code == 403
        assert (
            post(
                "conversations", dict(message, centre=other_centre["id"]), foreign
            ).status_code
            == 404
        )
        assert post("conversations", message).is_success
        booking = dict(centre=cid, lead=lead, starts="2030-05-01T10:00:00+01:00")
        aid = post("appointments", booking).json()["id"]
        assert (
            post(
                "appointments",
                dict(booking, lead=second, starts="2030-05-01T09:15:00Z"),
            ).status_code
            == 409
        )
        assert post(
            "appointments", dict(booking, id=aid, status="Completed")
        ).is_success
        enrollment = dict(
            centre=cid,
            stage="Enrolled",
            program="Preschool",
            start_date="2030-06-01",
            revenue=500,
        )
        assert post("leads/" + lead, enrollment, admin).status_code == 403
        assert post("leads/" + lead, enrollment).is_success
        assert post("leads/" + lead, enrollment).status_code == 409
        assert post("leads/" + second, enrollment).status_code == 409
        result = get("growth?centre_id=" + cid, admin).json()
        assert result == get("growth").json()
        assert result["metrics"]["conversion"] == 50
        assert result["metrics"]["tour_conversion"] == 100
        assert len(result["messages"]) == 1
        assert float(result["campaigns"][0]["roi"]) == 50
        batch = dict(
            centre=cid, content="name,email,source\nAlice,alice@example.org,Direct"
        )
        assert post("imports/parent-leads", batch, foreign).status_code == 404
        assert (
            post(
                "imports/parent-leads",
                dict(
                    batch, content=batch["content"] + "\nBob,example@example.org,Direct"
                ),
            ).status_code
            == 409
        )
        assert post("imports/parent-leads", batch).json() == {"imported": 1}
        follow = dict(centre=cid, ids=[second], follow_up="2030-01-02")
        assert post("follow-ups", follow, foreign).status_code == 404
        assert post("follow-ups", follow).is_success
        assert centres("owner-" + cid)[0]["enrolled"] == 1
        assert not any(
            item["id"] == lead for item in get("growth", foreign).json()["leads"]
        )
    finally:
        with engine.begin() as db:
            for table in [
                "lead_activities",
                "messages",
                "appointments",
                "enrollments",
                "leads",
                "campaigns",
                "tasks",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_access_boundaries():
    from datetime import datetime, timedelta, timezone

    from app.membership import evaluate

    end = datetime.now(timezone.utc)
    record = dict(
        paid_until=end,
        status="cancelled",
        features=["reports"],
        overrides={},
        grace_days=2,
        export_days=1,
    )
    assert evaluate(record, end - timedelta(seconds=1))["active"]
    assert evaluate(record, end)["effective"] == "grace"
    assert not evaluate(record, end + timedelta(days=2))["active"]
    assert not evaluate(record, end + timedelta(days=3))["export_until"]
    assert not evaluate(dict(record, status="suspended"), end)["active"]


def test_plan_lifecycle():
    from datetime import datetime, timedelta, timezone

    def post(path, data, subject="admin"):
        return client.post("/api/v1/" + path, headers=auth(subject), json=data)

    def get(path, subject):
        return client.get("/api/v1/" + path, headers=auth(subject))

    plan = dict(name="Flex " + str(uuid4()), features=["reports", "tours"])
    uid = post("plans", plan).json()["id"]
    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Eva",
            tier=plan["name"],
            capacity=10,
            enrolled=4,
            target=2,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    path = "memberships/" + cid
    start = datetime.now(timezone.utc)
    try:
        assert post("plans", plan, owner).status_code == 403
        assert post("plans", {**plan, "id": uid}, "other").status_code == 404
        assert get("reports", owner).is_success
        assert post(
            "plans", dict(id=uid, name=plan["name"] + " Plus", features=["bulk"])
        ).is_success
        assert get("reports", owner).status_code == 403
        assert get("growth", owner).json()["campaigns"] == []
        assert (
            post(
                "campaigns",
                dict(centre=cid, name="Closed", status="Active", spend=10),
                owner,
            ).status_code
            == 403
        )
        base = dict(tier="Standard", status="active", overrides={"reports": True})
        assert post(path, base, owner).status_code == 403
        assert post(path, base, "other").status_code == 404
        assert post(path, base).is_success
        assert get("reports", owner).is_success
        assert post(path, dict(base, status="cancelled")).status_code == 422
        assert post(
            path,
            dict(
                base,
                status="trialing",
                paid_until=(start + timedelta(days=2)).isoformat(),
            ),
        ).is_success
        assert get("tasks", owner).is_success
        cancelled = dict(
            base,
            status="cancelled",
            paid_until=(start - timedelta(hours=1)).isoformat(),
            export_days=3,
        )
        assert post(path, dict(cancelled, grace_days=2)).json()["effective"] == "grace"
        assert get("growth", owner).is_success
        assert post(path, cancelled).json()["effective"] == "expired"
        for route in ("growth", "reports", "tasks", "notifications", "centres"):
            assert get(route, owner).status_code == 403
        archive = get("memberships/export/archive", owner).json()
        assert len(archive["tasks"]) == 11 and all(
            t["centre"] == cid for t in archive["tasks"]
        )
        assert post(path, dict(base, status="suspended")).is_success
        assert get("memberships/export/archive", owner).status_code == 403
        assert get("memberships", owner).json()["history"] == []
        assert not get("me", owner).json()["active"]
        assert post(path, dict(base, reconcile=True)).status_code == 422
        assert post(
            path, dict(base, reconcile=True, external_id=str(uuid4()))
        ).is_success
        assert get("growth", owner).is_success
        overview = get("memberships", "admin").json()
        assert any(h["centre"] == cid for h in overview["history"])
        assert (
            next(m for m in overview["subscriptions"] if m["centre"] == cid)[
                "sync_status"
            ]
            == "manually reviewed"
        )
    finally:
        with engine.begin() as db:
            for table in ("tasks", "users"):
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))
            db.execute(
                text("delete from membership_history where snapshot->>'id'=:uid"),
                dict(uid=uid),
            )
            db.execute(
                text("delete from subscription_plans where id=:uid"), dict(uid=uid)
            )


def test_team_evidence_and_recurrence():
    def post(path, body, who="admin"):
        return client.post("/api/v1/" + path, json=body, headers=auth(who))

    def get(path, who):
        return client.get("/api/v1/" + path, headers=auth(who))

    foreign = "owner-" + centres("admin")[0]["id"]
    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Eva",
            tier="Premium",
            capacity=10,
            enrolled=4,
            target=2,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    try:
        payload = dict(centre=cid, email="team@example.org", role="staff")
        assert (
            post("users/invite", dict(payload, role="agent"), owner).status_code == 403
        )
        code = post("users/invite", payload, owner).json()["code"]
        pending = get("team", owner).json()["pending"][0]["id"]
        assert post("team/" + pending + "/revoke", {}, foreign).status_code == 404
        assert post("team/" + pending + "/revoke", {}, owner).is_success
        claim = dict(name="Jamie", email=payload["email"], code=code)
        assert post("auth/demo-join", claim).status_code == 403
        claim["code"] = post("users/invite", payload, owner).json()["code"]
        personal = post("auth/demo-join", claim).json()
        assert post("auth/demo-join", claim).status_code == 403
        member = post("auth/demo-owner", personal).json()["token"]
        uid = get("centres", member).json()["user_id"]
        assert get("team", member).status_code == 403
        work = dict(
            centre=cid,
            assignee=uid,
            title="Weekly update",
            priority="Urgent",
            due="2030-01-05",
            cadence="Weekly",
        )
        assert post("work", work, owner).status_code == 403
        assert post("work", dict(work, centre=foreign[6:])).status_code == 422
        tid = post("work", work).json()["id"]
        assert (
            post("tasks/" + tid, dict(action="Review", note="Test"), owner).status_code
            == 403
        )
        pdf = b"%PDF-1.4\n%%EOF"

        def upload(who, content):
            return client.post(
                "/api/v1/documents/" + cid + "?filename=note.pdf&task=" + tid,
                headers=auth(who),
                content=content,
            )

        assert upload(foreign, pdf).status_code == 403
        assert upload(member, b"fake").status_code == 422
        doc = upload(member, pdf).json()["id"]
        assert upload(member, pdf).status_code == 409
        for role in (foreign, "other"):
            assert get("documents/" + doc, role).status_code == 404
        assert get("documents/" + doc, "admin").content == pdf
        assert post("tasks/" + tid, dict(action="Completed", note="Ok")).is_success
        assert (
            post("tasks/" + tid, dict(action="Completed", note="Ok")).status_code == 409
        )
        following = [
            t for t in get("tasks", owner).json()["tasks"] if t["previous_task"] == tid
        ]
        assert len(following) == 1 and following[0]["due"] == "2030-01-12"
        assert (
            post("team/" + uid + "/access", dict(disabled=True), foreign).status_code
            == 404
        )
        assert post("team/" + uid + "/access", dict(disabled=True), owner).is_success
        assert get("documents", member).status_code == 403
        assert post("team/" + uid + "/access", dict(disabled=False), owner).is_success
        assert get("documents", member).is_success
    finally:
        with engine.begin() as db:
            for table in ["documents", "events", "tasks", "invitations", "users"]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_branding_and_analytics():
    owner = auth("owner-" + centres("admin")[0]["id"])
    url = "/api/v1/analytics?start=2000-01-01&end=2100-01-01"
    assert (
        client.get(
            url + "&centre_id=" + centres("admin")[1]["id"], headers=owner
        ).status_code
        == 404
    )
    rows = client.get(url, headers=owner).json()
    assert len(rows) == 1 and rows[0]["conversions"] >= 1
    assert (
        client.post(
            "/api/v1/branding", headers=owner, json=dict(brand_name="Other")
        ).status_code
        == 403
    )
    other = auth("other")
    assert (
        client.post(
            "/api/v1/branding", headers=other, json=dict(logo="bad")
        ).status_code
        == 422
    )
    assert client.post(
        "/api/v1/branding",
        headers=other,
        json=dict(brand_name="Workshop", accent="Ocean"),
    ).is_success
    assert client.get("/api/v1/me", headers=other).json()["brand_name"] == "Workshop"
    assert client.get("/api/v1/me", headers=owner).json()["brand_name"] != "Workshop"


def test_signed_auth(monkeypatch):
    import time
    from types import SimpleNamespace

    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    from app import main

    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(main, "demo", False)
    monkeypatch.setattr(main, "issuer", "https://issuer.example.org")
    monkeypatch.setenv("WEB_ORIGIN", "https://workspace.example.org")
    monkeypatch.setattr(
        main,
        "keys",
        SimpleNamespace(
            get_signing_key_from_jwt=lambda raw: SimpleNamespace(
                key=private.public_key()
            )
        ),
    )
    claims = dict(
        sub="admin",
        azp="https://workspace.example.org",
        iss=main.issuer,
        exp=int(time.time()) + 120,
        nbf=int(time.time()) - 60,
    )

    def status(token):
        return client.get("/api/v1/me", headers=auth(token)).status_code

    assert status(jwt.encode(claims, private, algorithm="RS256")) == 200
    for invalid in (
        dict(iss="https://other.example.org"),
        dict(azp="https://other.example.org"),
        dict(exp=0),
        dict(sts="pending"),
    ):
        assert (
            status(jwt.encode({**claims, **invalid}, private, algorithm="RS256")) == 401
        )
    assert status("admin") == 401
    assert status(jwt.encode(claims, "a" * 48, algorithm="HS256")) == 401


def test_signed_automation(monkeypatch):
    import hmac
    import time

    from cryptography.fernet import Fernet

    from app import automation

    monkeypatch.setenv("INTEGRATION_KEY", Fernet.generate_key().decode())

    def post(path, data, who="admin"):
        return client.post("/api/v1/" + path, json=data, headers=auth(who))

    def runs():
        return [
            r
            for r in client.get("/api/v1/automations", headers=auth("admin")).json()[
                "runs"
            ]
            if r["centre"] == cid
        ]

    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Eva",
            tier="Premium",
            capacity=10,
            enrolled=4,
            target=2,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    route = "centres/" + cid + "/services"
    config = dict(centre=cid, provider="Lead webhook", action="configure")
    try:
        assert post("integrations", config, owner).status_code == 403
        assert post("integrations", config, "other").status_code == 404
        assert post("integrations", config).status_code == 403
        grants = ["leads", "tours", "enrollments"]
        assert post(route, dict(zone="UTC", services=grants), owner).is_success
        assert post(
            "memberships/" + cid,
            dict(status="active", tier="Premium", agreement=grants),
        ).is_success
        for k in ["inquiry", "stale", "tour", "target"]:
            res = post(
                "automations/" + cid + "/" + k,
                dict(
                    enabled=True,
                    title="Call parent",
                    priority="Urgent" if k == "stale" else "High",
                ),
            )
            assert res.is_success, res.text
        info = post("integrations", config).json()
        key = info["signing_key"]
        assert key not in client.get("/api/v1/integrations", headers=auth("admin")).text
        raw = b'{"name":"Eva","email":"eva@example.org"}'
        stamp = str(int(time.time()))

        def send(event, secret=key):
            sig = hmac.digest(
                secret.encode(), (stamp + "." + event + ".").encode() + raw, "sha256"
            ).hex()
            return client.post(
                "/api/v1/webhooks/lead/" + info["id"],
                content=raw,
                headers={
                    "X-Levels-Timestamp": stamp,
                    "X-Levels-Event": event,
                    "X-Levels-Signature": sig,
                },
            )

        event = str(uuid4())
        assert send(event, "wrong").status_code == 401
        assert send(event).json()["queued"]
        assert not send(event).json()["queued"]
        automation.process(engine)
        assert {r["kind"] for r in runs() if r["state"] == "Completed"} == {
            "target",
            "webhook",
            "inquiry",
        }, runs()
        with engine.begin() as db:
            db.execute(
                text(
                    "update automation_runs set next_try=now(),attempts=4 where centre=:c and kind='stale'"
                ),
                dict(c=cid),
            )
        with monkeypatch.context() as patch:

            def fail(*args):
                raise RuntimeError()

            patch.setattr(automation, "apply", fail)
            automation.process(engine)
        retry = "automations/retry/" + next(
            r["id"] for r in runs() if r["state"] == "Failed"
        )
        assert post(retry, {}, "other").status_code == 404
        assert post(retry, {}).is_success
        automation.process(engine)
        assert len(runs()) == 4
        assert len({r["task"] for r in runs() if r["task"]}) == 1
        assert all(r["state"] == "Completed" for r in runs()), runs()
        task = next(r["task"] for r in runs() if r["kind"] == "stale")
        tasks = client.get("/api/v1/tasks", headers=auth(owner)).json()["tasks"]
        assert any(t["id"] == task and t["priority"] == "Urgent" for t in tasks)
        with engine.begin() as db:
            lead = str(
                db.scalar(text("select id from leads where centre=:c"), dict(c=cid))
            )
        booking = dict(centre=cid, lead=lead, starts="2031-01-01T10:00:00Z")
        aid = post("appointments", booking, owner).json()["id"]
        assert post(
            "appointments", dict(booking, id=aid, status="Completed"), owner
        ).is_success
        automation.process(engine)
        assert any(r["kind"] == "tour" and r["state"] == "Completed" for r in runs()), (
            runs()
        )
        assert send(str(uuid4())).is_success
        assert post(route, dict(zone="UTC", services=[]), owner).is_success
        automation.process(engine)
        assert runs()[0]["state"] == "Skipped"
        assert send(str(uuid4())).status_code == 403
    finally:
        with engine.begin() as db:
            for table in [
                "events",
                "appointments",
                "lead_activities",
                "leads",
                "tasks",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_messaging(monkeypatch):
    import hmac
    import json
    import time
    from uuid import UUID

    from app import messaging

    def post(path, data, who="admin"):
        return client.post("/api/v1/" + path, json=data, headers=auth(who))

    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Ella",
            tier="Premium",
            capacity=12,
            enrolled=1,
            target=4,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    foreign = "owner-" + next(c["id"] for c in centres("admin") if c["id"] != cid)

    def inbox(who=owner):
        return client.get("/api/v1/inbox?centre_id=" + cid, headers=auth(who)).json()

    try:
        assert post(
            "centres/" + cid + "/services", dict(services=["leads"], zone="UTC"), owner
        ).is_success
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", agreement=["leads"]),
        ).is_success
        assert post(
            "automations/" + cid + "/stale",
            dict(enabled=True, title="Call parent", priority="High"),
        ).is_success
        lid = post(
            "leads",
            dict(
                centre=cid,
                name="Alex",
                email="demo@example.org",
                phone="+12025550142",
                source="Website",
            ),
            owner,
        ).json()["id"]
        ref = dict(centre=cid, lead=lid)

        def message(**kw):
            return (
                dict(
                    ref,
                    body="Tour enquiry",
                    direction="Outbound",
                    event_id=str(uuid4()),
                    channel="SMS",
                )
                | kw
            )

        msg = message()
        assert post("inbox/messages", msg, foreign).status_code == 404
        assert post("inbox/messages", msg, "other").status_code == 404
        assert post("inbox/messages", msg).status_code == 403
        assert post("inbox/messages", msg, owner).status_code == 403
        consent = dict(ref, action="consent", sms=True, email=True, body="Demo form")
        assert post("inbox/thread", consent, owner).is_success
        assert post(
            "inbox/settings/" + cid,
            dict(sms_cost="0.02", phone="+12025550100", daily_limit=3),
            owner,
        ).is_success
        user = client.get("/api/v1/centres", headers=auth(owner)).json()["user_id"]
        assert post(
            "inbox/thread", dict(ref, action="assign", assignee=user), owner
        ).is_success
        assert inbox()["threads"][0]["assignee"] == user
        assert post(
            "inbox/thread", dict(ref, action="note", body="Check schedule"), owner
        ).is_success
        assert post("inbox/thread", dict(ref, action="archive"), owner).is_success
        assert inbox()["threads"][0]["archived"]
        with engine.begin() as db:
            assert (
                db.scalar(
                    text(
                        "select state from automation_runs where centre=:c and kind='stale'"
                    ),
                    dict(c=cid),
                )
                == "Pending"
            )
        key = "x" * 40
        monkeypatch.setenv("DEMO_MESSAGE_KEY_" + UUID(cid).hex, key)

        def incoming(body="Interested", event=None, secret=key):
            raw = json.dumps(
                dict(
                    channel="SMS",
                    contact="+12025550142",
                    event_id=event or str(uuid4()),
                    body=body,
                )
            ).encode()
            stamp = str(int(time.time()))
            signature = hmac.digest(
                secret.encode(), (stamp + "." + cid + ".").encode() + raw, "sha256"
            ).hex()
            return client.post(
                "/api/v1/inbox/demo-webhook/" + cid,
                content=raw,
                headers={"X-Levels-Timestamp": stamp, "X-Levels-Signature": signature},
            )

        assert incoming(secret="wrong").status_code == 401
        event = str(uuid4())
        assert incoming(event=event).is_success
        assert incoming(event=event).json()["duplicate"]
        notices = client.get("/api/v1/notifications", headers=auth(owner)).json()
        assert any(
            n["parent_lead"] == lid and n["message"] == "Demo SMS received"
            for n in notices
        )
        with engine.begin() as db:
            assert (
                db.scalar(
                    text(
                        "select state from automation_runs where centre=:c and kind='stale'"
                    ),
                    dict(c=cid),
                )
                == "Skipped"
            )
        assert inbox()["threads"][0]["unread"] == 1
        messages = client.get("/api/v1/growth", headers=auth(owner)).json()["messages"]
        pos = max(m["position"] for m in messages)
        assert post(
            "inbox/thread", dict(ref, action="read", position=pos), owner
        ).is_success
        assert inbox()["threads"][0]["unread"] == 0
        assert inbox("admin")["threads"][0]["unread"] == 1
        assert not inbox()["threads"][0]["archived"]
        assert post("inbox/messages", msg, owner).json()["status"] == "Simulated"
        assert post("inbox/messages", msg, owner).json()["duplicate"]
        assert (
            post("inbox/messages", message(fail=True), owner).json()["status"]
            == "Failed"
        )
        assert (
            post("inbox/messages", message(channel="Email"), owner).json()["status"]
            == "Simulated"
        )
        assert post("inbox/messages", message(), owner).status_code == 429
        assert inbox()["usage"][0]["failed"] == 1
        assert post(
            "inbox/thread", dict(ref, action="task", body="Call Alex"), owner
        ).is_success
        assert inbox()["tasks"][0]["lead"] == lid
        assert (
            post(
                "inbox/thread",
                dict(ref, action="assign", assignee=centres("admin")[0]["id"]),
                owner,
            ).status_code
            == 422
        )
        assert incoming("STOP").is_success
        assert post("inbox/thread", consent, owner).status_code == 409
        assert post("inbox/messages", message(), owner).status_code == 403
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", overrides={"conversations": False}),
        ).is_success
        assert inbox()["threads"] == []
        assert (
            client.get("/api/v1/growth?centre_id=" + cid, headers=auth("admin")).json()[
                "messages"
            ]
            == []
        )
        assert incoming().status_code == 403
        monkeypatch.setattr(messaging, "demo", False)
        assert incoming().status_code == 404
        assert post("inbox/messages", message(), owner).status_code == 403
    finally:
        with engine.begin() as db:
            for table in [
                "events",
                "messages",
                "lead_activities",
                "tasks",
                "leads",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_communication_workflows():
    from datetime import datetime, timedelta, timezone

    from app.workflows import process_messages

    def post(path, data, who="admin"):
        return client.post("/api/v1/" + path, json=data, headers=auth(who))

    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Rae",
            tier="Premium",
            capacity=15,
            enrolled=1,
            target=4,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    route = "workflows/" + cid

    def get(path=route, who=owner):
        return client.get("/api/v1/" + path, headers=auth(who))

    def jobs():
        return {j["kind"]: j for j in get().json()["jobs"]}

    def run():
        process_messages(engine)

    try:
        assert get().is_success
        assert get(who="admin").status_code == 403
        assert get(who="other").status_code == 404
        rules = {r["kind"]: r for r in get().json()["rules"]}

        def enable(k, **opts):
            r = rules[k]
            body = (
                dict(
                    body=r["body"],
                    enabled=True,
                    delay_minutes=r["delay_minutes"],
                    channel="SMS",
                )
                | opts
            )
            return post(route + "/" + k, body, owner)

        for invalid in [
            "#price#",
            "#parent_first_name",
            "{{parent_first_name}}",
            "#Parent_Name#",
        ]:
            assert enable("welcome", body=invalid).status_code == 422
        assert enable("welcome", destinations=[cid]).status_code == 403
        for k in [
            "welcome",
            "followup",
            "confirmation",
            "reminder",
            "posttour",
            "waitlist",
            "pending",
            "enrolled",
        ]:
            assert enable(k).is_success
        assert enable("invite").status_code == 422
        person = dict(
            centre=cid,
            name="Rory Test",
            phone="+12025550140",
            email="rory@example.org",
            source="Website",
            sms_consent=True,
            evidence="Fictional form",
        )
        lid = post("leads", person, owner).json()["id"]
        assert post("leads", person, owner).status_code == 409
        ref = dict(centre=cid, lead=lid)
        assert len(get(route + "/templates/" + lid).json()) == 15
        assert set(jobs()) == {"welcome", "followup"}
        hour = datetime.now(timezone.utc).hour
        start = 1 if hour == 0 else 0
        assert post(
            "inbox/settings/" + cid, dict(opens=start, closes=start + 1), owner
        ).is_success
        run()
        assert jobs()["welcome"]["reason"] == "Outside messaging hours", jobs()
        assert post("inbox/settings/" + cid, {}, owner).is_success
        with engine.begin() as db:
            db.execute(
                text(
                    "update scheduled_messages set due=now() where centre=:c and kind='welcome'"
                ),
                dict(c=cid),
            )
        run()
        run()
        assert jobs()["welcome"]["state"] == "Simulated", jobs()
        messages = get("growth").json()["messages"]
        assert (
            len(messages) == 1
            and "Hi Rory" in messages[0]["body"]
            and "STOP" in messages[0]["body"]
        )
        assert post(
            "inbox/messages",
            dict(
                ref,
                body="Can we visit?",
                event_id=str(uuid4()),
                direction="Inbound",
                channel="SMS",
            ),
            owner,
        ).is_success
        assert jobs()["followup"]["state"] == "Cancelled"
        booking = dict(
            ref, starts=(datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
        )
        aid = post("appointments", booking, owner).json()["id"]
        run()
        assert jobs()["confirmation"]["state"] == "Simulated", jobs()
        assert jobs()["reminder"]["state"] == "Scheduled"
        assert post(
            "appointments", dict(booking, id=aid, status="Completed"), owner
        ).is_success
        assert jobs()["reminder"]["state"] == "Cancelled"
        for stage in ["Waitlisted", "Enrollment pending"]:
            assert post("leads/" + lid, dict(centre=cid, stage=stage), owner).is_success
        assert jobs()["waitlist"]["state"] == "Cancelled"
        assert post(
            "leads/" + lid,
            dict(
                centre=cid,
                stage="Enrolled",
                program="Toddlers",
                revenue=450,
                start_date="2031-02-01",
            ),
            owner,
        ).is_success
        run()
        assert jobs()["pending"]["state"] == "Cancelled"
        assert jobs()["enrolled"]["state"] == "Simulated", jobs()
        assert sum(j["state"] == "Simulated" for j in jobs().values()) == 3
        assert post(
            "centres/" + cid + "/services",
            dict(services=["conversations"], zone="UTC"),
            owner,
        ).is_success
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", agreement=["conversations"]),
        ).is_success
        rule = dict(
            enabled=True,
            channel="Email",
            delay_minutes=0,
            body="Agency welcome, #parent_first_name#",
        )
        assert (
            post(
                route + "/welcome", dict(rule, destinations=[str(uuid4())])
            ).status_code
            == 404
        )
        assert post(route + "/welcome", rule).is_success
        alt = dict(
            person,
            sms_consent=False,
            email_consent=True,
            email="elle@example.org",
            name="Elle",
            phone=None,
        )
        alt_id = post("leads", alt, owner).json()["id"]
        assert post(
            "centres/" + cid + "/services", dict(services=[], zone="UTC"), owner
        ).is_success
        run()
        assert any(
            j["name"] == "Elle" and j["state"] == "Cancelled"
            for j in get().json()["jobs"]
        )
        assert not any(m["lead"] == alt_id for m in get("growth").json()["messages"])
        assert enable("welcome", channel="Email").is_success
        assert post(
            "leads", dict(alt, name="Kay", email="kay@example.org"), owner
        ).is_success
        run()
        assert any(
            m["channel"] == "Email" and "Hi Kay" in m["body"]
            for m in get("growth").json()["messages"]
        )
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", overrides={"automations": False}),
        ).is_success
        assert get().status_code == 403
        assert enable("welcome").status_code == 403
    finally:
        with engine.begin() as db:
            for table in [
                "events",
                "messages",
                "appointments",
                "enrollments",
                "lead_activities",
                "tasks",
                "leads",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_copilot():
    def post(path, data, who="admin"):
        return client.post("/api/v1/" + path, json=data, headers=auth(who))

    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Jo",
            tier="Premium",
            capacity=15,
            enrolled=1,
            target=4,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    route = "copilot/" + cid

    def get(path=route, who=owner):
        return client.get("/api/v1/" + path, headers=auth(who))

    try:
        assert get().json()["mode"] == "Manual"
        lid = post(
            "leads",
            dict(
                centre=cid,
                name="Test Family",
                email="demo@example.org",
                source="Website",
            ),
            owner,
        ).json()["id"]
        generate = route + "/draft/" + lid
        assert post(generate, {}, owner).status_code == 403
        config = dict(
            mode="Copilot",
            facts={"pricing": "Tuition is 450 per month."},
            monthly_limit=4,
        )
        assert post(route, config, owner).status_code == 422
        config["verified"] = True
        assert post(route, config, "other").status_code == 404
        assert post(route, config).status_code == 403
        assert post(route, dict(config, mode="Autopilot"), owner).status_code == 422
        assert post(route, config, owner).is_success

        def ask(body):
            assert post(
                "inbox/messages",
                dict(
                    centre=cid,
                    lead=lid,
                    channel="Email",
                    direction="Inbound",
                    body=body,
                    event_id=str(uuid4()),
                ),
                owner,
            ).is_success

        ask("How much is tuition? Are spaces available?")
        draft = post(generate, {}, owner).json()
        assert (
            "450" in draft["suggestion"]
            and "confirm availability" in draft["suggestion"]
        )
        assert len(get("growth").json()["messages"]) == 1
        review = route + "/review/" + draft["id"]
        body = dict(action="approve", channel="Email", body="Edited reply")
        assert post(review, body, owner).status_code == 403
        assert post(
            "inbox/thread",
            dict(
                centre=cid,
                lead=lid,
                action="consent",
                email=True,
                body="Fictional consent",
            ),
            owner,
        ).is_success
        ask("Can I schedule a tour?")
        assert post(review, body, owner).status_code == 409
        assert post(review, dict(action="dismiss"), owner).is_success
        draft = post(generate, {}, owner).json()
        assert draft["intent"] == "Tour request"
        review = route + "/review/" + draft["id"]
        assert post(review, body, owner).is_success
        assert post(review, body, owner).status_code == 404
        messages = get("growth").json()["messages"]
        assert (
            len(messages) == 3
            and messages[0]["assisted"]
            and messages[0]["body"] == "Edited reply"
        )
        assert get().json()["usage"] == dict(generated=2, approved=1, dismissed=1)
        assert post(
            "centres/" + cid + "/services",
            dict(services=["conversations"], zone="UTC"),
            owner,
        ).is_success
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", agreement=["conversations"]),
        ).is_success
        draft = post(generate, {}).json()
        assert post(route + "/review/" + draft["id"], body, owner).status_code == 404
        assert post(route, config, owner).is_success
        assert post(route + "/review/" + draft["id"], body).status_code == 409
        assert post(generate, {}, owner).is_success
        assert post(generate, {}, owner).status_code == 429
        assert post(
            "memberships/" + cid,
            dict(tier="Premium", status="active", overrides={"copilot": False}),
        ).is_success
        assert get().status_code == 403
    finally:
        with engine.begin() as db:
            for table in [
                "events",
                "messages",
                "lead_activities",
                "tasks",
                "leads",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_agents_sdk_copilot(monkeypatch):
    import json

    import httpx
    import openai

    from app import copilot
    from app import enrollment_agent as ai

    captured = []

    def respond(request):
        captured.append(json.loads(request.content))
        content = dict(
            summary="Family asks about tuition.",
            intent="Pricing",
            sentiment="Neutral",
            qualification="Start date unknown.",
            recommendation="Check program fit.",
            topics=["pricing"],
            opening="interest",
            question="start",
        )
        return httpx.Response(
            200,
            json=dict(
                id="resp_test",
                object="response",
                created_at=1700000000,
                model="gpt-4.1-mini",
                status="completed",
                output=[
                    dict(
                        id="msg_test",
                        type="message",
                        role="assistant",
                        status="completed",
                        content=[
                            dict(
                                type="output_text",
                                text=json.dumps(content),
                                annotations=[],
                            )
                        ],
                    )
                ],
                usage=dict(
                    input_tokens=100,
                    input_tokens_details=dict(cached_tokens=10),
                    output_tokens=30,
                    output_tokens_details=dict(reasoning_tokens=0),
                    total_tokens=130,
                ),
            ),
        )

    factory = openai.AsyncOpenAI

    def fake(**kwargs):
        return factory(
            **kwargs,
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(respond)),
        )

    monkeypatch.setattr(openai, "AsyncOpenAI", fake)
    monkeypatch.setenv("OPENAI_API_KEY", "fake-test-only")
    monkeypatch.setenv("COPILOT_OPENAI_MODEL", "gpt-4.1-mini")
    monkeypatch.setenv("COPILOT_OPENAI_ENABLED", "0")
    for kind, rate in [("INPUT", "2"), ("OUTPUT", "4"), ("CACHED", "1")]:
        monkeypatch.setenv("COPILOT_" + kind + "_USD_PER_MILLION", rate)

    def post(path, data, who="admin"):
        return client.post("/api/v1/" + path, json=data, headers=auth(who))

    cid = post(
        "centres",
        dict(
            name=str(uuid4()),
            owner_name="Em",
            tier="Premium",
            capacity=25,
            enrolled=1,
            target=5,
        ),
    ).json()["id"]
    owner = "owner-" + cid
    route = "copilot/" + cid
    try:
        cfg = dict(
            mode="Copilot",
            provider="openai",
            verified=True,
            facts={"pricing": "Tuition is 375 per month."},
        )
        assert post(route, cfg, owner).status_code == 503
        monkeypatch.setenv("COPILOT_OPENAI_ENABLED", "1")
        assert post(route, cfg, owner).is_success
        lid = post(
            "leads",
            dict(
                centre=cid,
                name="Demo Parent",
                phone="+12025550155",
                email="private@example.org",
                source="Website",
            ),
            owner,
        ).json()["id"]
        assert post(
            "inbox/messages",
            dict(
                centre=cid,
                lead=lid,
                channel="Email",
                direction="Inbound",
                body="Tuition? private@example.org",
                event_id=str(uuid4()),
            ),
            owner,
        ).is_success
        assert post(
            "inbox/thread",
            dict(centre=cid, lead=lid, action="note", body="Staff eyes only"),
            owner,
        ).is_success
        url = route + "/draft/" + lid
        assert post(url, {}, owner).status_code == 409
        assert post(url, dict(confirm_external=True), "other").status_code == 404
        assert not captured
        res = post(url, dict(confirm_external=True), owner)
        assert res.is_success, res.text
        result = res.json()
        assert result["sentiment"] == "Neutral" and "375" in result["suggestion"]
        assert len(captured) == 1 and captured[0]["store"] is False
        raw = json.dumps(captured)
        assert all(
            secret not in raw
            for secret in [
                "private@example.org",
                "Staff eyes only",
                "Demo Parent",
                "+12025550155",
            ]
        )
        report = client.get("/api/v1/" + route, headers=auth(owner)).json()
        assert report["metering"]["input_tokens"] == 100
        assert float(report["metering"]["estimated_usd"]) == 0.00031
        assert "fake-test-only" not in str(report)
        monkeypatch.setattr(copilot, "demo", False)
        assert (
            post(
                route + "/review/" + result["id"],
                dict(action="approve", body="Reviewed"),
                owner,
            ).json()["message"]
            is None
        )
        assert (
            len(client.get("/api/v1/growth", headers=auth(owner)).json()["messages"])
            == 2
        )

        original = ai.run

        def concurrent_change(*args):
            assert post(route, cfg, owner).is_success
            return original(*args)

        monkeypatch.setattr(ai, "run", concurrent_change)
        assert post(url, dict(confirm_external=True), owner).status_code == 409
        report = client.get("/api/v1/" + route, headers=auth(owner)).json()
        assert report["metering"]["input_tokens"] == 200
        assert report["usage"]["generated"] == 1

        def fail(*args):
            raise RuntimeError("secret")

        monkeypatch.setattr(ai, "run", fail)
        res = post(url, dict(confirm_external=True), owner)
        assert res.status_code == 502 and "secret" not in res.text
        assert (
            client.get("/api/v1/" + route, headers=auth(owner)).json()["metering"][
                "failures"
            ]
            == 1
        )
    finally:
        with engine.begin() as db:
            for table in [
                "events",
                "messages",
                "lead_activities",
                "tasks",
                "leads",
                "users",
            ]:
                db.execute(text(f"delete from {table} where centre=:c"), dict(c=cid))
            db.execute(text("delete from centres where id=:c"), dict(c=cid))


def test_independent_locations():
    from app.provision import provision

    subject = "member-" + str(uuid4())
    with engine.begin() as db:
        first = str(
            provision(db, "Care House", "Example", subject, 30, "Europe/London")
        )
    base = "/api/v1/business"
    headers = auth(subject)
    assert not any(c["id"] == first for c in centres("admin"))
    info = client.get(base, headers=headers).json()
    assert info["independent"] and not info["partner_available"]
    assert client.get(base, headers=auth("admin")).status_code == 403
    second = client.post(
        base + "/locations",
        headers=headers,
        json=dict(name="West", capacity=12, zone="America/Toronto"),
    ).json()["id"]
    headers["X-CareScale-Location"] = second
    assert [
        c["id"]
        for c in client.get("/api/v1/centres", headers=headers).json()["centres"]
    ] == [second]
    assert client.get(base, headers=headers).json()["id"] == info["id"]
    location = dict(
        country="CA",
        currency="CAD",
        zone="America/Toronto",
        city="Toronto",
        language="en-CA",
        phone="+14165550100",
        units="km",
        hours={"Mon": "08:00-17:00"},
    )
    for field, value in [
        ("country", "ZZ"),
        ("currency", "BAD"),
        ("zone", "Fake/City"),
        ("phone", "123"),
    ]:
        assert (
            client.post(
                base + "/location", headers=headers, json={**location, field: value}
            ).status_code
            == 422
        )
    assert (
        client.post(base + "/location", headers=headers, json=location).status_code
        == 200
    )
    assert centres(subject)[0]["zone"] == "Europe/London"
    headers["X-CareScale-Location"] = centres("admin")[0]["id"]
    assert client.get(base, headers=headers).status_code == 403


def test_agency_withdrawal():
    cid = client.post(
        "/api/v1/centres",
        headers=auth("admin"),
        json=dict(
            name=str(uuid4()),
            owner_name="Owner",
            capacity=20,
            enrolled=1,
            target=2,
            tier="Standard",
        ),
    ).json()["id"]
    owner = "owner-" + cid
    route = "/api/v1/business/partner"
    assert (
        client.post(
            route, headers=auth("admin"), json=dict(linked=False, confirm=True)
        ).status_code
        == 403
    )
    for linked in [False, True]:
        assert (
            client.post(
                route, headers=auth(owner), json=dict(linked=linked, confirm=True)
            ).status_code
            == 200
        )
        assert any(c["id"] == cid for c in centres("admin")) == linked
        assert centres(owner)[0]["id"] == cid
        assert (
            client.get("/api/v1/business", headers=auth(owner)).json()["independent"]
            != linked
        )


def test_representative_and_manager_scope():
    from app.provision import provision

    owner = "member-" + str(uuid4())
    staff = "member-" + str(uuid4())
    with engine.begin() as db:
        cid = provision(db, "North House", "A", owner, 20, "UTC")
        uid = db.execute(
            text(
                "insert into users(subject,centre,agency,role) select :s,id,agency,'staff' from centres where id=:c returning id"
            ),
            dict(s=staff, c=cid),
        ).scalar_one()
    base = "/api/v1/business"
    profile = dict(
        country="GB",
        currency="GBP",
        city="London",
        zone="Europe/London",
        language="en",
        units="mi",
    )
    assert (
        client.post(base + "/location", headers=auth(staff), json=profile).status_code
        == 403
    )
    assert (
        client.post(
            base + "/manager/" + str(uid), headers=auth(owner), json={"enabled": True}
        ).status_code
        == 200
    )
    assert (
        client.post(base + "/location", headers=auth(staff), json=profile).status_code
        == 200
    )
    agency = client.get("/api/v1/centres", headers=auth("admin")).json()
    grant = dict(
        representative=agency["user_id"], agency=agency["agency"], confirm=True
    )
    remote = {**auth("admin"), "X-CareScale-Location": str(cid)}
    assert client.get("/api/v1/platform", headers=auth("admin")).status_code == 403
    assert client.get("/api/v1/centres", headers=remote).status_code == 403
    assert (
        client.post(base + "/connect", headers=auth(staff), json=grant).status_code
        == 403
    )
    assert (
        client.post(base + "/connect", headers=auth(owner), json=grant).status_code
        == 200
    )
    result = client.get("/api/v1/centres", headers=remote).json()
    assert result["role"] == "agent" and [c["id"] for c in result["centres"]] == [
        str(cid)
    ]
    assert (
        client.get("/api/v1/centres", headers={**remote, **auth("other")}).status_code
        == 403
    )
    assert (
        client.post(
            base + "/partner",
            headers=auth(owner),
            json={"linked": False, "confirm": True},
        ).status_code
        == 200
    )
    assert client.get("/api/v1/centres", headers=remote).status_code == 403


def test_demo_intake():
    event = dict(
        id=str(uuid4()),
        name="Test",
        business="Example",
        role="Agency",
        email=str(uuid4()) + "@example.org",
        size="Small",
        preferred="2099-01-01T10:30",
        zone="Europe/London",
        consent=True,
    )
    for key, value in [
        ("zone", "Not/AZone"),
        ("preferred", "2000-01-01T10:30"),
        ("consent", False),
    ]:
        assert (
            client.post("/api/v1/demo-requests", json={**event, key: value}).status_code
            == 422
        )
    for _ in range(2):
        assert client.post("/api/v1/demo-requests", json=event).json() == {
            "received": True
        }
    with engine.begin() as db:
        assert (
            db.scalar(
                text("select count(*) from demo_requests where id=:id"),
                dict(id=event["id"]),
            )
            == 1
        )


def test_verified_setup(monkeypatch):
    from app import setup

    assert client.get("/api/v1/setup", headers=auth("admin")).status_code == 403
    monkeypatch.setattr(setup, "demo", False)
    monkeypatch.setenv("CARESCALE_SELF_SERVICE", "1")
    monkeypatch.setenv("CARESCALE_LEGAL_VERSION", "v1")
    monkeypatch.setenv("CARESCALE_TERMS_URL", "https://example.org/terms")
    monkeypatch.setenv("CARESCALE_PRIVACY_URL", "https://example.org/privacy")
    assert client.get("/api/v1/setup", headers=auth("admin")).status_code == 403
    try:
        for role in ["care", "agency"]:
            subject = "member-" + str(uuid4())
            app.dependency_overrides[identify] = lambda subject=subject: (
                subject,
                "verified@example.org",
                None,
            )
            info = dict(
                role=role,
                contact="Taylor",
                name="Early Years",
                email="office@example.org",
                country="US",
                currency="USD",
                zone="America/Chicago",
                units="mi",
                legal="v1",
            )
            data = dict(step=5, draft=info)
            assert client.get("/api/v1/setup").json()["draft"] == {}
            assert client.post("/api/v1/setup", json=data).status_code == 200
            assert client.get("/api/v1/setup").json()["draft"] == info
            if role == "care":
                assert (
                    client.post("/api/v1/setup/complete", json=data).status_code == 422
                )
                info.update(
                    street="1 Main",
                    city="Chicago",
                    region="IL",
                    postal="60601",
                    program="0–5 years | 6–10 years",
                    phone="+13125550123",
                )
            for existing in [False, True]:
                assert (
                    client.post("/api/v1/setup/complete", json=data).json()["existing"]
                    == existing
                )
            rows = client.get("/api/v1/centres").json()["centres"]
            assert len(rows) == (1 if role == "care" else 0)
            if rows:
                assert (
                    rows[0]["partner"] is None
                    and rows[0]["location"]["street"] == "1 Main"
                    and rows[0]["location"]["program"] == info["program"]
                    and rows[0]["location"]["phone"] == info["phone"]
                )
    finally:
        app.dependency_overrides.pop(identify, None)


def test_overview_and_target_isolation():
    from app.campaign_review import profile_target

    a, b = centres("admin")[:2]
    owner = auth("owner-" + a["id"])
    path = "/api/v1/overview"
    assert client.get(path, headers=owner).status_code == 403
    assert client.get(path, headers=auth("admin")).status_code == 200
    assert client.get(path + "?centre_id=" + b["id"], headers=owner).status_code == 404
    result = client.get(path + "?centre_id=" + a["id"], headers=owner)
    assert result.status_code == 200 and len(result.json()["labels"]) == 7
    assert profile_target({"city": "Lagos"}) is None
    assert (
        profile_target(
            {"city": "Lagos", "country": "NG", "street": "1 High", "phone": "private"}
        )["street"]
        == "1 High"
    )


def test_campaign_review_uses_persisted_centre_address():
    from app.provision import provision

    subject = "member-" + str(uuid4())
    with engine.begin() as db:
        cid = str(provision(db, "Birch", "A", subject, 10, "UTC"))
    headers = auth(subject)
    profile = dict(
        country="GB",
        currency="GBP",
        city="London",
        street="1 Birch Way",
        zone="Europe/London",
        language="en",
        units="mi",
        radius=3,
    )
    assert (
        client.post(
            "/api/v1/business/location", headers=headers, json=profile
        ).status_code
        == 200
    )
    campaign = client.post(
        "/api/v1/campaigns",
        headers=headers,
        json=dict(
            centre=cid,
            name="Tours",
            status="Paused",
            spend=0,
            budget=300,
            starts_on="2032-01-01",
            ends_on="2032-02-01",
        ),
    ).json()
    path = "/api/v1/campaign-review/" + cid + "/" + campaign["id"]
    version = client.get(path, headers=headers).json()["version"]
    brief = dict(
        objective="Tours",
        target=5,
        audience="Families",
        location="Custom audience",
        creatives=[
            dict(
                headline="Visit", copy="Join us", cta="Book", url="https://example.org"
            )
        ],
    )
    assert (
        client.post(
            path,
            headers=headers,
            json=dict(action="Save revision", version=version, brief=brief),
        ).status_code
        == 200
    )
    saved = client.get(path, headers=headers).json()
    assert saved["brief"]["target_profile"]["street"] == "1 Birch Way"
    assert client.get(path, headers=auth("admin")).status_code in (403, 404)
    assert (
        client.post(
            "/api/v1/business/location", headers=headers, json={**profile, "radius": 8}
        ).status_code
        == 200
    )
    assert (
        client.post(
            path,
            headers=headers,
            json=dict(action="Internal review", version=saved["version"]),
        ).status_code
        == 409
    )


def test_centre_profile_creation_and_legacy_update():
    profile = dict(
        country="NG",
        city="Lagos",
        street="1 Example Road",
        region="Lagos",
        zone="Africa/Lagos",
        currency="NGN",
        units="km",
        language="en",
        phone="+2348031234567",
        program="0–5 years | 6–10 years",
    )
    payload = dict(
        name="Care " + str(uuid4()),
        owner_name="Example",
        tier="Standard",
        target=2,
        enrolled=0,
        capacity=20,
        profile=profile,
    )
    path = "/api/v1/centres"
    assert (
        client.post(
            path,
            headers=auth("admin"),
            json={**payload, "profile": {**profile, "zone": "Invalid"}},
        ).status_code
        == 422
    )
    cid = client.post(path, headers=auth("admin"), json=payload).json()["id"]
    subject = "owner-" + cid
    assert client.post(path, headers=auth(subject), json=payload).status_code == 403
    row = centres(subject)[0]
    assert row["location"]["program"] == profile["program"]
    assert row["zone"] == "Africa/Lagos"
    assert row["location"]["phone"] == profile["phone"]
    assert all(c["id"] != cid for c in centres("other"))
    legacy = {k: v for k, v in profile.items() if k != "program"}
    assert (
        client.post(
            "/api/v1/business/location", headers=auth(subject), json=legacy
        ).status_code
        == 200
    )
    assert centres(subject)[0]["location"]["program"] == profile["program"]
    assert (
        client.post(
            "/api/v1/business/location",
            headers=auth(subject),
            json={**legacy, "program": None},
        ).status_code
        == 200
    )
    assert not centres(subject)[0]["location"].get("program")


def test_age_programme_values():
    from pydantic import ValidationError

    from app.growth import canonical_ages
    from app.landing import Inquiry
    from app.parent_portal import Answers

    assert canonical_ages("Infant") == "Infant"
    assert canonical_ages("6–10 years | 0–5 years") == "0–5 years | 6–10 years"
    assert canonical_ages("Not sure") == "Not sure"
    assert canonical_ages(None) is None
    try:
        canonical_ages("Toddlers")
    except ValueError:
        pass
    else:
        raise AssertionError("unknown age group was accepted")
    assert Answers(age_group="School age").age_group == "School age"
    assert (
        Answers(age_group="13+ years | 0–5 years").age_group
        == "0–5 years | 13+ years"
    )
    inquiry = Inquiry(
        visit=uuid4(),
        version=1,
        name="Sam",
        email="sam@example.org",
        contact=True,
        age_range="11–12 years",
        phone="+2348031234567",
    )
    assert inquiry.age_range == "11–12 years"
    assert inquiry.phone == "+2348031234567"
    try:
        Inquiry(
            visit=uuid4(),
            version=1,
            name="Sam",
            email="sam@example.org",
            contact=True,
            age_range="Preschool room",
        )
    except ValidationError:
        pass
    else:
        raise AssertionError("free-form age range was accepted")
