"use client";
import { Numbers, Sheet, Modal } from "./surfaces";

import { Marketing, brand } from "./marketing";
import { Auth, AccessFrame } from "./auth";
import {
  NewCentreProfile,
  Locations,
  LocationContext,
  type Business,
} from "./locations";
import Overview from "./overview";
import Priorities from "./priorities";
import {
  Join,
  Documents,
  DownloadFile,
  Upload,
  WorkForm,
  Team,
  type TeamData,
  type DocumentRow,
  type Member,
} from "./operations";
import { locked, type MembershipData } from "./memberships";
import { GrowthPage, Delegation, operational } from "./growth";
import { useQueryClient } from "@tanstack/react-query";
import { Frame, type Me, type Notice, type Report } from "./navigation";
import { Pages } from "./pages";
import { useLive } from "./live";
import { SignOutButton } from "@clerk/nextjs";
import { useEffect } from "react";

import Link from "next/link";
import { useState, FormEvent, useSyncExternalStore } from "react";
import { useAuth, SignInButton, UserButton } from "@clerk/nextjs";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Building2,
  Plus,
  ArrowRight,
  Users,
  CalendarClock,
  CheckCheck,
  Search,
  X,
} from "lucide-react";
type Centre = {
  partner: string | null;
  location: Record<string, string> & { hours?: Record<string, string> };
  services: string[];
  zone: string;
  growth_updated: string | null;
  id: string;
  name: string;
  owner_name: string;
  tier: string;
  capacity: number;
  enrolled: number;
  target: number;
};
export type Task = {
  priority: string;
  category: string;
  assignee: string | null;
  instructions: string;
  cadence: string;
  onboarding: boolean;
  id: string;
  centre: string;
  title: string;
  due: string;
  status: string;
  overdue: boolean;
};
type Feed = { action: string; task: string; note: string; id: string };
type Template = { name: string; id: string; steps: string[] };
export type Data = {
  partner_locations: Business["locations"];
  representative: boolean;
  business: Business | null;
  selectLocation: (id: string) => void;
  user_id: string;
  roster: Member[];
  team: TeamData;
  documents: DocumentRow[];
  memberships: MembershipData;
  me: Me;
  inbox: Notice[];
  reports: Report[];
  agency: string;
  role: string;
  centres: Centre[];
  tasks: Task[];
  events: Feed[];
  templates: Template[];
};
const demo = process.env.NEXT_PUBLIC_DEMO === "1";
export default function Page() {
  return demo ? <Demo /> : <Secure />;
}
function Demo() {
  const [token, set] = useState("");
  return token ? (
    <Workspace key={token} token={async () => token} change={set} />
  ) : (
    <Marketing
      login={
        <button onClick={() => set("admin")}>
          Enter as agency admin <ArrowRight />
        </button>
      }
    />
  );
}
function Secure({ owner = false }: { owner?: boolean }) {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  return !isLoaded ? null : isSignedIn ? (
    <Workspace key={userId} token={getToken} />
  ) : owner ? (
    <Auth mode="sign-in" />
  ) : (
    <Marketing login={<SignInButton />} />
  );
}
type Props = {
  token: () => Promise<string | null>;
  change?: (s: string) => void;
  logout?: () => void;
};
function Workspace(props: Props) {
  const [location, selectLocation] = useState("");
  return (
    <LocationContext.Provider value={location}>
      <Scoped
        key={location}
        {...props}
        location={location}
        selectLocation={selectLocation}
      />
    </LocationContext.Provider>
  );
}
type Scope = Props & { location: string; selectLocation: (id: string) => void };
function Scoped(props: Scope) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Board {...props} />
    </QueryClientProvider>
  );
}
function Board({ token, change, logout, location, selectLocation }: Scope) {
  const [view, go] = useState("Overview"),
    [selected, choose] = useState(""),
    [search, find] = useState(""),
    [filter, limit] = useState(""),
    [modal, open] = useState(""),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [code, show] = useState("");
  const [edit, editing] = useState<Task>(),
    [priority, prioritize] = useState(""),
    [assigned, assign] = useState("");
  async function api(route: string, body?: object) {
    const r = await fetch("/api/v1/" + route, {
      headers: {
        Authorization: "Bearer " + (await token()),
        ...(location ? { "X-CareScale-Location": location } : {}),
        "Content-Type": "application/json",
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await r.json();
    if (!r.ok)
      throw Error(
        typeof json.detail === "string"
          ? json.detail
          : "Check the information entered and try again.",
      );
    return json;
  }
  const cache = useQueryClient();
  const q = useQuery<Data>({
    queryKey: ["board"],
    queryFn: async () => {
      const [me, memberships] = await Promise.all([
        api("me"),
        api("memberships"),
      ]);
      if (!me.active) return { me, memberships };
      const [workspace, plans, inbox] = await Promise.all(
        ["centres", "tasks", "notifications"].map((route) => api(route)),
      );
      return {
        memberships,
        documents: await api("documents"),
        team: ["owner", "admin"].includes(workspace.role)
          ? await api("team")
          : null,
        ...workspace,
        selectLocation,
        business: ["staff", "owner"].includes(workspace.role)
          ? await api("business")
          : null,
        ...plans,
        me,
        inbox,
        reports: me.reports ? await api("reports") : [],
      };
    },
    retry: false,
    refetchInterval: 15000,
  });
  const [focus, target] = useState(""),
    [toast, tell] = useState("");
  async function sync() {
    await Promise.all([
      q.refetch(),
      cache.invalidateQueries({ queryKey: ["operations"] }),
    ]);
  }
  useLive(token, () => void sync(), !!q.data);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => tell(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (focus) {
      const el = document.getElementById(focus) as HTMLDetailsElement | null;
      if (el) {
        el.open = true;
        el.scrollIntoView({ block: "center" });
      }
    }
  }, [focus, view]);
  async function read(id?: string) {
    try {
      await api("notifications/read", id ? { id } : {});
      await q.refetch();
      return true;
    } catch {
      warn("Could not mark notifications read. Try again.");
      return false;
    }
  }
  function navigate(v: string, id = "", task = "") {
    prioritize("");
    assign("");
    target(task);

    choose(id);
    go(v);
    find("");
    limit("");
    warn("");
  }
  async function save(
    e: FormEvent<HTMLFormElement>,
    route: string,
    extra: object = {},
  ) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form),
      body: Record<string, unknown> = Object.fromEntries(f);
    if (
      route === "task-templates" &&
      q.data?.templates.some((t) => t.name === String(body.name).trim()) &&
      !window.confirm("Replace the saved checklist for future assignments?")
    )
      return;
    if (route === "centres" && body.country) {
      const profile: Record<string, unknown> = { language: "en" };
      for (const k of [
        "phone",
        "zone",
        "program",
        "country",
        "street",
        "city",
        "region",
        "postal",
        "currency",
        "units",
      ]) {
        profile[k] = body[k] || null;
        delete body[k];
      }
      body.profile = profile;
    }
    if (route === "business/location") {
      for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
        delete body[day];
      for (const key in body) if (!body[key]) body[key] = null;
    }
    if (route === "tasks") body.centres = f.getAll("centres");
    if (route === "task-templates")
      body.steps = String(body.steps)
        .split("\n")
        .filter((s) => s.trim());
    if (route === "centres" && !body.template) delete body.template;
    lock(true);
    warn("");
    try {
      const result = await api(route, { ...body, ...extra });
      await sync();
      if (
        route !== "business/location" &&
        !route.startsWith("memberships/") &&
        !route.endsWith("services") &&
        !["me", "settings", "branding"].includes(route)
      )
        form.reset();
      tell(route.startsWith("tasks/") ? "Task updated" : "Changes saved");
      if (result.code) show(result.code);
      else {
        open("");
        if (route === "centres") navigate("Overview", result.id);
        if (route === "work") navigate("Action plans", selected);
        if (route === "tasks") navigate("Action plans", selected);
      }
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  const d = q.error ? undefined : q.data;
  if (!d)
    return (
      <main className="login">
        {brand}
        {q.isLoading ? (
          <div className="animate-pulse skeleton">Loading workspace…</div>
        ) : (
          <>
            {q.error?.message}
            {!demo && q.error?.message === "Invitation required" && (
              <Link href="/onboarding">Set up a new business</Link>
            )}
            {location && (
              <button onClick={() => selectLocation("")}>
                Return to primary workspace
              </button>
            )}
            {logout && <button onClick={logout}>Sign out</button>}
            <button onClick={() => q.refetch()}>Retry</button>
            {!demo && (
              <form onSubmit={(e) => save(e, "users/accept")}>
                <input required placeholder="Invitation code" name="code" />
                <button>Accept invite</button>
                {error}
                <UserButton />
              </form>
            )}
          </>
        )}
      </main>
    );
  if (!d.me.active) {
    const sub = d.memberships.subscriptions[0];
    return (
      <main className="login">
        {brand}
        <h1>Membership {sub.effective}</h1>
        <p>
          {sub.name} · {sub.tier}
        </p>
        <p>Contact your agency to restore your plan.</p>
        {d.me.role === "owner" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                confirm(
                  "End agency access, disable integrations and revoke invitations and portal links?",
                )
              )
                save(e, "business/partner", { linked: false, confirm: true });
            }}
          >
            <button>Disconnect agency and manage independently</button>
          </form>
        )}
        {d.me.upgrade && <a href={d.me.upgrade}>View plans on Skool ↗</a>}
        {sub.export_until && d.me.role === "owner" && (
          <>
            <p>
              Export available until{" "}
              {new Date(sub.export_until).toLocaleString()}
            </p>
            <button
              onClick={async () => {
                try {
                  const records = await api("memberships/export/archive");
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(
                    new Blob([JSON.stringify(records)], {
                      type: "application/json",
                    }),
                  );
                  a.download = "centre-archive.json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                } catch {
                  warn("Export unavailable");
                }
              }}
            >
              Download centre data
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {logout ? (
          <button onClick={logout}>Sign out</button>
        ) : change ? (
          <button onClick={() => change("admin")}>Back to agency</button>
        ) : (
          <SignOutButton />
        )}
      </main>
    );
  }
  const admin = d.role === "admin",
    reviewer = admin || d.role === "agent";
  const current =
    d.centres.find((c) => c.id === selected) ||
    (!admin ? d.centres[0] : undefined);
  const rows = current ? [current] : d.centres;
  const tasks = d.tasks.filter((t) => !current || t.centre === current.id);
  const done = (list: Task[]) =>
    list.filter((t) => t.status === "Completed").length;
  const sum = (key: "enrolled" | "capacity") =>
    rows.reduce((s, c) => s + c[key], 0);
  const overdue = tasks.filter((t) => t.overdue).length;
  const matches = (s: string) => s.toLowerCase().includes(search.toLowerCase());
  const k = d.business?.counts;
  const cards = [
    ...(k
      ? ([
          ["New enquiries", k.enquiries, Users],
          ["Upcoming tours", k.tours, CalendarClock],
          ["Follow-ups due", k.followups, CheckCheck],
          [
            "Enquiry conversion",
            k.total ? Math.round((100 * k.enrolled) / k.total) + "%" : "—",
            Building2,
          ],
        ] as const)
      : []),
    ...(admin && !current
      ? ([["Client centres", rows.length, Building2]] as const)
      : ([["Enrolled", sum("enrolled"), Users]] as const)),
    ["Available spaces", sum("capacity") - sum("enrolled"), Building2],
    ["Tasks completed", done(tasks) + " / " + tasks.length, CheckCheck],
    ["Overdue", overdue, CalendarClock],
  ] as const;
  const list = tasks
    .filter((t) => view !== "Onboarding" || t.onboarding)
    .filter((t) =>
      view === "Overview"
        ? reviewer
          ? t.status === "Review"
          : (!t.assignee || t.assignee === d.user_id) &&
            !["Completed", "Review"].includes(t.status)
        : (!priority || t.priority === priority) &&
          (!assigned || t.assignee === assigned) &&
          matches(t.title + " " + t.category) &&
          (!filter || (filter === "Overdue" ? t.overdue : t.status === filter)),
    );
  const templateOptions = d.templates.map((t) => (
    <option key={t.id} value={t.id}>
      {t.name}
    </option>
  ));
  return (
    <Frame
      d={d}
      view={view}
      selected={current?.id || ""}
      navigate={navigate}
      templates={() => open("Templates")}
      read={read}
      exit={
        logout ? (
          <button onClick={logout}>Sign out</button>
        ) : change ? (
          <button onClick={() => change("")}>Sign out</button>
        ) : (
          <SignOutButton>
            <button>Sign out</button>
          </SignOutButton>
        )
      }
    >
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <main>
        {change && !admin && (
          <button className="light" onClick={() => change("admin")}>
            Back to agency
          </button>
        )}
        <header>
          <div>
            <small>
              {demo ? "Demo · " : ""}
              {view === "Overview" ? "Welcome, " + d.me.name + " · " : ""}
              {admin ? "Agency workspace" : d.role}
            </small>
            <h1>
              {view === "Overview"
                ? current?.name || "Agency overview"
                : view === "Action plans"
                  ? reviewer
                    ? "Growth Action Plans"
                    : "My Tasks"
                  : view === "Centres"
                    ? "Childcare Centres"
                    : view}
            </h1>
          </div>
          {admin &&
            ![
              "Membership",
              "Team Management",
              "Documents",
              "Automations",
              "AI Assistants",
              "Integrations",
            ].includes(view) &&
            !operational.includes(view) && (
              <button
                onClick={() =>
                  open(
                    current || view === "Action plans"
                      ? "Assign plan"
                      : "Add centre",
                  )
                }
              >
                <Plus />
                {current || view === "Action plans"
                  ? "Assign plan"
                  : "Add centre"}
              </button>
            )}
        </header>
        {current && view === "Overview" && (
          <div className="flex flex-wrap gap-3 items-center mb-5">
            <span>
              {current.owner_name} · {current.tier} · Target {current.target} /
              month
            </span>
            {admin && (
              <button className="light" onClick={() => navigate("Centres")}>
                All centres
              </button>
            )}
            {admin && (
              <button className="light" onClick={() => open("Edit centre")}>
                Edit centre
              </button>
            )}
            {admin && change && (
              <button
                className="light"
                onClick={async () => {
                  try {
                    const result = await api("auth/demo-owner/" + current.id);
                    show(result.code);
                    open("Owner sign in");
                  } catch {
                    warn("Owner code unavailable");
                  }
                }}
              >
                Owner code
              </button>
            )}
            {admin && change && (
              <button onClick={() => change("owner-" + current.id)}>
                Open as owner
              </button>
            )}
            {!demo && (admin || d.role === "owner") && (
              <button onClick={() => open("Invite")}>Invite user</button>
            )}
          </div>
        )}
        {!modal && error && <p role="alert">{error}</p>}
        {(view === "AI Assistant" || view === "AI Assistants") && (
          <Copilot
            key={current?.id}
            d={d}
            centres={rows}
            api={api}
            tell={tell}
            navigate={navigate}
          />
        )}
        {view === "Automations" && d.role === "owner" && current && (
          <div className="ops">
            <Workflows
              key={current.id}
              cid={current.id}
              d={d}
              api={api}
              tell={tell}
            />
          </div>
        )}
        {admin && (view === "Automations" || view === "Integrations") && (
          <Operations
            workspace={d}
            key={view + current?.id}
            upgrade={d.me.upgrade}
            view={view}
            centres={rows}
            api={api}
            tell={tell}
          />
        )}
        {["Team Management", "My Team"].includes(view) && d.team && (
          <Team
            d={d}
            cid={current?.id || ""}
            busy={busy}
            save={save}
            invite={() => {
              show("");
              open("Invite");
            }}
          />
        )}
        {view === "Documents" && (
          <Documents
            key={selected}
            d={d}
            cid={current?.id || ""}
            token={token}
            refresh={sync}
          />
        )}
        {view === "Onboarding" && (
          <section>
            <h2>Onboarding progress</h2>
            {rows.map((c) => {
              const ts = tasks.filter((t) => t.centre === c.id && t.onboarding);
              return (
                <div className="op-row" key={c.id}>
                  <div>{c.name}</div>
                  <progress max={ts.length || 1} value={done(ts)} />
                  {done(ts)} / {ts.length} approved
                </div>
              );
            })}
          </section>
        )}
        {operational.includes(view) && locked(view, d.me.enabled) && (
          <section>
            <h2>{view} is locked</h2>
            <p>
              Access is unavailable on this membership. Contact {d.agency} about
              upgrading.
            </p>
            {d.me.upgrade && <a href={d.me.upgrade}>Upgrade on Skool ↗</a>}
          </section>
        )}
        {operational.includes(view) && !locked(view, d.me.enabled) && (
          <GrowthPage
            initialLead={
              ["Conversations", "Parent Leads", "Enrollments"].includes(view)
                ? focus
                : ""
            }
            d={d}
            view={view}
            selected={view === "Agency Acquisition" ? "" : current?.id || ""}
            navigate={navigate}
            api={api}
            refresh={sync}
          />
        )}
        {view === "Settings" && admin && (
          <article>
            <h2>Connect an independent business</h2>
            <p>
              Share your agency name and representative ID with the business
              owner. Once authorised, open the location from Switch Workspace.
            </p>
            <p>
              {d.agency} · <code>{d.user_id}</code>
            </p>
          </article>
        )}
        {view === "Settings" && d.business && <Locations d={d} save={save} />}
        {view === "Settings" && d.role === "owner" && current?.partner && (
          <Delegation centre={current} save={save} />
        )}
        <Pages
          key={view}
          d={d}
          view={view}
          selected={current?.id || ""}
          save={save}
          busy={busy}
          navigate={navigate}
        />
        {view === "Overview" && (
          <section className="cards">
            {cards.slice(0, 4).map(([label, value, Icon]) => (
              <article key={label}>
                <Icon />
                <p>{label}</p>
                <b>{value}</b>
              </article>
            ))}
          </section>
        )}
        {view === "Overview" && (
          <>
            <div className="v3-strip">
              {cards.slice(4).map(([label, value]) => (
                <span key={label}>
                  {label} <b>{value}</b>
                </span>
              ))}
              <span>
                {reviewer
                  ? "Check evidence submitted by your centres"
                  : "See assignments and approaching deadlines"}
              </span>
              <button
                className="light"
                onClick={() => navigate("Action plans", current?.id || "")}
              >
                {reviewer ? "Review tasks" : "View my tasks"} · {list.length}
              </button>
            </div>
            <Overview d={d} api={api} cid={current?.id} navigate={navigate} />
          </>
        )}
        {view === "Overview" && (
          <Priorities
            key={current?.id || "all"}
            compact
            d={d}
            api={api}
            selected={current?.id || ""}
            open={(cid, id) => navigate("Parent Leads", cid, id)}
          />
        )}
        {view === "Centres" && admin && !current && (
          <Numbers
            items={[
              ["Client centres", rows.length],
              ["Enrolled", sum("enrolled")],
              ["Open places", sum("capacity") - sum("enrolled")],
              ["Overdue tasks", overdue],
            ]}
          />
        )}
        {admin && !current && ["Overview", "Centres"].includes(view) && (
          <section>
            <header>
              <h2>Childcare centres · {rows.length}</h2>
              <label>
                <Search />
                <input
                  placeholder="Search centres"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
              </label>
            </header>
            <div className="overflow-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Centre / Owner",
                      "Plan",
                      "Occupancy",
                      "Monthly goal",
                      "Task progress",
                      "Overdue",
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .filter((c) => matches(c.name + c.owner_name + c.tier))
                    .map((c) => {
                      const ct = tasks.filter((t) => t.centre === c.id),
                        late = ct.filter((t) => t.overdue).length;
                      return (
                        <tr key={c.id}>
                          <td>
                            <button
                              className="link"
                              onClick={() => navigate("Overview", c.id)}
                            >
                              {c.name}
                            </button>
                            {c.owner_name}
                            <p>
                              {[
                                c.location.street,
                                c.location.city,
                                c.location.region,
                                c.location.postal,
                                c.location.country,
                              ]
                                .filter(Boolean)
                                .join(", ") || "Address pending"}
                            </p>
                            <span className="cs-stage">
                              {c.services.length
                                ? c.services.length + " delegated services"
                                : "View only"}
                            </span>
                          </td>
                          <td>
                            <small>{c.tier}</small>
                          </td>
                          <td>
                            {c.enrolled} / {c.capacity}
                          </td>
                          <td>{c.target}</td>
                          <td>
                            <progress value={done(ct)} max={ct.length || 1} />{" "}
                            {Math.round((done(ct) * 100) / (ct.length || 1))}%
                          </td>
                          <td className={late ? "late" : ""}>{late}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {view === "Activity" ? (
          <section>
            <h2>Recent activity</h2>
            {d.events
              .filter((e) => tasks.some((t) => t.id === e.task))
              .map((e) => (
                <article key={e.id}>
                  {tasks.find((t) => t.id === e.task)?.title} · {e.action}
                  <p>{e.note}</p>
                </article>
              ))}
            {!tasks.some((t) => d.events.some((e) => e.task === t.id)) && (
              <p>No submissions yet.</p>
            )}
          </section>
        ) : (
          ["Overview", "Action plans", "Onboarding"].includes(view) && (
            <section>
              <header>
                <h2>
                  {view === "Overview"
                    ? reviewer
                      ? "Awaiting review"
                      : "Today’s priorities"
                    : view === "Onboarding"
                      ? "Onboarding checklist"
                      : "Tasks"}
                </h2>
                {view === "Overview" ? (
                  <button
                    className="light"
                    onClick={() => navigate("Action plans", selected)}
                  >
                    All tasks <ArrowRight />
                  </button>
                ) : (
                  <div className="flex gap-2 flex-wrap">
                    {reviewer && (
                      <button
                        disabled={!rows.length}
                        onClick={() => {
                          editing(undefined);
                          open("New task");
                        }}
                      >
                        New task
                      </button>
                    )}
                    <select
                      value={priority}
                      onChange={(e) => prioritize(e.target.value)}
                      aria-label="Priority"
                    >
                      <option value="">All priorities</option>
                      {["Normal", "High", "Urgent"].map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                    <select
                      value={assigned}
                      onChange={(e) => assign(e.target.value)}
                      aria-label="Assignee"
                    >
                      <option value="">All assignees</option>
                      {d.roster
                        .filter((m) => !current || m.centre === current.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                    <input
                      placeholder="Search tasks"
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                    <select
                      aria-label="Status"
                      onChange={(e) => limit(e.target.value)}
                    >
                      <option value="">All statuses</option>
                      {[
                        "Overdue",
                        "Open",
                        "Review",
                        "Rejected",
                        "Completed",
                      ].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}
              </header>
              {view !== "Overview" && (
                <Numbers
                  items={[
                    ["Matching tasks", list.length],
                    ["Completed", done(list)],
                    [
                      "Awaiting review",
                      list.filter((t) => t.status === "Review").length,
                    ],
                    ["Overdue", list.filter((t) => t.overdue).length],
                  ]}
                />
              )}
              {!list.length && <p>No matching tasks.</p>}
              {list.map((t) => (
                <Sheet
                  error={error}
                  key={t.id + t.status}
                  id={t.id}
                  title={t.title}
                  summary={
                    <>
                      <span>{t.title}</span>{" "}
                      <small className={t.overdue ? "late" : ""}>
                        {t.status} · {t.due}
                      </small>
                      <p>
                        {d.centres.find((c) => c.id === t.centre)?.name} ·{" "}
                        {t.priority} · {t.category} ·{" "}
                        {d.roster.find((m) => m.id === t.assignee)?.name ||
                          "Centre team"}
                        {t.cadence !== "Once" ? " · " + t.cadence : ""}
                      </p>
                    </>
                  }
                >
                  <div className="v3-context">
                    <span className="v3-pill">{t.status}</span>
                    <h3>{d.centres.find((c) => c.id === t.centre)?.name}</h3>
                    <p>
                      {t.priority} priority · {t.category} · {t.cadence}
                    </p>
                    <p className={t.overdue ? "late" : ""}>
                      Due {t.due} ·{" "}
                      {d.roster.find((m) => m.id === t.assignee)?.name ||
                        "Centre team"}
                    </p>
                  </div>
                  {t.instructions && <p>{t.instructions}</p>}
                  {reviewer && ["Open", "Rejected"].includes(t.status) && (
                    <button
                      className="light"
                      onClick={() => {
                        document
                          .querySelector<HTMLDialogElement>(
                            "dialog.v3-side[open]",
                          )
                          ?.close();
                        editing(t);
                        open("Edit task");
                      }}
                    >
                      Edit task
                    </button>
                  )}
                  {d.documents
                    .filter((f) => f.task === t.id)
                    .map((f) => (
                      <DownloadFile key={f.id} file={f} token={token} />
                    ))}
                  {!reviewer &&
                    (!t.assignee || t.assignee === d.user_id) &&
                    ["Open", "Rejected"].includes(t.status) && (
                      <Upload
                        d={d}
                        task={t}
                        cid={t.centre}
                        refresh={sync}
                        token={token}
                      />
                    )}
                  <h3>Task history</h3>
                  {!d.events.some((e) => e.task === t.id) && (
                    <p>No activity recorded yet.</p>
                  )}
                  {d.events
                    .filter((e) => e.task === t.id)
                    .map((e) => (
                      <p key={e.id}>
                        {e.action} · {e.note}
                      </p>
                    ))}
                  {(reviewer
                    ? t.status === "Review"
                    : (!t.assignee || t.assignee === d.user_id) &&
                      ["Open", "Rejected"].includes(t.status)) && (
                    <form
                      onSubmit={(e) =>
                        save(e, "tasks/" + t.id, {
                          action: (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute("value"),
                        })
                      }
                    >
                      <textarea
                        name="note"
                        required
                        placeholder={
                          reviewer
                            ? "Review feedback"
                            : "Written evidence or a link. Never include passwords."
                        }
                      />
                      <div className="flex gap-2">
                        <button
                          disabled={busy}
                          value={reviewer ? "Completed" : "Review"}
                        >
                          {reviewer ? "Approve" : "Submit evidence"}
                        </button>
                        {reviewer && (
                          <button
                            disabled={busy}
                            className="light"
                            value="Rejected"
                          >
                            Request changes
                          </button>
                        )}
                      </div>
                    </form>
                  )}
                </Sheet>
              ))}
            </section>
          )
        )}
      </main>
      {modal && (
        <Modal
          title={modal}
          close={() => {
            open("");
            warn("");
            show("");
          }}
        >
          <header>
            <h2>{modal}</h2>
            <button
              className="light"
              aria-label="Close"
              onClick={() => {
                open("");
                warn("");
                show("");
              }}
            >
              <X />
            </button>
          </header>
          {error && <p role="alert">{error}</p>}
          {(modal === "Add centre" || modal === "Edit centre") && (
            <form
              onSubmit={(e) =>
                save(e, current ? "centres/" + current.id : "centres")
              }
            >
              {[
                "name",
                "owner_name",
                "capacity",
                "enrolled",
                "target",
                "tier",
              ].map((name, i) => (
                <label key={name}>
                  {
                    [
                      "Centre name",
                      "Owner",
                      "Capacity",
                      "Enrolled",
                      "Monthly target",
                      "Membership tier",
                    ][i]
                  }
                  {name === "tier" ? (
                    <select
                      required
                      name="tier"
                      defaultValue={current?.tier || "Standard"}
                    >
                      {d.memberships.plans.map((p) => (
                        <option key={p.id}>{p.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      name={name}
                      readOnly={
                        name === "enrolled" &&
                        !!current &&
                        !current.services.includes("enrollments")
                      }
                      defaultValue={
                        current?.[
                          name as
                            | "capacity"
                            | "enrolled"
                            | "target"
                            | "name"
                            | "owner_name"
                        ] ?? undefined
                      }
                      type={i >= 2 && i <= 4 ? "number" : "text"}
                      min={i === 2 ? 1 : 0}
                      required
                    />
                  )}
                </label>
              ))}
              {!current && <NewCentreProfile />}
              {!current && (
                <select
                  name="template"
                  aria-label="Onboarding template"
                  defaultValue={
                    d.templates.find((t) => t.name === "Centre onboarding")?.id
                  }
                >
                  {templateOptions}
                </select>
              )}
              <button disabled={busy}>
                {current ? "Save centre" : "Create & assign"}
              </button>
            </form>
          )}
          {modal === "Owner sign in" && (
            <p>
              Demo sign-in code for {current?.name} at{" "}
              <Link href="/owner">/owner</Link>{" "}
              <strong data-testid="owner-code">{code}</strong>
            </p>
          )}
          {["New task", "Edit task"].includes(modal) && (
            <WorkForm
              task={edit}
              d={d}
              busy={busy}
              save={save}
              cid={current?.id || ""}
              onboarding={view === "Onboarding"}
            />
          )}
          {modal === "Templates" && (
            <form onSubmit={(e) => save(e, "task-templates")}>
              <p>
                One task per line. Saving an existing name replaces its steps
                for future assignments.
              </p>
              <select
                aria-label="Edit template"
                onChange={(e) => {
                  const f = e.target.form!,
                    t = d.templates.find((t) => t.id === e.target.value);
                  (f.elements.namedItem("name") as HTMLInputElement).value =
                    t?.name || "";
                  (f.elements.namedItem("steps") as HTMLTextAreaElement).value =
                    t?.steps.join("\n") || "";
                }}
              >
                <option value="">New template</option>
                {templateOptions}
              </select>
              <input required name="name" placeholder="Template name" />
              <textarea
                rows={9}
                required
                name="steps"
                placeholder="Task titles"
              />
              <button disabled={busy}>Save template</button>
            </form>
          )}
          {modal === "Assign plan" && (
            <form onSubmit={(e) => save(e, "tasks")}>
              <select name="template" required>
                {templateOptions}
              </select>
              {d.centres.map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    name="centres"
                    value={c.id}
                    defaultChecked={current?.id === c.id}
                  />
                  {c.name}
                </label>
              ))}
              <button disabled={busy}>Assign tasks</button>
            </form>
          )}
          {modal === "Invite" &&
            (code ? (
              <p>
                Share privately. Valid for seven days.{" "}
                <strong data-testid="invite-code">{code}</strong>
                {demo && " · Accept on /owner with the invited email."}
              </p>
            ) : (
              <form onSubmit={(e) => save(e, "users/invite")}>
                <label>
                  Centre
                  <select required name="centre" defaultValue={current?.id}>
                    {rows.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  type="email"
                  required
                  name="email"
                  placeholder="Verified email"
                />
                <select name="role">
                  <option>staff</option>
                  {admin && (
                    <>
                      <option>owner</option>
                      <option>agent</option>
                    </>
                  )}
                </select>
                <button>Create invitation code</button>
              </form>
            ))}
        </Modal>
      )}
    </Frame>
  );
}

const storageKey = "levels.demo.owner";
function subscribe(listener: () => void) {
  window.addEventListener("owner-session", listener);
  return () => window.removeEventListener("owner-session", listener);
}
function updateSession(value: string) {
  if (value) sessionStorage.setItem(storageKey, value);
  else sessionStorage.removeItem(storageKey);
  window.dispatchEvent(new Event("owner-session"));
}
export function OwnerPage() {
  return demo ? <OwnerLogin /> : <Secure owner />;
}
function OwnerLogin() {
  const session = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(storageKey) || "",
    () => null,
  );
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  async function enter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get("code");
    setPending(true);
    setMessage("");
    try {
      const r = await fetch("/api/v1/auth/demo-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!r.ok) {
        setMessage("Check your owner code and try again.");
        return;
      }
      updateSession((await r.json()).token);
    } catch {
      setMessage("Unable to reach the sign-in service. Please try again.");
    } finally {
      setPending(false);
    }
  }
  if (session === null) return null;
  if (session)
    return (
      <Workspace
        key={session}
        token={async () => session}
        logout={() => updateSession("")}
      />
    );
  return (
    <AccessFrame>
      <h1>Owner and team sign in</h1>
      <p>Enter your personal team code or the centre owner code.</p>
      <form onSubmit={enter}>
        <label className="flex-col !items-stretch">
          Owner code
          <input name="code" autoComplete="off" required type="password" />
        </label>
        {message && <p role="alert">{message}</p>}
        <button disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
          <ArrowRight />
        </button>
      </form>
      <button
        className="light"
        onClick={() => updateSession("member-carescale-demo")}
      >
        Explore independent owner demo
      </button>
      <Join />
    </AccessFrame>
  );
}
import Workflows from "./workflows";
import Operations from "./automations";
import Copilot from "./copilot";
