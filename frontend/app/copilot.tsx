import { Programmes, bands } from "./onboarding/controls";
import { Switcher } from "./surfaces";
import Knowledge from "./knowledge";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles, Lock, CheckCheck } from "lucide-react";
import type { Data } from "./workspace";

type Api = (path: string, body?: object) => Promise<unknown>;
type Controls = {
  delay_seconds: number;
  threshold: number;
  daily_limit: number;
  opens: number;
  closes: number;
  programs: string[];
  slots: string[];
  escalation_words: string[];
  greeting: string;
};
type Config = {
  voice: { tone: string; greeting: string; instructions: string };
  controls: Controls;
  automation: {
    zone: string;
    stats: {
      replies: number;
      qualified: number;
      bookings: number;
      escalations: number;
    };
    events: {
      id: string;
      name: string;
      lead: string;
      state: string;
      reason: string | null;
      score: number | null;
      intent: string | null;
      created: string;
      due: string;
    }[];
  };
  model: string | null;
  provider: string;
  metering: {
    requests: number;
    failures: number;
    pending: number;
    input_tokens: number;
    output_tokens: number;
    cached_tokens: number;
    estimated_usd: string | null;
    unpriced: number;
  };
  mode: string;
  monthly_limit: number;
  verified: boolean;
  updated: string;
  facts: Record<string, string>;
  demo: boolean;
  usage: { generated: number; approved: number; dismissed: number };
  recent: {
    id: string;
    name: string;
    lead: string;
    created: string;
    state: string;
    provider: string;
    approved_body: string | null;
    intent: string;
    recommendation: string;
  }[];
};
type Draft = {
  provider: string;
  qualification?: string;
  sentiment?: string;
  id: string;
  summary: string;
  intent: string;
  recommendation: string;
  suggestion: string;
  topics: string[];
};
const topics = {
  pricing: "Pricing and fees",
  programs: "Programs and ages",
  policies: "Policies",
  meals: "Meals and snacks",
  hours: "Business hours",
  availability: "Availability and waitlist",
};
export default function Copilot({
  d,
  centres,
  api,
  tell,
  navigate,
}: {
  d: Data;
  centres: Data["centres"];
  api: Api;
  tell: (s: string) => void;
  navigate: (view: string, cid: string, lead: string) => void;
}) {
  const [tab, change] = useState("Activity");
  const [draftMode, setDraftMode] = useState<{
    revision: string;
    value: string;
  }>();
  const [selection, choose] = useState(centres[0]?.id),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const centre = centres.find((c) => c.id === selection) || centres[0],
    cid = centre?.id;
  const sub = d.memberships.subscriptions.find((m) => m.centre === cid);
  const manager = ["owner", "admin"].includes(d.role);
  const plan =
    sub?.active &&
    sub.enabled.includes("copilot") &&
    sub.enabled.includes("conversations");
  const authorized =
    plan &&
    (["staff", "owner"].includes(d.role) ||
      (centre?.services.includes("conversations") &&
        sub?.agreement.includes("conversations")));
  const q = useQuery({
    queryKey: ["operations", "copilot", d.user_id, cid],
    queryFn: async () => (await api("copilot/" + cid)) as Config,
    enabled: !!authorized,
    refetchInterval: 10000,
    retry: false,
  });
  const cfg = q.data;
  const revision = cid + "-" + cfg?.updated;
  const mode = draftMode?.revision === revision ? draftMode.value : cfg?.mode;
  const autopilot = mode === "Autopilot";
  const canAutomate = !!(cfg?.demo && sub?.enabled.includes("automations"));
  if (!cid) return <p>Add a centre to get started.</p>;
  return (
    <div className="pilot">
      <section className="msgbar">
        <Sparkles />
        <h2>Enrollment Copilot</h2>
        <small>
          {authorized && cfg?.provider === "openai"
            ? "OpenAI"
            : "Local simulator"}{" "}
          ·{" "}
          {cfg?.mode === "Autopilot"
            ? "Automatic demo replies"
            : "Human approval required"}
        </small>
        {centres.length > 1 ? (
          <label>
            Childcare centre
            <select
              value={cid}
              disabled={busy}
              onChange={(e) => {
                choose(e.target.value);
                warn("");
              }}
            >
              {centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>{centre.name}</strong>
        )}
      </section>
      {!authorized ? (
        <section>
          <Lock />
          <p>
            {plan
              ? "The agency needs conversation management in its service agreement and the owner's permission."
              : "This centre needs an active plan with Enrollment Copilot and Conversations."}
          </p>
          {!plan && d.me.upgrade && (
            <a href={d.me.upgrade}>View plans on Skool ↗</a>
          )}
        </section>
      ) : q.isError ? (
        <button onClick={() => q.refetch()}>
          Unable to load Copilot · Retry
        </button>
      ) : !cfg ? (
        <section className="skeleton">Loading assistant…</section>
      ) : (
        <>
          <div className="cards sectionstats">
            {Object.entries({
              Mode: cfg.mode,
              "Drafts this month":
                cfg.usage.generated + " / " + cfg.monthly_limit,
              Approved: cfg.usage.approved,
              Dismissed: cfg.usage.dismissed,
            }).map(([label, value]) => (
              <article key={label}>
                {label}
                <br />
                <b>{value}</b>
              </article>
            ))}
          </div>
          <Switcher
            label="Assistant tools"
            options={
              manager
                ? ["Activity", "Knowledge", "Assistant settings"]
                : ["Activity", "Assistant settings"]
            }
            value={tab}
            change={change}
          />
          <div hidden={tab !== "Activity"}>
            {" "}
            <section>
              <h2>Recent draft activity</h2>
              {!cfg.recent.length && (
                <p>
                  No drafts yet. Enable Copilot, then open a parent conversation
                  to review a suggestion.
                </p>
              )}
              {cfg.recent.map((r) => (
                <div key={r.id} className="msgbar">
                  <div>
                    <strong>
                      {r.name} · {r.intent}
                    </strong>
                    <p>
                      {r.provider === "openai" ? "OpenAI" : "Simulator"} ·{" "}
                      {r.recommendation}
                    </p>
                    {r.approved_body && !cfg.demo && (
                      <details>
                        <summary>Approved text · unsent</summary>
                        <p>{r.approved_body}</p>
                      </details>
                    )}
                    <time>{new Date(r.created).toLocaleString()}</time>
                  </div>
                  <small>{r.state}</small>
                  <button
                    className="light"
                    onClick={() => navigate("Conversations", cid, r.lead)}
                  >
                    View thread
                  </button>
                </div>
              ))}
            </section>
            <section>
              <div className="msgbar">
                <h2>Autopilot activity</h2>
                <small>Simulator only · {cfg.automation.zone}</small>
              </div>
              <p>
                This month · {cfg.automation.stats.replies} replies ·{" "}
                {cfg.automation.stats.qualified} qualified ·{" "}
                {cfg.automation.stats.bookings} tours booked ·{" "}
                {cfg.automation.stats.escalations} handed to staff
              </p>
              <details>
                <summary>
                  Recent decisions ({cfg.automation.events.length})
                </summary>
                {cfg.automation.events.length === 0 && (
                  <p>No simulated Autopilot activity.</p>
                )}
                {cfg.automation.events.map((event) => (
                  <div key={event.id} className="msgbar">
                    <div>
                      <strong>
                        {event.name} · {event.intent || "Awaiting review"}
                      </strong>
                      <p>
                        {event.reason || "Queued"}{" "}
                        {event.score != null &&
                          " · Rule score " + event.score + "/100"}
                      </p>
                      <time>
                        {event.state === "Pending" ? "Due " : ""}
                        {new Date(
                          event.state === "Pending" ? event.due : event.created,
                        ).toLocaleString(undefined, {
                          timeZone: cfg.automation.zone,
                        })}
                      </time>
                    </div>
                    <small>{event.state}</small>
                    <button
                      className="light"
                      onClick={() => navigate("Conversations", cid, event.lead)}
                    >
                      View thread
                    </button>
                  </div>
                ))}
              </details>
            </section>
            <section>
              <h2>OpenAI usage this month</h2>
              <p>
                {cfg.model
                  ? "Configured model · " + cfg.model
                  : "OpenAI disabled or missing server configuration"}{" "}
                · {cfg.metering.requests} requests · {cfg.metering.failures}{" "}
                failed · {cfg.metering.pending} in progress
              </p>
              <p>
                {cfg.metering.input_tokens} input tokens (
                {cfg.metering.cached_tokens} cached) ·{" "}
                {cfg.metering.output_tokens} output tokens ·{" "}
                {cfg.metering.estimated_usd !== null
                  ? "Estimated USD " + cfg.metering.estimated_usd
                  : "No priced usage"}
                {cfg.metering.unpriced > 0 &&
                  " · " + cfg.metering.unpriced + " requests without estimates"}
              </p>
            </section>
          </div>
          <div hidden={tab !== "Knowledge"}>
            {" "}
            {manager && (
              <Knowledge
                key={cid}
                user={d.user_id}
                cid={cid}
                api={api}
                tell={tell}
                refresh={() => void q.refetch()}
              />
            )}
          </div>
          <div hidden={tab !== "Assistant settings"}>
            {" "}
            <section>
              <h2>Centre knowledge</h2>
              <p>
                Only enter confirmed, parent-facing information. Leave unknown
                details blank. Copilot uses verified answers. It cannot confirm
                bookings or check live vacancies.
              </p>
              {cfg.verified && (
                <p>
                  <CheckCheck /> Verified by a workspace manager ·{" "}
                  {new Date(cfg.updated).toLocaleString()}
                </p>
              )}
              <form
                key={cid + cfg.updated}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const facts = Object.fromEntries(
                    Object.keys(topics)
                      .map((k) => [k, String(f.get(k) || "").trim()])
                      .filter(([, v]) => v),
                  );
                  const list = (key: string) =>
                    String(f.get(key) || "")
                      .split(/[,\n]/)
                      .map((v) => v.trim())
                      .filter(Boolean);
                  if (
                    autopilot &&
                    !confirm(
                      "Enable automatic simulated replies for " +
                        centre.name +
                        "? Configured qualification and booking actions will update demo records. Pending decisions will be cancelled.",
                    )
                  )
                    return;
                  lock(true);
                  warn("");
                  try {
                    await api("copilot/" + cid, {
                      voice: {
                        tone: f.get("tone"),
                        greeting: f.get("intro"),
                        instructions: f.get("instructions"),
                      },
                      mode: f.get("mode"),
                      provider: autopilot
                        ? "simulator"
                        : f.get("provider") || cfg.provider,
                      confirm_autopilot: autopilot,
                      controls: autopilot
                        ? {
                            delay_seconds: Number(f.get("delay")),
                            threshold: Number(f.get("threshold")),
                            daily_limit: Number(f.get("cap")),
                            opens: Number(f.get("opens")),
                            closes: Number(f.get("closes")),
                            greeting: f.get("greeting"),
                            escalation_words: list("escalation"),
                            programs: list("programs_list"),
                            slots: list("slots"),
                          }
                        : null,
                      monthly_limit: Number(f.get("limit")),
                      verified: f.has("verified"),
                      facts,
                    });
                    await q.refetch();
                    tell("Assistant settings saved");
                  } catch (err) {
                    warn((err as Error).message);
                  } finally {
                    lock(false);
                  }
                }}
              >
                <fieldset disabled={!manager || busy}>
                  <label>
                    AI provider
                    <select
                      key={String(autopilot)}
                      disabled={autopilot}
                      name="provider"
                      defaultValue={autopilot ? "simulator" : cfg.provider}
                    >
                      <option value="simulator" disabled={!cfg.demo}>
                        Local simulator
                      </option>
                      <option value="openai" disabled={!cfg.model}>
                        OpenAI · external API
                      </option>
                    </select>
                  </label>
                  <label>
                    Operating mode
                    <select
                      name="mode"
                      value={mode}
                      onChange={(e) =>
                        setDraftMode({ revision, value: e.target.value })
                      }
                    >
                      <option>Manual</option>
                      <option disabled={!cfg.demo && !cfg.model}>
                        Copilot
                      </option>
                      <option value="Autopilot" disabled={!canAutomate}>
                        Autopilot · demo only
                      </option>
                    </select>
                  </label>
                  <label>
                    {autopilot
                      ? "Monthly auto-reply limit"
                      : "Monthly draft limit"}
                    <input
                      type="number"
                      name="limit"
                      min="1"
                      max="10000"
                      required
                      defaultValue={cfg.monthly_limit}
                    />
                  </label>
                  {autopilot && (
                    <AutopilotFields
                      controls={cfg.controls}
                      zone={cfg.automation.zone}
                    />
                  )}
                  <label>
                    Greeting tone
                    <select name="tone" defaultValue={cfg.voice.tone}>
                      {["Default", "Warm", "Professional", "Concise"].map(
                        (t) => (
                          <option key={t}>{t}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Custom greeting · overrides tone and automatic introduction
                    <input
                      name="intro"
                      maxLength={140}
                      defaultValue={cfg.voice.greeting}
                      placeholder="Hi #parent_first_name# from #daycare_name#!"
                    />
                  </label>
                  <label>
                    Writing instructions · OpenAI staff summaries and
                    recommendations only
                    <textarea
                      name="instructions"
                      maxLength={400}
                      defaultValue={cfg.voice.instructions}
                    />
                  </label>
                  {Object.entries(topics).map(([k, title]) => (
                    <label key={k}>
                      {title}
                      <textarea
                        maxLength={450}
                        name={k}
                        rows={3}
                        defaultValue={cfg.facts[k] || ""}
                        placeholder="Unverified · Ask the team"
                      />
                    </label>
                  ))}
                </fieldset>
                {!canAutomate && (
                  <p>
                    Autopilot requires demo mode and an active Automations
                    entitlement.
                  </p>
                )}
                {manager && (
                  <div className="msgbar">
                    <label>
                      <input type="checkbox" name="verified" /> I checked these
                      details with the centre.
                    </label>
                    <button disabled={busy}>Save assistant</button>
                  </div>
                )}
                {error && <p role="alert">{error}</p>}
              </form>
              <button
                className="light"
                onClick={() => navigate("Conversations", cid, "")}
              >
                Open Conversations →
              </button>
            </section>
          </div>{" "}
        </>
      )}
    </div>
  );
}

export function DraftReview({
  cid,
  lead,
  name,
  channel,
  consent,
  api,
  save,
  busy,
}: {
  cid: string;
  lead: string;
  name: string;
  channel: string;
  consent: boolean;
  api: Api;
  save: (path: string, body: object, msg?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, set] = useState<Draft>(),
    [loading, wait] = useState(false),
    [error, warn] = useState(""),
    [body, edit] = useState("");
  const path = "copilot/" + cid;
  const config = useQuery({
    queryKey: ["operations", "draft-provider", cid],
    queryFn: async () => (await api(path)) as Config,
    retry: false,
    refetchInterval: 15000,
  });
  const external = config.data?.provider === "openai";
  const demo = config.data?.demo;
  async function generate() {
    if (
      external &&
      !confirm(
        "Send up to 12 recent parent and staff messages, childcare preferences verified centre information and writing preferences to OpenAI? Free text can contain personal details. This request may incur API charges.",
      )
    )
      return;
    wait(true);
    warn("");
    try {
      const draft = (await api(path + "/draft/" + lead, {
        confirm_external: external,
      })) as Draft;
      set(draft);
      edit(draft.suggestion);
      dialog.current?.showModal();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function decide(action: string) {
    if (!review) return;
    warn("");
    const ok = await save(
      path + "/review/" + review.id,
      { action, channel, body: action === "approve" ? body : null },
      action === "approve"
        ? demo
          ? "Approved · Demo message sent"
          : "Approved · Saved without sending"
        : "Draft dismissed",
    );
    if (ok) {
      dialog.current?.close();
      set(undefined);
    } else {
      dialog.current?.close();
    }
  }
  if (!config.data || config.data.mode !== "Copilot") return null;
  return (
    <>
      <button
        type="button"
        className="light"
        disabled={loading || busy}
        onClick={() => (review ? dialog.current?.showModal() : generate())}
      >
        <Sparkles />
        {loading
          ? "Drafting…"
          : review
            ? "Review draft"
            : external
              ? "Draft with OpenAI"
              : "Draft with Copilot"}
      </button>
      {error && <p role="alert">{error}</p>}
      <dialog ref={dialog} className="review" aria-label="Review Copilot draft">
        <div>
          <h2>Review reply to {name}</h2>
          <small>
            {review?.provider === "openai"
              ? "OpenAI Copilot"
              : "Simulated Copilot"}{" "}
            · {demo ? channel : "Approval only · No delivery"}
          </small>
          {review && (
            <>
              <h3>Conversation summary</h3>
              <p>{review.summary}</p>
              <h3>Intent · {review.intent}</h3>
              {review.sentiment && (
                <p>Estimated sentiment · {review.sentiment}</p>
              )}
              {review.qualification && (
                <p>Childcare needs · {review.qualification}</p>
              )}
              <p>{review.recommendation}</p>
              <p>
                {review.topics.length
                  ? "Verified centre details used · " + review.topics.join(", ")
                  : "No centre-specific facts used"}
              </p>
              <label>
                Suggested reply
                <textarea
                  value={body}
                  maxLength={2000}
                  rows={6}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              {demo && !consent && (
                <p>Record channel consent before sending.</p>
              )}
              <div className="msgbar">
                <button
                  type="button"
                  disabled={busy || (!!demo && !consent) || !body.trim()}
                  onClick={() => decide("approve")}
                >
                  {demo
                    ? "Approve & send demo " + channel
                    : "Approve and save without sending"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="light"
                  onClick={() => decide("dismiss")}
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  className="light"
                  onClick={() => dialog.current?.close()}
                >
                  Close
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

function AutopilotFields({
  controls: c,
  zone,
}: {
  controls: Controls;
  zone: string;
}) {
  const [programs, write] = useState(c.programs.join("\n"));
  const rows = programs
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <>
      <div className="autoinfo">
        <h3>Automatic demo replies</h3>
        <p>
          Applies to future simulated SMS and email inquiries with consent. No
          external AI or messaging provider is used. Missing facts, sensitive
          questions and low scores hand control to staff. Take over or release a
          thread in Conversations.
        </p>
        <p>
          Rule scores are fixed, not probabilities. Exact program and booking
          replies score 100, matched facts and tour inquiries score 95, and
          general enrollment inquiries score 85.
        </p>
      </div>
      <label>
        Delay in seconds
        <input
          name="delay"
          type="number"
          min={5}
          max={3600}
          required
          defaultValue={c.delay_seconds}
        />
      </label>
      <label>
        Minimum rule score
        <input
          name="threshold"
          type="number"
          min={75}
          max={100}
          required
          defaultValue={c.threshold}
        />
      </label>
      <label>
        Replies per parent per 24 hours
        <input
          name="cap"
          type="number"
          min={1}
          max={10}
          required
          defaultValue={c.daily_limit}
        />
      </label>
      <label>
        Opening hour · {zone}
        <input
          name="opens"
          type="number"
          min={0}
          max={23}
          required
          defaultValue={c.opens}
        />
      </label>
      <label>
        Closing hour · {zone}
        <input
          name="closes"
          type="number"
          min={1}
          max={24}
          required
          defaultValue={c.closes}
        />
      </label>
      <label>
        Default Autopilot introduction
        <input
          name="greeting"
          maxLength={150}
          defaultValue={c.greeting}
          placeholder="Hi #parent_first_name# from #daycare_name#!"
        />
      </label>
      <label>
        Additional staff escalation terms
        <textarea
          name="escalation"
          rows={3}
          defaultValue={c.escalation_words.join("\n")}
          placeholder="One phrase per line"
        />
      </label>
      <Programmes
        name=""
        allowUnsure={false}
        label="Age programmes for qualification"
        value={rows.filter((k) => bands.includes(k)).join(" | ")}
        change={(v) =>
          write(
            [
              ...rows.filter((k) => !bands.includes(k)),
              ...(v ? v.split(" | ") : []),
            ].join("\n"),
          )
        }
      />
      <label>
        Programs for qualification
        <textarea
          name="programs_list"
          rows={3}
          value={programs}
          onChange={(e) => write(e.target.value)}
          placeholder="One program per line"
        />
      </label>
      <label>
        Tour openings · {zone}
        <textarea
          name="slots"
          rows={3}
          defaultValue={c.slots.map((s) => s.slice(0, 16)).join("\n")}
          placeholder="YYYY-MM-DDTHH:MM"
        />
      </label>
      <div className="autoinfo">
        <p>
          Leave programs or openings empty to route those requests to staff.
          List one 30-minute tour opening per line in centre time. A parent must
          reply with the offered BOOK code. Openings are checked again before
          booking.
        </p>
        <p>
          Qualification requires a listed program and a valid start date. A
          matching reply updates the lead to Qualified. Existing conflicting
          preferences require staff review.
        </p>
      </div>
    </>
  );
}
