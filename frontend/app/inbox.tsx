import { Phone } from "./onboarding/controls";
import { DraftReview } from "./copilot";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Send,
  MessageSquare,
  Archive,
  UserRound,
  CalendarDays,
  ChevronDown,
} from "lucide-react";
import type { Growth, Props } from "./growth";
type Thread = {
  lead: string;
  centre: string;
  unread: number;
  assignee: string | null;
  archived: boolean;
  manual: boolean;
  managed: boolean;
  sms: boolean;
  email: boolean;
  blocked: boolean;
};
type Settings = Record<string, string | number | null>;
type Info = {
  threads: Thread[];
  demo: boolean;
  settings: Record<string, Settings>;
  tasks: {
    id: string;
    lead: string;
    title: string;
    status: string;
    due: string;
  }[];
  usage: {
    centre: string;
    sms: number;
    email: number;
    failed: number;
    received: number;
    estimate: string | null;
  }[];
};
type Context = Props & { data: Growth };
const when = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
const options = (items: string[]) =>
  items.map((t) => <option key={t}>{t}</option>);
export default function Inbox(props: Context) {
  const { selected, d, api } = props;
  const q = useQuery({
    queryKey: ["operations", "inbox", d.user_id, selected],
    queryFn: async () =>
      (await api(
        "inbox" + (selected ? "?centre_id=" + selected : ""),
      )) as unknown as Info,
    refetchInterval: 15000,
  });
  if (q.isError)
    return (
      <button onClick={() => q.refetch()}>Inbox unavailable · Retry</button>
    );
  return q.data ? (
    <Board {...props} info={q.data} />
  ) : (
    <section className="skeleton">Loading conversations…</section>
  );
}
function Board({
  initialLead,
  info,
  data,
  d,
  api,
  selected,
  refresh,
  navigate,
}: Context & { info: Info }) {
  const [chosen, choose] = useState(initialLead),
    [find, search] = useState(""),
    [group, filter] = useState("All conversations"),
    [channel, limit] = useState("All channels"),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [demoConsent, optIn] = useState(false),
    [toast, tell] = useState("");
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => tell(""), 2800);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const centre = (id: string) => d.centres.find((c) => c.id === id);
  const allowed = (id: string, service: string) => {
    const m = d.memberships.subscriptions.find((s) => s.centre === id);
    return (
      !!m?.active &&
      (service === "leads" || m.enabled.includes(service)) &&
      (["owner", "staff"].includes(d.role) ||
        (!!centre(id)?.services.includes(service) &&
          m.agreement.includes(service)))
    );
  };
  const threads = info.threads
    .flatMap((t) => {
      const l = data.leads.find((l) => l.id === t.lead);
      if (!l) return [];
      const items = data.messages
        .filter((m) => m.lead === t.lead)
        .sort((a, b) => a.position - b.position);
      const last = items.at(-1),
        contact = items
          .filter((m) => m.direction !== "Internal" && m.status !== "Failed")
          .at(-1);
      return [{ t, l, items, last, contact }];
    })
    .sort((a, b) => (b.last?.position || 0) - (a.last?.position || 0));
  const list = threads.filter(
    ({ l, t, items, contact }) =>
      t.archived === (group === "Archived") &&
      [
        group === "AI-managed" ? t.managed : true,
        group === "Human-managed" ? !t.managed : true,
        group === "Unread" ? t.unread > 0 : true,
        group === "Assigned to me" ? t.assignee === d.user_id : true,
        group === "Unassigned" ? !t.assignee : true,
        group === "Awaiting parent" ? contact?.direction === "Outbound" : true,
        group === "Needs reply" ? contact?.direction === "Inbound" : true,
        group === "Failed delivery"
          ? items.some((m) => m.status === "Failed")
          : true,
      ].every(Boolean) &&
      (channel === "All channels" ||
        items.some((m) => m.channel === channel)) &&
      [
        l.name,
        l.phone,
        l.email,
        ...items.map((m) => m.body),
        centre(t.centre)?.name,
      ]
        .join(" ")
        .toLowerCase()
        .includes(find.toLowerCase()),
  );
  const active = threads.find((r) => r.l.id === chosen);
  const cid =
    active?.t.centre ||
    selected ||
    (d.centres.length === 1 ? d.centres[0].id : "");
  const can = allowed(cid, "conversations");
  async function save(path: string, body: object, success = "Saved") {
    if (busy) return false;
    lock(true);
    warn("");
    tell("");
    try {
      await api(path, body);
      await refresh();
      tell(success);
      return true;
    } catch (e) {
      warn((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  }
  const usage = info.usage;
  const total = (k: "sms" | "email" | "failed" | "received") =>
    usage.reduce((n, u) => n + u[k], 0);
  const times = threads.flatMap(({ items }) => {
    const delays: number[] = [];
    let start = 0;
    for (const m of items) {
      if (m.direction === "Inbound" && !start) start = Date.parse(m.created);
      if (m.direction === "Outbound" && m.status !== "Failed" && start) {
        delays.push(Date.parse(m.created) - start);
        start = 0;
      }
    }
    return delays;
  });
  const reset = () => {
    choose("");
    warn("");
  };
  return (
    <div className="parentbox">
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <div className="msgbar">
        <h2>Conversation history</h2>
        {info.demo && cid && can && allowed(cid, "leads") && (
          <label className="check">
            <input
              type="checkbox"
              checked={demoConsent}
              onChange={(e) => optIn(e.target.checked)}
            />{" "}
            Include fictional SMS consent
          </label>
        )}
        {info.demo && cid && can && allowed(cid, "leads") && (
          <button
            className="light"
            disabled={busy}
            onClick={async () => {
              const phone = Array.from(
                { length: 100 },
                (_, i) => "+120255501" + String(i).padStart(2, "0"),
              ).find(
                (number) =>
                  !data.leads.some(
                    (l) => l.centre === cid && l.phone === number,
                  ),
              );
              if (!phone) {
                warn("No demo numbers available");
                return;
              }
              const name = "Demo Casey " + phone.slice(-2);
              if (
                !confirm(
                  "Create a fictional inquiry at " + centre(cid)?.name + "?",
                )
              )
                return;
              reset();
              if (
                await save(
                  "leads",
                  {
                    centre: cid,
                    name,
                    phone,
                    email: crypto.randomUUID() + "@example.org",
                    source: "Demo website",
                    sms_consent: demoConsent,
                    evidence: demoConsent ? "Demo website checkbox" : null,
                    program: "Preschool",
                  },
                  "Fictional parent created",
                )
              ) {
                search(name);
                filter("All conversations");
                limit("All channels");
              }
            }}
          >
            Add demo parent
          </button>
        )}
        {info.demo ? (
          <small>Demo · No external delivery</small>
        ) : (
          <small>Live delivery disabled</small>
        )}
        <span>
          This month · {total("sms")} SMS sent · {total("received")} received ·{" "}
          {total("email")} emails · {total("failed")} failed
        </span>
        <span>
          Avg reply ·{" "}
          {times.length
            ? Math.round(
                times.reduce((a, b) => a + b, 0) / times.length / 60000,
              ) + " min"
            : "—"}
        </span>
      </div>
      {cid &&
        info.settings[cid] &&
        can &&
        ["admin", "owner"].includes(d.role) && (
          <Preferences
            key={cid}
            country={centre(cid)?.location.country}
            config={info.settings[cid]}
            label={centre(cid)?.name + " · " + centre(cid)?.zone}
            save={(body) => save("inbox/settings/" + cid, body)}
            busy={busy}
            estimate={usage.find((u) => u.centre === cid)?.estimate}
          />
        )}
      {error && <p role="alert">{error}</p>}
      <div className={"inboxgrid " + (chosen ? "opened" : "")}>
        <section className="chats">
          <div className="infilters">
            <input
              type="search"
              placeholder="Search parents or messages"
              aria-label="Search parents or messages"
              value={find}
              onChange={(e) => {
                search(e.target.value);
                reset();
              }}
            />
            <select
              aria-label="Conversation filter"
              value={group}
              onChange={(e) => {
                filter(e.target.value);
                reset();
              }}
            >
              {options([
                "All conversations",
                "Unread",
                "Assigned to me",
                "Unassigned",
                "Needs reply",
                "Awaiting parent",
                "Failed delivery",
                "Human-managed",
                "AI-managed",
                "Archived",
              ])}
            </select>
            <select
              aria-label="Channel filter"
              value={channel}
              onChange={(e) => {
                limit(e.target.value);
                reset();
              }}
            >
              {options(["All channels", "SMS", "Email", "Note", "Log"])}
            </select>
          </div>
          <div className="msglist">
            {list.map(({ l, t, last }) => (
              <button
                key={l.id}
                aria-pressed={active?.l.id === l.id}
                onClick={() => {
                  choose(l.id);
                  warn("");
                }}
              >
                <strong>
                  <i aria-hidden className="v3-avatar">
                    {l.name.slice(0, 1)}
                  </i>
                  {l.name}
                </strong>
                {!!t.unread && <small>{t.unread} unread</small>}
                <span>{centre(l.centre)?.name}</span>
                <span>{last?.body || "Start a conversation"}</span>
                {last && (
                  <time>
                    {last.channel} · {when(last.created)}
                  </time>
                )}
              </button>
            ))}
            {!list.length && <p>No matching conversations.</p>}
          </div>
          <button
            className="light"
            onClick={() => navigate("Parent Leads", selected)}
          >
            Parent Leads →
          </button>
        </section>
        {active ? (
          <ThreadView
            api={api}
            key={active.l.id}
            {...active}
            info={info}
            data={data}
            d={d}
            busy={busy}
            can={can}
            allowed={allowed}
            save={save}
            reset={reset}
            navigate={navigate}
            error={error}
          />
        ) : (
          <section>
            <MessageSquare />
            <h2>Select a parent</h2>
            <p>
              {Object.keys(info.settings).length
                ? "Select a conversation to view messages and parent details. Choose one centre to create a demo inquiry."
                : "Messaging requires an active Conversations membership."}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

type Save = (path: string, body: object, msg?: string) => Promise<boolean>;
function ThreadView({
  api,
  t,
  l,
  items,
  info,
  data,
  d,
  busy,
  can,
  allowed,
  save,
  reset,
  navigate,
  error,
}: {
  api: Props["api"];
  t: Thread;
  l: Growth["leads"][number];
  items: Growth["messages"];
  info: Info;
  data: Growth;
  d: Props["d"];
  busy: boolean;
  can: boolean;
  allowed: (id: string, service: string) => boolean;
  save: Save;
  reset: () => void;
  navigate: Props["navigate"];
  error: string;
}) {
  const ref = { centre: t.centre, lead: l.id },
    cid = t.centre;
  const action = (action: string, extra: object = {}) =>
    save("inbox/thread", { ...ref, action, ...extra });
  const [details, showDetails] = useState(false);
  const [mode, set] = useState(info.demo ? "Reply" : "Internal note"),
    [channel, via] = useState(l.phone ? "SMS" : "Email"),
    [text, write] = useState(""),
    [fail, simulate] = useState(false);
  const templates = useQuery({
    queryKey: ["operations", "templates", cid, l.id],
    queryFn: async () =>
      (await api("workflows/" + cid + "/templates/" + l.id)) as unknown as {
        title: string;
        body?: string;
        error?: string;
      }[],
    enabled: can,
    staleTime: 30000,
  });
  const timeline = useRef<HTMLDivElement>(null);
  const token = useRef("");
  useEffect(() => {
    if (timeline.current)
      timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [items.length]);
  const inbound = items.filter((m) => m.direction === "Inbound").at(-1);
  const staff = d.roster.filter((m) => m.centre === cid && !m.disabled);
  const assignee = staff.find((m) => m.id === t.assignee);
  const consent = channel === "SMS" ? t.sms : t.email;
  const sending = mode === "Reply",
    incoming = mode === "Simulate parent",
    logging = mode.startsWith("Log");
  const reason =
    (sending || incoming) && channel === "SMS" && !l.phone
      ? "No mobile number. Choose email."
      : sending && !consent
        ? t.blocked
          ? "Parent opted out"
          : "Record " + channel + " consent under Parent details."
        : "";
  async function submit(e: FormEvent) {
    e.preventDefault();
    const direction =
      incoming || mode === "Log inbound" ? "Inbound" : "Outbound";
    if (!token.current) token.current = crypto.randomUUID();
    const ok = logging
      ? await save("conversations", { ...ref, body: text, direction })
      : !sending && !incoming
        ? await action("note", { body: text })
        : await save(
            "inbox/messages",
            {
              ...ref,
              direction,
              body: text,
              channel,
              event_id: token.current,
              fail: sending && fail,
            },
            incoming
              ? "Demo reply received"
              : fail
                ? "Demo delivery failed"
                : "Demo message recorded",
          );
    if (ok) {
      write("");
      simulate(false);
      token.current = "";
    }
  }
  const enrollment = data.enrollments.find((e) => e.lead === l.id);
  const tours = data.appointments.filter((a) => a.lead === l.id);
  const tasks = info.tasks.filter((a) => a.lead === l.id);
  return (
    <>
      <section className="talk" data-details={details}>
        <div className="msgbar">
          <button className="light mobileback" onClick={reset}>
            <ArrowLeft />
            Inbox
          </button>
          <h2>{l.name}</h2>
          <button
            className="light mobileback"
            onClick={() => showDetails(true)}
          >
            View details
          </button>
          <small>
            {t.manual
              ? "Human takeover"
              : t.managed
                ? "Autopilot · Demo"
                : "Manual"}
          </small>
          {t.unread > 0 && inbound && (
            <button
              disabled={busy}
              className="light"
              onClick={() => action("read", { position: inbound.position })}
            >
              Mark read
            </button>
          )}
          {can && (
            <button
              className="light"
              disabled={busy}
              onClick={async () => {
                if (await action(t.archived ? "restore" : "archive")) reset();
              }}
            >
              <Archive />
              {t.archived ? "Restore" : "Archive"}
            </button>
          )}
        </div>
        <div className="timeline" aria-live="polite" ref={timeline}>
          {items.map((m) => (
            <div key={m.id} className={"bubble " + m.direction}>
              <div>{m.body}</div>
              <time>
                {m.provider === "demo" ? "Demo · " : ""}
                {m.autonomous && "Auto-reply · "}
                {m.assisted && "Copilot · Staff approved · "}
                {m.channel} ·{" "}
                {m.direction === "Inbound"
                  ? l.name
                  : m.staff_name || m.direction}{" "}
                · {when(m.created)} ·{" "}
                <strong className={m.status === "Failed" ? "failed" : ""}>
                  {m.status}
                </strong>
              </time>
            </div>
          ))}
          {!items.length && (
            <p>No messages yet. Check channel consent before replying.</p>
          )}
        </div>
        {can ? (
          <form className="compose" onSubmit={submit}>
            {(sending || !info.demo) &&
              can &&
              !t.manual &&
              !t.archived &&
              !t.blocked &&
              !["Lost", "Enrolled"].includes(l.stage) &&
              d.memberships.subscriptions.some(
                (m) => m.centre === cid && m.enabled.includes("copilot"),
              ) && (
                <DraftReview
                  cid={cid}
                  lead={l.id}
                  name={l.name}
                  channel={channel}
                  consent={consent}
                  api={api}
                  save={save}
                  busy={busy}
                />
              )}
            {sending && templates.data && (
              <select
                aria-label="Message template"
                value=""
                onChange={(e) => {
                  const body = templates.data?.[Number(e.target.value)]?.body;
                  if (
                    body &&
                    (!text || confirm("Replace the current draft?"))
                  ) {
                    write(body);
                    token.current = "";
                  }
                }}
              >
                <option value="">Insert template…</option>
                {templates.data.map((item, i) => (
                  <option key={item.title} value={i} disabled={!item.body}>
                    {item.title}
                    {item.error ? " · " + item.error : ""}
                  </option>
                ))}
              </select>
            )}
            {sending && templates.isError && (
              <button type="button" onClick={() => templates.refetch()}>
                Retry loading templates
              </button>
            )}
            <select
              value={mode}
              aria-label="Message action"
              onChange={(e) => {
                set(e.target.value);
                write("");
                simulate(false);
                token.current = "";
              }}
            >
              {options([
                ...(info.demo ? ["Reply", "Simulate parent"] : []),
                "Internal note",
                "Log inbound",
                "Log outbound",
              ])}
            </select>
            {(sending || incoming) && (
              <select
                aria-label="Message channel"
                value={channel}
                onChange={(e) => {
                  via(e.target.value);
                  token.current = "";
                }}
              >
                {options(["SMS", "Email"])}
              </select>
            )}
            <textarea
              aria-label="Message body"
              placeholder={
                incoming
                  ? "Write a fictional parent reply…"
                  : sending
                    ? "Write a demo reply…"
                    : mode + "…"
              }
              required
              maxLength={2000}
              value={text}
              onChange={(e) => {
                write(e.target.value);
                token.current = "";
              }}
            />
            {reason && <p>{reason}</p>}
            {sending && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={fail}
                  onChange={(e) => {
                    simulate(e.target.checked);
                    token.current = "";
                  }}
                />{" "}
                Simulate failure
              </label>
            )}
            <button disabled={busy || !!reason || !text.trim()}>
              <Send />
              {incoming
                ? "Receive demo reply"
                : sending
                  ? "Send demo " + channel
                  : logging
                    ? "Log interaction"
                    : "Save note"}
            </button>
          </form>
        ) : (
          <p>
            View only · Messaging requires an agency agreement and owner
            permission.
          </p>
        )}
        {error && <span className="failed">{error}</span>}
      </section>
      <section className="parentinfo" data-details={details}>
        <button className="light mobileback" onClick={() => showDetails(false)}>
          <ArrowLeft />
          Back to conversation
        </button>
        <h2>
          <UserRound /> Parent details
        </h2>
        <strong>
          <i aria-hidden className="v3-avatar">
            {l.name.slice(0, 1)}
          </i>
          {l.name}
        </strong>
        <p>
          {l.email}
          <br />
          {l.phone || "No phone recorded"}
        </p>
        <small>{l.stage}</small>
        <p>
          {l.source} · {l.program || l.schedule || "Program undecided"}
          <br />
          Age range · {l.age_range || "—"}
          <br />
          Desired start · {l.desired || "—"}
        </p>
        <p>
          Assigned ·{" "}
          {assignee?.name || (t.assignee ? "Team member" : "Unassigned")}
        </p>
        {can && (
          <>
            <select
              aria-label="Assign conversation"
              value={t.assignee || ""}
              disabled={busy}
              onChange={(e) =>
                action("assign", { assignee: e.target.value || null })
              }
            >
              <option value="">Unassigned</option>
              {staff.map((m) => (
                <option value={m.id} key={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {t.manual && !t.blocked && !t.archived && (
              <button
                className="light"
                disabled={busy}
                onClick={() =>
                  confirm(
                    "Release human takeover? Future messages can trigger enabled workflows and demo Autopilot.",
                  ) && action("resume")
                }
              >
                Release takeover
              </button>
            )}
            {!t.manual && (
              <button
                className="light"
                disabled={busy}
                onClick={() => action("takeover")}
              >
                Take over
              </button>
            )}
          </>
        )}
        <details open>
          <summary>Communication consent</summary>
          {t.blocked ? (
            <p>Opted out · All sending blocked</p>
          ) : can ? (
            <form
              key={String(t.sms) + String(t.email)}
              onSubmit={(e) => {
                const f = fields(e);
                void action("consent", {
                  sms: !!f.sms,
                  email: !!f.email,
                  body: f.body,
                });
              }}
            >
              <label className="check">
                <input name="sms" type="checkbox" defaultChecked={t.sms} /> SMS
              </label>
              <label className="check">
                <input name="email" type="checkbox" defaultChecked={t.email} />{" "}
                Email
              </label>
              <input
                aria-label="Consent evidence"
                name="body"
                placeholder="Consent source or reason"
                required
              />
              <button disabled={busy}>Save consent</button>
            </form>
          ) : (
            <p>
              SMS · {t.sms ? "Yes" : "No"} / Email · {t.email ? "Yes" : "No"}
            </p>
          )}
        </details>
        <details>
          <summary>
            <CalendarDays /> Facility tours ({tours.length})
          </summary>
          {tours.map((a) => (
            <p key={a.id}>
              {when(a.starts)} · {a.status}
            </p>
          ))}
          {allowed(cid, "tours") && (
            <form
              onSubmit={(e) => {
                const f = fields(e);
                void save(
                  "appointments",
                  { ...ref, starts: new Date(String(f.starts)).toISOString() },
                  "Tour scheduled",
                );
              }}
            >
              <label>
                Tour date (your local time)
                <input type="datetime-local" name="starts" required />
              </label>
              <button disabled={busy}>Schedule tour</button>
            </form>
          )}
        </details>
        <details>
          <summary>Follow-up tasks ({tasks.length})</summary>
          {tasks.map((a) => (
            <p key={a.id}>
              {a.title} · {a.status} · {a.due}
            </p>
          ))}
          {can && (
            <form
              onSubmit={async (e) => {
                const form = e.currentTarget;
                const f = fields(e);
                if (await action("task", { body: f.body })) form.reset();
              }}
            >
              <input
                name="body"
                aria-label="Task title"
                placeholder="Task due today"
                required
                maxLength={150}
              />
              <button disabled={busy}>Create task</button>
            </form>
          )}
        </details>
        <details>
          <summary>Pipeline & enrollment</summary>
          {enrollment ? (
            <p>
              {enrollment.program} · {enrollment.start_date}
            </p>
          ) : (
            allowed(cid, "leads") && (
              <form
                onSubmit={(e) => {
                  const f = fields(e);
                  if (f.stage !== "Lost" || confirm("Mark this inquiry lost?"))
                    void save("leads/" + l.id, { centre: cid, ...f });
                }}
              >
                <select name="stage" aria-label="New lead stage">
                  {options([
                    "Contacted",
                    "Qualified",
                    "Enrollment pending",
                    "Waitlisted",
                    "Lost",
                  ])}
                </select>
                <button disabled={busy}>Update stage</button>
              </form>
            )
          )}
          <button
            className="light"
            onClick={() => navigate("Parent Leads", cid)}
          >
            Open Parent Leads
          </button>
        </details>
        <details>
          <summary>Recent activity</summary>
          {data.lead_activities
            .filter((a) => a.lead === l.id)
            .slice(0, 12)
            .map((a) => (
              <p key={a.id}>
                {a.detail} · {when(a.created)}
              </p>
            ))}
        </details>
      </section>
    </>
  );
}
export function Preferences({
  country,
  config,
  label,
  busy,
  save,
  estimate,
}: {
  country?: string;
  config: Settings;
  label: string;
  busy: boolean;
  save: (body: object) => Promise<boolean>;
  estimate?: string | null;
}) {
  return (
    <details className="pref">
      <summary>
        <ChevronDown /> Messaging settings · {label}
      </summary>
      <form
        onSubmit={(e) => {
          const f = fields(e);
          void save(
            Object.fromEntries(
              Object.entries(f).map(([k, v]) => [k, v || null]),
            ),
          );
        }}
      >
        <Phone
          label="Business phone"
          country={country}
          initial={String(config.phone || "")}
        />
        {Object.entries({
          sender: "Sender name",
          email: "Sender email",
          signature: "Signature",
          booking_url: "Booking link",
          address: "Daycare address",
          opens: "Opening hour (0–23)",
          closes: "Closing hour (1–24)",
          daily_limit: "Daily attempts per parent",
          monthly_limit: "Monthly attempts per centre",
          sms_cost: "Estimated cost per SMS",
          email_cost: "Estimated cost per email",
        }).map(([key, name]) => (
          <label key={key}>
            {name}
            <input name={key} defaultValue={config[key] ?? ""} />
          </label>
        ))}
        <label>
          Funding
          <select name="funding" defaultValue={config.funding || "Centre"}>
            {options(["Agency", "Centre"])}
          </select>
        </label>
        <button disabled={busy}>Save settings</button>
        <p>
          Estimated outgoing cost this month · {estimate ?? "No priced sends"}
        </p>
      </form>
    </details>
  );
}
