import { Phone } from "./onboarding/controls";
import { SearchSelect, currencies } from "./onboarding/options";
import { useState, type FormEvent } from "react";
import { CalendarDays, ArrowRight } from "lucide-react";
import type { Growth, Props } from "./growth";

type Prospect = Growth["prospects"][number];
export type SalesData = {
  sales_team: { id: string; name: string }[];
  sales_activity: {
    id: string;
    prospect: string;
    author: string;
    created: string;
    kind: string;
    detail: string;
  }[];
};
export type Deal = {
  business: string;
  version: number;
  assigned: string | null;
  currency: string;
  value: string | null;
  client: string | null;
  next_action: string | null;
  discovery: string | null;
  loss_reason: string | null;
  updated: string;
};
const stages = [
  "New",
  "Contacted",
  "Discovery",
  "Qualified",
  "Proposal",
  "Negotiation",
  "Won",
  "Lost",
];
const isOpen = (p: Prospect) => !["Won", "Lost"].includes(p.stage);
function local(value: string | null) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function SalesFields({ p, data }: { p?: Prospect; data: Growth }) {
  const [currency, change] = useState(p?.currency || "USD");
  return (
    <>
      <Phone initial={p?.phone || ""} />
      <label>
        Lead source
        <input
          name="source"
          maxLength={150}
          defaultValue={p?.source || ""}
          placeholder="Referral, Skool, event…"
        />
      </label>
      <label>
        Assigned administrator
        <select name="assigned" defaultValue={p?.assigned || ""}>
          <option value="">Unassigned</option>
          {data.sales_team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Estimated deal value
        <input
          type="number"
          min={0}
          step=".01"
          name="value"
          defaultValue={p?.value ?? ""}
        />
      </label>
      <SearchSelect
        label="Currency"
        value={currency}
        options={currencies}
        select={change}
      />
      <input type="hidden" name="currency" value={currency} />
    </>
  );
}
export function NextSteps({ p }: { p?: Prospect }) {
  return (
    <>
      <label>
        Next action
        <input
          maxLength={150}
          name="next_action"
          defaultValue={p?.next_action || ""}
        />
      </label>
      <label>
        Follow up
        <input name="follow_up" type="date" defaultValue={p?.follow_up || ""} />
      </label>
      <label>
        Discovery call · local time
        <input
          type="datetime-local"
          name="discovery"
          defaultValue={local(p?.discovery || null)}
        />
      </label>
    </>
  );
}
type Panel = Pick<Props, "api" | "navigate" | "d" | "refresh"> & {
  data: Growth;
  search: string;
};
function DealForm({
  p,
  data,
  d,
  api,
  refresh,
  navigate,
}: Panel & { p: Prospect }) {
  const [stage, move] = useState(p.stage),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const events = data.sales_activity.filter((a) => a.prospect === p.id);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      id: p.id,
      version: p.version,
      client: null,
    };
    for (const [k, v] of f.entries()) body[k] = v || null;
    if (body.discovery)
      body.discovery = new Date(String(body.discovery)).toISOString();
    if (
      stage !== p.stage &&
      !isOpen({ ...p, stage }) &&
      !confirm(
        "Mark this deal " + stage + " and clear its scheduled next steps?",
      )
    )
      return;
    if (
      p.client &&
      body.client !== p.client &&
      !confirm(
        "Remove the existing centre link? The centre and membership will be preserved.",
      )
    )
      return;
    lock(true);
    warn("");
    try {
      await api("acquisition/leads", body);
      await refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label>
            Stage
            <select
              value={stage}
              name="stage"
              onChange={(e) => move(e.target.value)}
            >
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Business
            <input
              required
              name="business"
              maxLength={150}
              defaultValue={p.business}
            />
          </label>
          <label>
            Owner
            <input required name="name" maxLength={150} defaultValue={p.name} />
          </label>
          <label>
            Email
            <input type="email" required name="email" defaultValue={p.email} />
          </label>
          <SalesFields p={p} data={data} />
          <label>
            Agency campaign
            <select name="campaign" defaultValue={p.campaign || ""}>
              <option value="">No campaign</option>
              {data.acquisition_campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {stage === "Lost" ? (
            <label>
              Reason lost
              <textarea
                name="loss_reason"
                required
                maxLength={2000}
                defaultValue={p.loss_reason || ""}
              />
            </label>
          ) : stage === "Won" ? (
            <label>
              Link existing centre
              <select name="client" defaultValue={p.client || ""}>
                <option value="">Awaiting onboarding</option>
                {d.centres
                  .filter(
                    (c) =>
                      !data.prospects.some(
                        (other) => other.id !== p.id && other.client === c.id,
                      ),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <NextSteps p={p} />
          )}
          <label>
            Activity type
            <select name="kind">
              {["Note", "Call", "Email", "Meeting"].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Log activity
            <textarea
              name="note"
              maxLength={2000}
              placeholder="Summary or outcome"
            />
          </label>
        </fieldset>
        <button disabled={busy}>Save opportunity</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {p.stage === "Won" && (
        <div className="reviewButtons">
          {p.client ? (
            <button
              className="light"
              onClick={() => navigate("Onboarding", p.client!)}
            >
              Open onboarding · {d.centres.find((c) => c.id === p.client)?.name}
              <ArrowRight />
            </button>
          ) : (
            <button className="light" onClick={() => navigate("Centres", "")}>
              Manage childcare centres <ArrowRight />
            </button>
          )}
          <small>
            Linking a centre leaves Skool billing and membership access
            unchanged.
          </small>
        </div>
      )}
      <h3>Activity history</h3>
      {!events.length && <p>No activity logged yet.</p>}
      {events.map((e) => (
        <div className="salesEvent" key={e.id}>
          <b>{e.kind}</b> · {e.author} · {new Date(e.created).toLocaleString()}
          <p>{e.detail}</p>
        </div>
      ))}
    </>
  );
}
export default function Sales(props: Panel) {
  const { data, d, search } = props,
    all = data.prospects;
  const [stage, move] = useState(""),
    [owner, assign] = useState(""),
    [due, when] = useState(""),
    [campaign, choose] = useState("");
  const today = new Date().toLocaleDateString("sv-SE");
  const overdue = (p: Prospect) =>
    isOpen(p) && !!p.follow_up && p.follow_up < today;
  const campaignName = (p: Prospect) =>
    data.acquisition_campaigns.find((c) => c.id === p.campaign)?.name;
  const assigned = (p: Prospect) =>
    data.sales_team.find((u) => u.id === p.assigned)?.name || "Unassigned";
  const list = all.filter(
    (p) =>
      (!owner || (p.assigned || "none") === owner) &&
      (!campaign || p.campaign === campaign) &&
      [
        p.business,
        p.name,
        p.email,
        p.phone,
        p.source,
        p.next_action,
        p.stage,
        campaignName(p),
        assigned(p),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const won = list.filter((p) => p.stage === "Won").length,
    closed = list.filter((p) => !isOpen(p)).length;
  const filters: Record<string, (p: Prospect) => boolean> = {
    Open: isOpen,
    Overdue: overdue,
    "Due today": (p) => isOpen(p) && p.follow_up === today,
    "No follow-up": (p) => isOpen(p) && !p.follow_up,
    "Discovery calls": (p) => !!p.discovery,
    "Needs onboarding": (p) => p.stage === "Won" && !p.client,
  };
  const rows = list
    .filter((p) => (!stage || stage === p.stage) && (!due || filters[due](p)))
    .sort(
      (a, b) =>
        Number(isOpen(b)) - Number(isOpen(a)) ||
        (a.follow_up || "9999").localeCompare(b.follow_up || "9999") ||
        b.updated.localeCompare(a.updated),
    );
  const currencies = [
    ...new Set(list.filter((p) => p.value != null).map((p) => p.currency)),
  ];
  function total(currency: string, match: (p: Prospect) => boolean) {
    return (
      list
        .filter((p) => p.currency === currency && match(p))
        .reduce((sum, p) => sum + Math.round(Number(p.value || 0) * 100), 0) /
      100
    ).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return (
    <section className="salesDesk">
      <h2>Agency prospects</h2>
      <div className="reviewButtons">
        <select
          aria-label="Sales administrator"
          value={owner}
          onChange={(e) => assign(e.target.value)}
        >
          <option value="">All administrators</option>
          <option value="none">Unassigned</option>
          {data.sales_team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.id === d.user_id ? " · Me" : ""}
            </option>
          ))}
        </select>
        <select
          aria-label="Acquisition campaign"
          value={campaign}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All campaigns</option>
          {data.acquisition_campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="performanceGrid">
        {Object.entries({
          "Open deals": list.filter(isOpen).length,
          Overdue: list.filter(overdue).length,
          Won: won,
          Lost: closed - won,
          "Win rate": closed ? ((100 * won) / closed).toFixed(1) + "%" : "—",
        }).map(([title, value]) => (
          <article key={title}>
            <small>{title}</small>
            <b>{value}</b>
          </article>
        ))}
      </div>
      {currencies.map((c) => (
        <p key={c}>
          {c} · Open value {total(c, isOpen)} · Won value{" "}
          {total(c, (p) => p.stage === "Won")}
        </p>
      ))}
      <small>
        Win rate uses closed deals. Values are estimates. Activity entries and
        discovery calls are local records.
      </small>
      <div className="reviewButtons">
        <select
          aria-label="Sales stage"
          value={stage}
          onChange={(e) => move(e.target.value)}
        >
          <option value="">All stages</option>
          {stages.map((s) => (
            <option key={s} value={s}>
              {s} · {list.filter((p) => p.stage === s).length}
            </option>
          ))}
        </select>
        <select
          aria-label="Next steps"
          value={due}
          onChange={(e) => when(e.target.value)}
        >
          <option value="">All next steps</option>
          {Object.keys(filters).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <span>{rows.length} opportunities</span>
      </div>
      {rows.map((p) => (
        <details key={p.id}>
          <summary>
            <b>{p.business}</b> · {p.stage} · {assigned(p)}{" "}
            {p.value != null && " · " + p.currency + " " + p.value}
            <p>
              {p.name} · {p.email}
              {campaignName(p) && " · " + campaignName(p)}
            </p>
            {p.next_action && <span>{p.next_action} </span>}
            {p.follow_up && (
              <strong>
                {" "}
                ·{" "}
                {overdue(p)
                  ? "Overdue"
                  : p.follow_up === today
                    ? "Due today"
                    : "Follow up"}{" "}
                {p.follow_up}
              </strong>
            )}
            {p.discovery && (
              <p>
                <CalendarDays />
                {new Date(p.discovery).toLocaleString()}
              </p>
            )}
          </summary>
          <DealForm key={p.version} {...props} p={p} />
        </details>
      ))}
      {!rows.length && (
        <p>
          {all.length
            ? "No prospects match these filters."
            : "Add a daycare prospect to start your sales pipeline."}
        </p>
      )}
    </section>
  );
}
