import { Phone, LeadBands, zoneOptions } from "./onboarding/controls";
import { SearchSelect } from "./onboarding/options";
import { Switcher, Sheet } from "./surfaces";
import Sales, {
  SalesFields,
  NextSteps,
  type SalesData,
  type Deal,
} from "./sales";
import Applications from "./applications";
import { AdAccounts, AdReports } from "./ad-reports";
import { LandingEditor } from "./landing-editor";
import { CampaignReview, PolicyEditor } from "./campaign-review";
import Priorities from "./priorities";
import Inbox from "./inbox";
import { Csv, Insights } from "./insights";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Data } from "./workspace";
import { Plus, ChevronRight } from "lucide-react";
type Centre = Data["centres"][number];
type Campaign = {
  review_state?: string;
  platform: string;
  account_id: string | null;
  external_id: string | null;
  ad_updated: string;
  metric_source: string;
  starts_on: string | null;
  ends_on: string | null;
  impressions: number | null;
  clicks: number | null;
  budget: number | null;
  contribution: number | null;
  roi: number | null;
  id: string;
  centre: string;
  name: string;
  status: string;
  spend: number;
};
type Lead = {
  id: string;
  centre: string;
  name: string;
  email: string;
  stage: string;
  campaign: string | null;
  phone?: string;
  program?: string;
  source: string;
  follow_up?: string;
  age_range?: string;
  schedule?: string;
  desired?: string;
};
type Prospect = Lead & Deal;
type Related = { id: string; lead: string; centre: string; created: string };
type Tour = Related & {
  starts: string;
  status: string;
  outcome: string | null;
};
export type Growth = SalesData & {
  leads: Lead[];
  campaigns: Campaign[];
  messages: (Related & {
    direction: string;
    body: string;
    channel: string;
    position: number;
    provider: string;
    status: string;
    staff_name: string;
    assisted: boolean;
    autonomous: boolean;
  })[];
  appointments: Tour[];
  enrollments: (Related & {
    program: string;
    start_date: string;
    revenue: number;
  })[];
  lead_activities: (Related & { detail: string })[];
  metrics: Record<string, string | number | null>;
  prospects: Prospect[];
  acquisition_campaigns: Campaign[];
};
export type Props = {
  initialLead: string;
  d: Data;
  view: string;
  selected: string;
  navigate: (v: string, id: string) => void;
  api: (route: string, body?: object) => Promise<Growth>;
  refresh: () => void;
};
const services = [
  "leads",
  "conversations",
  "tours",
  "enrollments",
  "campaigns",
];
const stages = [
  "New lead",
  "Contacted",
  "Qualified",
  "Tour scheduled",
  "Tour completed",
  "Enrollment pending",
  "Waitlisted",
  "Enrolled",
  "Lost",
];
const options = (items: string[]) =>
  items.map((s) => <option key={s}>{s}</option>);
