import { useState, type FormEvent } from "react";
import { Check, Lock, Plus } from "lucide-react";
import type { Data } from "./workspace";

type Plan = { id: string; name: string; features: string[]; updated: string };
type Subscription = {
  centre: string;
  name: string;
  tier: string;
  status: string;
  effective: string;
  active: boolean;
  enabled: string[];
  paid_until: string | null;
  access_until: string | null;
  export_until: string | null;
  billing: string;
  grace_days: number;
  export_days: number;
  external_id: string | null;
  reconciled_at: string | null;
  sync_status: string;
  services: string[];
  agreement: string[];
  overrides: Record<string, boolean>;
  updated: string;
};
export type MembershipData = {
  subscriptions: Subscription[];
  plans: Plan[];
  history: {
    id: string;
    centre: string | null;
    created: string;
    action: string;
    snapshot: Record<string, unknown>;
  }[];
};
const features: Record<string, string> = {
  copilot: "Enrollment Copilot",
  automations: "Growth automations",
  tours: "Facility tours",
  conversations: "Conversation history",
  campaigns: "Campaigns and ad metrics",
  bulk: "CSV import and bulk follow-ups",
  reports: "Accountability reports",
};
const services: Record<string, string> = {
  leads: "Parent leads",
  campaigns: "Advertising",
  conversations: "Conversations",
  tours: "Tour scheduling",
  enrollments: "Enrollment assistance",
};
const gates: Record<string, string> = {
  "AI Assistant": "copilot",
  "Facility Tours": "tours",
  Marketing: "campaigns",
  Conversations: "conversations",
  Reports: "reports",
};
export function locked(page: string, enabled: string[]) {
  return !!gates[page] && !enabled.includes(gates[page]);
}
function format(value: string | null) {
  return value ? new Date(value).toLocaleString() : "No end date";
}
function local(value: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
}
type Props = {
  d: Data;
  selected: string;
  busy: boolean;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra: object) => void;
};
export function Memberships({ d, selected, busy, save }: Props) {
  const [filter, find] = useState(""),
    [tab, go] = useState("Clients"),
    [status, limit] = useState(""),
    [adding, add] = useState(false);
  const { subscriptions, plans, history } = d.memberships;
  const clients = subscriptions.filter(
    (s) => !selected || s.centre === selected,
  );
  const matches = clients.filter(
    (m) =>
      (!status || status === m.effective) &&
      (m.name + " " + m.tier).toLowerCase().includes(filter.toLowerCase()),
  );
  const states = ["active", "trialing", "cancelled", "expired", "suspended"];
  function planForm(p?: Plan) {
    return (
      <form
        key={p?.updated}
        onSubmit={(e) => {
          e.preventDefault();
          if (
            p &&
            !window.confirm("Update this plan for all subscribed centres?")
          )
            return;
          save(e, "plans", {
            id: p?.id,
            features: new FormData(e.currentTarget).getAll("features"),
          });
        }}
      >
        <label>
          Plan name
          <input name="name" required maxLength={150} defaultValue={p?.name} />
        </label>
        <p>
          All active plans include the dashboard, tasks, basic parent CRM and
          enrollment register.
        </p>
        <div className="choices">
          {Object.entries(features).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                name="features"
                value={key}
                defaultChecked={p?.features.includes(key)}
              />
              {label}
            </label>
          ))}
        </div>
        <button disabled={busy}>{p ? "Save plan" : "Create plan"}</button>
      </form>
    );
  }
  if (d.role !== "admin") {
    const m = clients[0];
    if (!m) return null;
    return (
      <section className="membership">
        <header>
          <h2>
            {m.name} · {m.tier}
          </h2>
          <small>{m.effective}</small>
        </header>
        <p>Billing period · {m.billing}</p>
        <p>Paid or trial period ends · {format(m.paid_until)}</p>
        {m.access_until && <p>Access ends · {format(m.access_until)}</p>}
        <h2>Plan access</h2>
        <div className="feature-list">
          {Object.entries(features).map(([key, label]) => (
            <div key={key} className="feature">
              {m.enabled.includes(key) ? <Check /> : <Lock />}
              {label}
            </div>
          ))}
        </div>
        <h2>Agency services</h2>
        <p>
          {m.agreement.map((k) => services[k]).join(", ") ||
            "No services agreed yet."}
        </p>
        <p>
          Agency management also requires your permission in Settings and the
          relevant plan feature.
        </p>
        {d.me.upgrade ? (
          <a href={d.me.upgrade}>View membership options on Skool ↗</a>
        ) : (
          <p>Contact {d.agency} to change plans.</p>
        )}
      </section>
    );
  }
  return (
    <section className="membership">
      <header>
        <div className="flex gap-2 flex-wrap">
          {["Clients", "Plans", "History"].map((t) => (
            <button
              className={tab === t ? "" : "light"}
              onClick={() => go(t)}
              key={t}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "Plans" && (
          <button onClick={() => add(!adding)}>
            <Plus />
            {adding ? "Close form" : "New plan"}
          </button>
        )}
      </header>
      {tab === "Plans" ? (
        <>
          {adding && planForm()}
          {plans.map((p) => (
            <details key={p.id}>
              <summary>
                {p.name} ·{" "}
                {subscriptions.filter((s) => s.tier === p.name).length} centres
                <p>
                  {p.features.map((k) => features[k]).join(" · ") ||
                    "Core access"}
                </p>
              </summary>
              {planForm(p)}
            </details>
          ))}
        </>
      ) : tab === "History" ? (
        <>
          <p>Latest 200 manual changes across the agency.</p>
          {history
            .filter((h) => !selected || h.centre === selected)
            .map((h) => (
              <details key={h.id}>
                <summary>
                  {subscriptions.find((s) => s.centre === h.centre)?.name ||
                    String(h.snapshot.name || "Agency")}{" "}
                  · {h.action}
                  <p>{format(h.created)}</p>
                </summary>
                {Object.entries(h.snapshot)
                  .filter(
                    ([k, v]) =>
                      ![
                        "id",
                        "agency",
                        "centre",
                        "updated",
                        "created",
                      ].includes(k) && v != null,
                  )
                  .map(([k, v]) => (
                    <p key={k}>
                      {k.replaceAll("_", " ")} ·{" "}
                      {Array.isArray(v)
                        ? v.join(", ") || "None"
                        : typeof v === "object"
                          ? JSON.stringify(v)
                          : String(v)}
                    </p>
                  ))}
              </details>
            ))}
          {!history.some((h) => !selected || h.centre === selected) && (
            <p>No changes recorded yet.</p>
          )}
        </>
      ) : (
        <>
          <header>
            <input
              placeholder="Search centres or plans"
              value={filter}
              onChange={(e) => find(e.target.value)}
            />
            <select
              aria-label="Membership status"
              value={status}
              onChange={(e) => limit(e.target.value)}
            >
              <option value="">All statuses</option>
              {[...states, "grace"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </header>
          <p>
            {matches.length} centres · {matches.filter((m) => m.active).length}{" "}
            with operational access
          </p>
          {matches.map((m) => (
            <details key={m.centre}>
              <summary>
                {m.name} · {m.tier}
                <small className={m.active ? "" : "late"}>{m.effective}</small>
                <p>
                  {m.active ? format(m.access_until) : "Access paused"} ·{" "}
                  {m.sync_status} {m.reconciled_at && format(m.reconciled_at)}
                </p>
              </summary>
              <form
                key={m.updated}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (
                    !window.confirm(
                      "Apply these membership and service settings to " +
                        m.name +
                        "?",
                    )
                  )
                    return;
                  const overrides: Record<string, boolean> = {};
                  for (const key of Object.keys(features)) {
                    const value = f.get("override_" + key);
                    if (value !== "inherit") overrides[key] = value === "allow";
                  }
                  const end = String(f.get("paid_until"));
                  save(e, "memberships/" + m.centre, {
                    updated: m.updated,
                    paid_until: end ? new Date(end).toISOString() : null,
                    external_id: f.get("external_id") || null,
                    agreement: f.getAll("agreement"),
                    overrides,
                    reconcile: f.has("review"),
                  });
                }}
              >
                <div className="choices">
                  <label>
                    Membership plan
                    <select required name="tier" defaultValue={m.tier}>
                      {plans.map((p) => (
                        <option key={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Status
                    <select name="status" defaultValue={m.status}>
                      {states.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Billing period
                    <select name="billing" defaultValue={m.billing}>
                      {["monthly", "quarterly", "annual", "manual"].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Paid or trial end · local time
                    <input
                      name="paid_until"
                      type="datetime-local"
                      step="1"
                      defaultValue={local(m.paid_until)}
                    />
                  </label>
                  <label>
                    Grace days
                    <input
                      type="number"
                      required
                      min="0"
                      max="90"
                      name="grace_days"
                      defaultValue={m.grace_days}
                    />
                  </label>
                  <label>
                    Export days after expiry
                    <input
                      type="number"
                      required
                      min="0"
                      max="365"
                      name="export_days"
                      defaultValue={m.export_days}
                    />
                  </label>
                </div>
                <p>
                  Cancellation keeps access until the period and grace days end.
                  Suspension blocks access immediately. Clear a past end date or
                  extend it when reactivating.
                </p>
                <h2>Feature overrides</h2>
                <div className="choices">
                  {Object.entries(features).map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <select
                        name={"override_" + key}
                        defaultValue={
                          key in m.overrides
                            ? m.overrides[key]
                              ? "allow"
                              : "deny"
                            : "inherit"
                        }
                      >
                        <option value="inherit">Use plan</option>
                        <option value="allow">Allow</option>
                        <option value="deny">Block</option>
                      </select>
                    </label>
                  ))}
                </div>
                <h2>Agency service agreement</h2>
                <p>
                  Management requires the agreement, owner permission and plan
                  access.
                </p>
                <div className="choices">
                  {Object.entries(services).map(([k, label]) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        name="agreement"
                        value={k}
                        defaultChecked={m.agreement.includes(k)}
                      />
                      {label} ·{" "}
                      {m.services.includes(k)
                        ? "Owner authorized"
                        : "Awaiting permission"}
                    </label>
                  ))}
                </div>
                <h2>Manual Skool reconciliation</h2>
                <label>
                  External member ID
                  <input
                    name="external_id"
                    defaultValue={m.external_id || ""}
                  />
                </label>
                <label>
                  <input name="review" type="checkbox" />I verified these
                  details against Skool
                </label>
                <button disabled={busy}>Save membership</button>
              </form>
            </details>
          ))}
          {!matches.length && <p>No matching centres.</p>}
        </>
      )}
    </section>
  );
}