export const operational = [
  "Parent Leads",
  "Conversations",
  "Facility Tours",
  "Tours & Appointments",
  "Enrollments",
  "Marketing",
  "Campaigns",
  "Analytics",
  "Agency Acquisition",
];
const now = (date: string) => new Date(date).toLocaleString();
function localTime(starts: string) {
  const date = new Date(starts);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function GrowthPage(props: Props) {
  const { d, view, selected, navigate, api } = props;
  const acquisition = view === "Agency Acquisition";
  const route = acquisition
    ? "acquisition"
    : "growth" + (selected ? "?centre_id=" + selected : "");
  const q = useQuery<Growth>({
    queryKey: ["operations", route],
    queryFn: () => api(route),
    retry: false,
    refetchInterval: 15000,
  });
  return (
    <div className="growth">
      {!acquisition && d.role === "admin" && (
        <section className="scope">
          <label>
            Childcare centre
            <select
              value={selected}
              onChange={(e) => navigate(view, e.target.value)}
            >
              <option value="">All authorized centres</option>
              {d.centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {["Parent Leads", "Campaigns"].includes(view) && (
            <button
              className="light"
              onClick={() => navigate("Agency Acquisition", "")}
            >
              Agency acquisition <ChevronRight />
            </button>
          )}
        </section>
      )}
      {q.isError ? (
        <section role="alert">
          Could not load records.{" "}
          <button onClick={() => q.refetch()}>Retry</button>
        </section>
      ) : q.data ? (
        view === "Conversations" ? (
          <Inbox key={selected + props.initialLead} {...props} data={q.data} />
        ) : (
          <Records
            key={view + selected + props.initialLead}
            {...props}
            data={q.data}
          />
        )
      ) : (
        <section className="skeleton animate-pulse">Loading records…</section>
      )}
    </div>
  );
}
export function Delegation({
  centre,
  save,
}: {
  centre: Centre;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra: object) => void;
}) {
  const [zone, setZone] = useState(centre.zone);
  return (
    <section>
      <h2>Agency service permissions</h2>
      <p>
        Your agency can view client operations. Choose the services it may
        manage for {centre.name}.
      </p>
      <form
        onSubmit={(e) =>
          save(e, "centres/" + centre.id + "/services", {
            services: new FormData(e.currentTarget).getAll("services"),
          })
        }
      >
        {services.map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              name="services"
              value={s}
              defaultChecked={centre.services.includes(s)}
            />
            {s[0].toUpperCase() + s.slice(1)}
          </label>
        ))}
        <SearchSelect
          label="Centre time zone"
          name="zone"
          value={zone}
          select={setZone}
          options={zoneOptions(centre.location.country)}
        />
        <button>Save service permissions</button>
      </form>
    </section>
  );
}
function Records({
  initialLead,
  navigate,
  d,
  view,
  selected,
  api,
  refresh,
  data,
}: Props & { data: Growth }) {
  const acq = view === "Agency Acquisition",
    parent = view === "Parent Leads",
    tour = view.includes("Tour"),
    enroll = view === "Enrollments",
    analysis = view === "Analytics";
  const service = parent
    ? "leads"
    : tour
      ? "tours"
      : enroll
        ? "enrollments"
        : "campaigns";
  const [layout, changeLayout] = useState("List"),
    [register, tab] = useState(initialLead ? "Applications" : "Register");
  const [platform, selectPlatform] = useState("");
  const campaigns = acq ? data.acquisition_campaigns : data.campaigns;
  const leads = data.leads || [];
  const [focus, target] = useState(parent ? initialLead : "");
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(
      "parent-" + focus,
    ) as HTMLDetailsElement | null;
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: "center" });
    }
  }, [focus]);
  const [search, find] = useState(""),
    [filter, limit] = useState(""),
    [form, set] = useState(""),
    [busy, lock] = useState(false),
    [err, warn] = useState(""),
    [message, tell] = useState(""),
    [scope, choose] = useState(""),
    [calendar, day] = useState("");
  const centres = d.centres.filter((c) => !selected || c.id === selected);
  const centre = (id: string) => centres.find((c) => c.id === id);
  const label = (id: string) => centre(id)?.name;
  const lead = (id: string) => leads.find((l) => l.id === id);
  const membership = (c: Centre) =>
    d.memberships.subscriptions.find((m) => m.centre === c.id);
  function allowed(c: Centre, s: string) {
    const sub = membership(c);
    if (
      !sub?.active ||
      (!["leads", "enrollments"].includes(s) && !sub.enabled.includes(s))
    )
      return false;

    return (
      d.role === "owner" ||
      (d.role === "staff"
        ? !["campaigns", "enrollments"].includes(s)
        : c.services.includes(s) && sub.agreement.includes(s))
    );
  }
  const can = (id: string, s = service) =>
    centres.some((c) => c.id === id && allowed(c, s));
  const writable = centres.filter(
    (c) =>
      allowed(c, service) &&
      (!["import", "bulk"].includes(form) ||
        membership(c)?.enabled.includes("bulk")),
  );
  const bulkAllowed = centres.some(
    (c) => allowed(c, "leads") && membership(c)?.enabled.includes("bulk"),
  );
  const matches = (...values: unknown[]) =>
    values.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const available = leads.filter(
    (l) => l.centre === scope && !["Enrolled", "Lost"].includes(l.stage),
  );
  function open(which: string) {
    warn("");
    tell("");
    choose(
      centres.find(
        (c) =>
          allowed(c, service) &&
          (!["import", "bulk"].includes(which) ||
            membership(c)?.enabled.includes("bulk")),
      )?.id || "",
    );
    set(form === which ? "" : which);
  }
  async function submit(
    e: FormEvent<HTMLFormElement>,
    path: string,
    extra: object = {},
  ) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const body: Record<string, unknown> = { ...fields, ...extra };
    if (path === "follow-ups")
      body.ids = new FormData(e.currentTarget).getAll("ids");
    if (path.endsWith("campaigns/import")) {
      const file = fields.content as File;
      if (file.size > 200000) {
        warn("Choose a CSV smaller than 200 KB");
        return;
      }
      if (
        !confirm(
          "Replace cumulative spend, impressions and clicks for matching campaigns in " +
            (acq ? "agency acquisition" : label(scope)) +
            "? This can lower existing totals.",
        )
      )
        return;
      try {
        body.content = await file.text();
      } catch {
        warn("Cannot read this report.");
        return;
      }
    }
    if (path === "imports/parent-leads") {
      const file = fields.content as File;
      if (file.size > 200000) {
        warn("Choose a CSV smaller than 200 KB");
        return;
      }
      if (
        !window.confirm(
          "Import these contacts as new parent leads into " +
            label(scope) +
            "?",
        )
      )
        return;
      body.content = await file.text();
    }
    if (path.startsWith("leads/")) delete body.lead;
    if (body.discovery)
      body.discovery = new Date(String(body.discovery)).toISOString();
    if (body.starts) body.starts = new Date(String(body.starts)).toISOString();
    for (const k of Object.keys(body)) if (body[k] === "") body[k] = null;
    if (
      body.stage === "Enrolled" &&
      !window.confirm("Record this enrollment and reserve one place?")
    )
      return;
    if (
      body.status === "Cancelled" &&
      !window.confirm("Cancel this facility tour?")
    )
      return;
    lock(true);
    warn("");
    tell("");
    try {
      const saved = (await api(path, body)) as unknown as {
        updated?: number;
        unchanged?: number;
      };
      await refresh();
      set("");
      tell(
        path.endsWith("campaigns/import")
          ? saved.updated + " updated · " + saved.unchanged + " unchanged"
          : "Saved successfully",
      );
      setTimeout(() => tell(""), 2800);
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  const pick = !acq && (
    <label>
      Centre
      <select
        name="centre"
        value={scope}
        required
        onChange={(e) => choose(e.target.value)}
      >
        {writable.map((c) => (
          <option value={c.id} key={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
  const chooseCampaign = (
    <label>
      Campaign
      <select key={scope} name="campaign">
        <option value="">No campaign</option>
        {campaigns
          .filter((c) => acq || c.centre === scope)
          .map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
      </select>
    </label>
  );
  const pickLead = (
    <label>
      Parent
      <select name="lead" required key={scope}>
        <option value="">Choose a parent</option>
        {available.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · {l.email}
          </option>
        ))}
      </select>
    </label>
  );
  const submitButton = <button disabled={busy}>Save record</button>;
  function campaignForm(c?: Campaign) {
    const target = centre(c?.centre || scope);
    const address = target?.location;
    return (
      <form
        className="campaign-plan"
        onInput={(e) => {
          const form = e.currentTarget;
          const fields = new FormData(form);
          const budget = String(fields.get("budget") || "");
          const remaining = Number(budget) - Number(fields.get("spend") || 0);
          const preview = form.querySelector("output");
          if (preview)
            preview.value = [
              fields.get("name") || "Untitled campaign",
              fields.get("platform"),
              budget
                ? (remaining < 0 ? "Over budget by " : "Remaining ") +
                  Math.abs(remaining).toFixed(2)
                : "No budget set",
            ].join(" · ");
        }}
        onSubmit={(e) =>
          submit(
            e,
            acq ? "acquisition/campaigns" : "campaigns",
            c ? { id: c.id, ...(!acq ? { centre: c.centre } : {}) } : {},
          )
        }
      >
        {!c && pick}
        <div>
          <h3>Campaign brief</h3>
          <label>
            Campaign name
            <input required name="name" defaultValue={c?.name} />
          </label>
          <label>
            Advertising platform
            <select name="platform" defaultValue={c?.platform || "Other"}>
              {options(["Other", "Meta Ads", "Google Ads"])}
            </select>
          </label>
          <label>
            Ad account ID
            <input
              name="account_id"
              inputMode="numeric"
              pattern="[0-9]{1,32}"
              placeholder="Digits only"
              defaultValue={c?.account_id || ""}
            />
          </label>
          <label>
            External campaign ID
            <input
              name="external_id"
              inputMode="numeric"
              pattern="[0-9]{1,32}"
              placeholder="Digits only"
              defaultValue={c?.external_id || ""}
            />
          </label>
          <label>
            Start date
            <input
              name="starts_on"
              type="date"
              defaultValue={c?.starts_on || ""}
            />
          </label>
          <label>
            End date
            <input name="ends_on" type="date" defaultValue={c?.ends_on || ""} />
          </label>
          <label>
            Total impressions
            <input
              name="impressions"
              type="number"
              min="0"
              step="1"
              defaultValue={c?.impressions ?? ""}
            />
          </label>
          <label>
            Total clicks
            <input
              name="clicks"
              type="number"
              min="0"
              step="1"
              defaultValue={c?.clicks ?? ""}
            />
          </label>
        </div>
        <div>
          <h3>Target and budget</h3>
          <output className="v3-context" aria-label="Campaign summary">
            {c
              ? c.name + " · " + c.platform
              : "Enter a campaign name and budget to preview the remaining spend."}
          </output>
          {!acq && address && (
            <div className="cs-target">
              <strong>Local advertising · {target?.name}</strong>
              <p>
                {address.street && address.city && address.country
                  ? [
                      address.street,
                      address.city,
                      address.region,
                      address.postal,
                      address.country,
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : "Complete the physical address in Business profile."}
              </p>
              {address.radius && (
                <p>
                  Service radius · {address.radius} {address.units}
                </p>
              )}
              <p>
                Planning only · Address verification and paid publishing
                unavailable. Active status is local.
              </p>
            </div>
          )}
          <label>
            Lifetime budget
            <input
              name="budget"
              type="number"
              step=".01"
              min="0"
              defaultValue={c?.budget ?? ""}
            />
          </label>
          <label>
            Attributed contribution before ad spend
            <input
              name="contribution"
              type="number"
              min="0"
              step=".01"
              defaultValue={c?.contribution ?? ""}
            />
          </label>
          <label>
            Total spend
            <input
              name="spend"
              type="number"
              min="0"
              step=".01"
              required
              defaultValue={c?.spend || 0}
            />
          </label>
          <label>
            Status
            <select
              name="status"
              defaultValue={c?.status || (acq ? "Active" : "Paused")}
            >
              {(acq ||
                c?.status === "Active" ||
                (c?.review_state === "Ready to launch" &&
                  (d.role !== "owner" || d.business?.independent))) && (
                <option>Active</option>
              )}
              {options(["Paused", "Finished"])}
            </select>
          </label>
          {submitButton}
        </div>
      </form>
    );
  }
  const program = (
    <>
      <label>
        Program
        <input required name="program" />
      </label>
      <label>
        Start date
        <input type="date" name="start_date" required />
      </label>
      <label>
        Monthly revenue
        <input type="number" name="revenue" min="0" step=".01" required />
      </label>
    </>
  );
  function booking(t?: Tour) {
    return (
      <form
        onSubmit={(e) =>
          submit(
            e,
            "appointments",
            t ? { id: t.id, centre: t.centre, lead: t.lead } : {},
          )
        }
      >
        {!t && (
          <>
            {pick}
            {pickLead}
          </>
        )}
        <label>
          30-minute tour · {Intl.DateTimeFormat().resolvedOptions().timeZone}
          <input
            name="starts"
            type="datetime-local"
            required
            defaultValue={t ? localTime(t.starts) : ""}
          />
        </label>
        <label>
          Status
          <select name="status" defaultValue={t?.status}>
            {options([
              "Scheduled",
              "Confirmed",
              ...(t ? ["Completed", "No show", "Cancelled"] : []),
            ])}
          </select>
        </label>
        <label>
          Outcome
          <input name="outcome" defaultValue={t?.outcome || ""} />
        </label>
        {submitButton}
      </form>
    );
  }
  const tourDay = (t: Tour) =>
    new Date(t.starts).toLocaleDateString("sv-SE", {
      timeZone: centre(t.centre)?.zone,
    });
  const tours = (data.appointments || [])
    .filter((t) => matches(lead(t.lead)?.name, t.status, label(t.centre)))
    .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts));
  const shownTours = tours.filter((t) => !calendar || tourDay(t) === calendar);
  const metrics = data.metrics;
  const action = acq
    ? "Add daycare prospect"
    : parent
      ? "Add parent lead"
      : tour
        ? "Book tour"
        : enroll
          ? "Record enrollment"
          : "Add campaign";
  const filtered = leads.filter(
    (l) =>
      matches(l.name, l.email, l.phone, l.source, label(l.centre)) &&
      (!filter || l.stage === filter),
  );
  const records = acq ? data.prospects : leads;
  const assignedCampaigns = campaigns.filter(
    (c) =>
      (!platform || c.platform === platform) &&
      matches(
        c.name,
        c.status,
        c.platform,
        c.account_id,
        c.external_id,
        label(c.centre),
      ),
  );
  const contact = (l: Lead, s: string) => (
    <Sheet
      key={l.id}
      id={"parent-" + l.id}
      title={l.name}
      error={err}
      summary={
        <>
          {l.name}
          <p>{label(l.centre)}</p>
        </>
      }
    >
      <div className="v3-context">
        <span className="v3-pill">{s}</span>
        <h3>{label(l.centre)}</h3>
        <p>
          {l.email} {l.phone}
        </p>
        <p>
          {l.source} · {campaigns.find((c) => c.id === l.campaign)?.name}
        </p>
        <p>
          {[l.age_range, l.schedule, l.desired].filter(Boolean).join(" · ")}
        </p>
        {l.follow_up && <p>Follow up {l.follow_up}</p>}
      </div>
      {s !== "Enrolled" && can(l.centre) && (
        <form
          onSubmit={(e) => submit(e, "leads/" + l.id, { centre: l.centre })}
        >
          <label>
            Stage
            <select name="stage" defaultValue={s}>
              {options(
                stages.filter(
                  (x) => x === s || (!x.startsWith("Tour") && x !== "Enrolled"),
                ),
              )}
            </select>
          </label>
          <label>
            Follow up
            <input
              type="date"
              name="follow_up"
              defaultValue={l.follow_up || ""}
            />
          </label>
          <textarea name="note" placeholder="Add a note" />
          {submitButton}
        </form>
      )}
      {!["Enrolled", "Lost"].includes(s) && can(l.centre, "enrollments") && (
        <>
          <button className="light" onClick={() => open(l.id)}>
            Enroll
          </button>
          {form === l.id && (
            <form
              onSubmit={(e) =>
                submit(e, "leads/" + l.id, {
                  centre: l.centre,
                  stage: "Enrolled",
                })
              }
            >
              {program}
              {submitButton}
            </form>
          )}
        </>
      )}
      <h3>Activity</h3>
      {data.lead_activities
        .filter((a) => a.lead === l.id)
        .map((a) => (
          <p key={a.id}>
            {a.detail} · {now(a.created)}
          </p>
        ))}
    </Sheet>
  );
  return (
    <>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {acq ? (
        <section>
          <h2>Daycare owner acquisition</h2>
          <p>
            Agency prospects and campaigns are excluded from centre pipelines
            and enrollment metrics.
          </p>
        </section>
      ) : (
        <section className="cards">
          {Object.entries(
            analysis
              ? {
                  "Parent leads": "leads",
                  "Conversion %": "conversion",
                  "Tour conversion %": "tour_conversion",
                  "Starts this month": "month_starts",
                  "Monthly target": "monthly_target",
                  "Target achieved %": "achievement",
                  "Monthly revenue": "revenue",
                  "Ad spend": "spend",
                  "Cost per lead": "cpl",
                  "Cost per enrollment": "cpe",
                  "New enrollments": "enrollments",
                }
              : {
                  "Parent leads": "leads",
                  "New enrollments": "enrollments",
                  "Conversion %": "conversion",
                  "Ad spend": "spend",
                },
          ).map(([title, key]) => (
            <article key={key}>
              <p>{title}</p>
              <b>{metrics[key] ?? "—"}</b>
            </article>
          ))}
        </section>
      )}
      {analysis && (
        <Insights d={d} api={api} selected={selected} download={d.me.reports} />
      )}
      {!analysis && (
        <section>
          <header>
            <input
              type="search"
              placeholder="Search records"
              aria-label="Search records"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            {parent && (
              <select
                aria-label="Stage"
                value={filter}
                onChange={(e) => limit(e.target.value)}
              >
                <option value="">All stages</option>
                {options(stages)}
              </select>
            )}
            {tour && (
              <label>
                Tour date
                <input
                  type="date"
                  value={calendar}
                  onChange={(e) => day(e.target.value)}
                />
              </label>
            )}
            {parent && selected && (
              <button
                className="light"
                disabled={!filtered.length}
                onClick={() => exportContacts(filtered)}
              >
                Export contacts
              </button>
            )}
            {parent && bulkAllowed && (
              <>
                <button className="light" onClick={() => open("import")}>
                  Import CSV
                </button>
                <button className="light" onClick={() => open("bulk")}>
                  Schedule follow-ups
                </button>
              </>
            )}
            {(acq ||
              (!analysis &&
                service === "campaigns" &&
                writable.length > 0)) && (
              <button className="light" onClick={() => open("adReport")}>
                Import ad metrics
              </button>
            )}
            {acq && (
              <button className="light" onClick={() => open("campaign")}>
                Add agency campaign
              </button>
            )}
            {acq || writable.length > 0 ? (
              <button onClick={() => open("new")}>
                <Plus />
                {form === "new" ? "Close form" : action}
              </button>
            ) : (
              <small>View only</small>
            )}
          </header>
          {!acq && writable.length < centres.length && (
            <p>
              Management requires plan access, an agency service agreement and
              owner permission in Settings.
            </p>
          )}
          {form === "import" && (
            <form onSubmit={(e) => submit(e, "imports/parent-leads")}>
              {pick}
              <p>
                Up to 250 rows. Required columns are name, email and source.
                Optional columns are phone, age_range, program, schedule,
                desired and follow_up. Use YYYY-MM-DD dates.
              </p>
              <input required type="file" accept=".csv" name="content" />
              {submitButton}
            </form>
          )}
          {form === "bulk" && (
            <form onSubmit={(e) => submit(e, "follow-ups")}>
              {pick}
              <label>
                Choose open leads
                <select key={scope} name="ids" multiple required>
                  {available.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} · {l.email}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Follow up
                <input name="follow_up" type="date" required />
              </label>
              {submitButton}
            </form>
          )}
          {form === "adReport" && (
            <form
              onSubmit={(e) =>
                submit(
                  e,
                  acq ? "acquisition/campaigns/import" : "campaigns/import",
                )
              }
            >
              {pick}
              <p>
                Use lifetime totals in the same currency as your budgets. Match
                both numeric IDs to saved Meta Ads or Google Ads campaigns. Up
                to 500 rows and 200 KB. All rows must match.
              </p>
              <Csv
                headers={[
                  "platform",
                  "account_id",
                  "external_id",
                  "spend",
                  "impressions",
                  "clicks",
                ]}
                rows={campaigns
                  .filter((c) => (acq || c.centre === scope) && c.external_id)
                  .map((c) => [
                    c.platform,
                    c.account_id,
                    c.external_id,
                    c.spend,
                    c.impressions,
                    c.clicks,
                  ])}
                filename="mapped-ad-campaigns"
              />
              <small>
                CSV columns ·
                platform,account_id,external_id,spend,impressions,clicks
              </small>
              <label>
                Report CSV
                <input type="file" required accept=".csv" name="content" />
              </label>
              {submitButton}
            </form>
          )}
          {form === "campaign" && campaignForm()}
          {form === "new" &&
            (parent || acq ? (
              <form
                onSubmit={(e) => submit(e, acq ? "acquisition/leads" : "leads")}
              >
                {pick}
                <label>
                  {acq ? "Owner name" : "Parent name"}
                  <input name="name" required />
                </label>
                <label>
                  Email
                  <input type="email" name="email" required />
                </label>
                {acq ? (
                  <>
                    <label>
                      Daycare business
                      <input name="business" required />
                    </label>
                    <SalesFields data={data} />
                    <NextSteps />
                    <input name="stage" type="hidden" value="New" />
                  </>
                ) : (
                  <>
                    <Phone
                      key={"phone" + scope}
                      country={centre(scope)?.location.country}
                    />
                    {can(scope, "conversations") && (
                      <fieldset>
                        <legend>Communication consent</legend>
                        <label>
                          <input type="checkbox" name="sms_consent" /> SMS
                          opt-in
                        </label>
                        <label>
                          <input type="checkbox" name="email_consent" /> Email
                          opt-in
                        </label>
                        <label>
                          Consent source
                          <input
                            name="evidence"
                            placeholder="Required for opt-in"
                          />
                        </label>
                      </fieldset>
                    )}
                    <label>
                      Source
                      <input name="source" required defaultValue="Direct" />
                    </label>
                    <LeadBands key={"bands" + scope} />
                    <label>
                      Preferred program
                      <input name="program" />
                    </label>
                    <label>
                      Preferred schedule
                      <input name="schedule" />
                    </label>
                    <label>
                      Desired start
                      <input type="date" name="desired" />
                    </label>
                    <label>
                      Follow-up date
                      <input type="date" name="follow_up" />
                    </label>
                  </>
                )}
                {chooseCampaign}
                {submitButton}
              </form>
            ) : tour ? (
              booking()
            ) : enroll ? (
              <form
                onSubmit={(e) => {
                  const f = new FormData(e.currentTarget);
                  const id = f.get("lead");
                  void submit(e, "leads/" + id, { stage: "Enrolled" });
                }}
              >
                {pick}
                {pickLead}
                {program}
                {submitButton}
              </form>
            ) : (
              campaignForm()
            ))}
        </section>
      )}
      {err && <p role="alert">{err}</p>}
      {parent && (
        <Switcher
          label="Lead view"
          options={["List", "Pipeline"]}
          value={layout}
          change={changeLayout}
        />
      )}
      {parent && layout === "List" && (
        <section className="overflow-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Parent / centre",
                  "Stage",
                  "Source",
                  "Contact",
                  "Follow up",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td>{contact(l, l.stage)}</td>
                  <td>
                    <span className="v3-pill">{l.stage}</span>
                  </td>
                  <td>{l.source}</td>
                  <td>{l.email || l.phone || "—"}</td>
                  <td>{l.follow_up || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <p>No leads match these filters.</p>}
        </section>
      )}
      {parent && layout === "Pipeline" && (
        <div className="pipeline">
          {stages
            .filter((s) => !filter || s === filter)
            .map((s) => (
              <section key={s}>
                <h2>
                  {s} · {filtered.filter((l) => l.stage === s).length}
                </h2>
                {filtered
                  .filter((l) => l.stage === s)
                  .map((l) => contact(l, s))}
                {!filtered.some((l) => l.stage === s) && <p>No leads</p>}
              </section>
            ))}
        </div>
      )}
      {parent && (
        <Priorities
          d={d}
          selected={selected}
          api={api}
          open={(_, id) => {
            find("");
            limit("");
            target(id);
            const el = document.getElementById(
              "parent-" + id,
            ) as HTMLDetailsElement | null;
            if (el) {
              el.open = true;
              el.scrollIntoView({ block: "center" });
            }
          }}
        />
      )}
      {acq && (
        <Sales
          data={data}
          d={d}
          api={api}
          refresh={refresh}
          navigate={navigate}
          search={search}
        />
      )}
      {(acq || (!analysis && service === "campaigns")) && (
        <section>
          <h2>{acq ? "Agency acquisition" : "Parent acquisition"} campaigns</h2>
          {acq && <AdAccounts api={api} user={d.user_id} />}
          <p>
            ROI uses attributed contribution after subtracting ad spend, divided
            by ad spend. Enter both amounts to calculate it.
          </p>
          <p>
            Local tracking only. Changes here do not publish, pause or spend
            money on external platforms. Use both numeric IDs for imports and
            signed parent lead attribution.
          </p>
          <label>
            Platform
            <select
              value={platform}
              onChange={(e) => selectPlatform(e.target.value)}
            >
              <option value="">All platforms</option>
              {options(["Meta Ads", "Google Ads", "Other"])}
            </select>
          </label>
          <div
            className="campaign-directory"
            role="table"
            aria-label="Campaigns"
          >
            <div role="row" className="v3-campaign-head">
              {[
                "Campaign",
                "Channel",
                "Status",
                "Spend / budget and performance",
              ].map((h) => (
                <div role="columnheader" key={h}>
                  {h}
                </div>
              ))}
            </div>
            {assignedCampaigns.map((c) => (
              <div role="row" key={c.id}>
                <div role="cell" aria-colspan={4}>
                  <details className="campaign-row" key={c.id}>
                    <summary>
                      <b>{c.name}</b>
                      <span>{c.platform}</span>
                      <span>
                        <span className="v3-pill">{c.status}</span>
                        {!acq &&
                          c.status === "Paused" &&
                          " · " + c.review_state}
                        {c.budget != null &&
                          Number(c.spend) > Number(c.budget) && (
                            <strong>
                              {" "}
                              · Over budget by{" "}
                              {(Number(c.spend) - Number(c.budget)).toFixed(2)}
                            </strong>
                          )}
                        {c.budget != null &&
                          Number(c.budget) > 0 &&
                          Number(c.spend) === Number(c.budget) && (
                            <strong> · Budget exhausted</strong>
                          )}
                      </span>
                      <p>
                        {label(c.centre)} · Spend {c.spend} ·{" "}
                        {records.filter((l) => l.campaign === c.id).length}{" "}
                        leads · Budget {c.budget ?? "—"} · ROI{" "}
                        {c.roi == null ? "—" : c.roi + "%"}
                        {Number(c.budget) > 0 && (
                          <>
                            {" "}
                            <progress
                              max={Number(c.budget)}
                              value={Number(c.spend)}
                            />{" "}
                            {Math.round(
                              (100 * Number(c.spend)) / Number(c.budget),
                            )}
                            % spent
                          </>
                        )}
                      </p>
                    </summary>
                    <AdReports
                      api={api}
                      user={d.user_id}
                      cid={acq ? undefined : c.centre}
                      campaign={c}
                    />
                    <AdMetrics
                      c={c}
                      agency={acq}
                      leads={records.filter((r) => r.campaign === c.id).length}
                      conversions={
                        acq
                          ? data.prospects.filter(
                              (p) => p.campaign === c.id && p.stage === "Won",
                            ).length
                          : data.enrollments.filter(
                              (e) => lead(e.lead)?.campaign === c.id,
                            ).length
                      }
                    />
                    {!acq && !d.business?.independent && d.role !== "staff" && (
                      <>
                        <LandingEditor
                          cid={c.centre}
                          id={c.id}
                          d={d}
                          manage={can(c.centre)}
                          api={api}
                        />
                        <CampaignReview
                          cid={c.centre}
                          d={d}
                          api={api}
                          manage={can(c.centre)}
                          status={c.status}
                          id={c.id}
                          updated={c.ad_updated}
                        />
                      </>
                    )}
                    {acq || can(c.centre) ? (
                      <div key={c.ad_updated}>{campaignForm(c)}</div>
                    ) : (
                      <p>View only</p>
                    )}
                  </details>
                </div>
              </div>
            ))}
          </div>
          {!assignedCampaigns.length && <p>No matching campaigns.</p>}
          {!acq && !d.business?.independent && d.role !== "staff" && (
            <>
              <h3>Client approval settings</h3>
              {centres
                .filter(
                  (c) =>
                    membership(c)?.active &&
                    membership(c)?.enabled.includes("campaigns"),
                )
                .map((c) => (
                  <PolicyEditor
                    key={c.id}
                    cid={c.id}
                    name={c.name}
                    d={d}
                    api={api}
                    manage={can(c.id)}
                  />
                ))}
              <p>
                Start paused. Complete planning and review before the agency
                marks a campaign active locally. Pause active campaigns before
                editing terms.
              </p>
            </>
          )}
        </section>
      )}
      {tour && (
        <div className="v3-split">
          <section>
            <h2>Calendar</h2>
            <TourCalendar
              dates={tours.map(tourDay)}
              selected={calendar}
              onPick={day}
            />
            {calendar && (
              <button className="light" onClick={() => day("")}>
                Show all dates
              </button>
            )}
          </section>
          <section>
            <h2>Facility tours</h2>
            {shownTours.map((t) => (
              <details key={t.id}>
                <summary>
                  {lead(t.lead)?.name} · {label(t.centre)} · {t.status}
                  <p>
                    {new Date(t.starts).toLocaleString(undefined, {
                      timeZone: centre(t.centre)?.zone,
                    })}{" "}
                    {centre(t.centre)?.zone}
                  </p>
                </summary>
                {t.outcome}
                {["Scheduled", "Confirmed"].includes(t.status) &&
                  can(t.centre) &&
                  booking(t)}
              </details>
            ))}
            {!shownTours.length && <p>No matching tours.</p>}
          </section>
        </div>
      )}
      {enroll && d.role !== "staff" && (
        <Switcher
          label="Enrollment view"
          options={["Register", "Applications"]}
          value={register}
          change={tab}
        />
      )}
      {enroll && register === "Applications" && d.role !== "staff" && (
        <Applications
          d={d}
          selected={selected}
          initialLead={initialLead}
          leads={leads}
          api={api}
        />
      )}
      {enroll && (register === "Register" || d.role === "staff") && (
        <section>
          <h2>Enrollment register</h2>
          {data.enrollments
            .filter((e) =>
              matches(lead(e.lead)?.name, e.program, label(e.centre)),
            )
            .map((e) => (
              <article key={e.id}>
                <strong>
                  {lead(e.lead)?.name} · {label(e.centre)}
                </strong>
                <p>
                  {e.program} · Starts {e.start_date} · Monthly revenue{" "}
                  {e.revenue}
                </p>
              </article>
            ))}
          {!data.enrollments.length && <p>No enrollments recorded yet.</p>}
        </section>
      )}
    </>
  );
}

function exportContacts(records: Lead[]) {
  const fields = [
    "name",
    "email",
    "source",
    "phone",
    "age_range",
    "schedule",
    "desired",
    "follow_up",
  ] as const;
  function escape(value: string | undefined) {
    const s = value || "";
    return (
      '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
    );
  }
  const csv = [
    fields.join(","),
    ...records.map((r) => fields.map((k) => escape(r[k])).join(",")),
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "parent-contacts.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function TourCalendar({
  dates,
  selected,
  onPick,
}: {
  dates: string[];
  selected: string;
  onPick: (date: string) => void;
}) {
  const [month, choose] = useState(
    () =>
      new Date(
        (selected || new Date().toLocaleDateString("sv-SE")).slice(0, 7) +
          "-01T12:00",
      ),
  );
  const year = month.getFullYear(),
    m = month.getMonth();
  const days = new Date(year, m + 1, 0).getDate();
  return (
    <div className="tour-month">
      <header>
        <button
          className="light"
          onClick={() => choose(new Date(year, m - 1, 1))}
        >
          Previous
        </button>
        <strong>
          {month.toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })}
        </strong>
        <button
          className="light"
          onClick={() => choose(new Date(year, m + 1, 1))}
        >
          Next
        </button>
      </header>
      <div>
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => (
          <span key={name}>{name}</span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const key = new Date(year, m, i + 1).toLocaleDateString("sv-SE");
          const count = dates.filter((d) => d === key).length;
          return (
            <button
              className={key === selected ? "" : "light"}
              key={key}
              style={
                i === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined
              }
              aria-label={key + " · " + count + " tours"}
              onClick={() => onPick(selected === key ? "" : key)}
            >
              {i + 1}
              {count > 0 && <b>{count}</b>}
            </button>
          );
        })}
      </div>
      <button className="light" onClick={() => onPick("")}>
        All dates
      </button>
    </div>
  );
}

function AdMetrics({
  c,
  agency,
  leads,
  conversions,
}: {
  c: Campaign;
  agency: boolean;
  leads: number;
  conversions: number;
}) {
  const ratio = (n: number | null, d: number | null, pct = false) =>
    d && n != null
      ? ((Number(n) * (pct ? 100 : 1)) / Number(d)).toFixed(2) +
        (pct ? "%" : "")
      : "—";
  return (
    <>
      <p>
        {c.starts_on || "No start date"} → {c.ends_on || "No end date"} ·{" "}
        {c.metric_source} update {now(c.ad_updated)}
      </p>
      {c.external_id && (
        <p>
          Account {c.account_id} · Campaign {c.external_id}
        </p>
      )}
      <div className="performanceGrid">
        {Object.entries({
          "Budget remaining":
            c.budget == null
              ? "—"
              : Math.max(0, Number(c.budget) - Number(c.spend)).toFixed(2),
          Impressions: c.impressions ?? "—",
          Clicks: c.clicks ?? "—",
          "Click-through rate": ratio(c.clicks, c.impressions, true),
          "Cost per click": ratio(c.spend, c.clicks),
          "Cost per lead": ratio(c.spend, leads),
          [agency ? "Clients won" : "Enrollments"]: conversions,
          "Conversion rate": ratio(conversions, leads, true),
          [agency ? "Cost per client" : "Cost per enrollment"]: ratio(
            c.spend,
            conversions,
          ),
        }).map(([label, value]) => (
          <article key={label}>
            <p>{label}</p>
            <b>{value}</b>
          </article>
        ))}
      </div>
      <small>
        Lifetime results use records linked to this campaign. Missing inputs and
        rates with no denominator appear as a dash.
      </small>
    </>
  );
}
