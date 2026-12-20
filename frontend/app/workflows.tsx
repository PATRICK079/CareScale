import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock3, Lock, MessagesSquare } from "lucide-react";
import type { Data } from "./workspace";
import { Preferences } from "./inbox";
type Rule = {
  kind: string;
  title: string;
  enabled: boolean;
  automatic: boolean;
  manager: string;
  body: string;
  channel: string;
  delay_minutes: number;
  exit_stage: string | null;
  updated?: string;
};
type Run = {
  id: string;
  name: string;
  kind: string;
  state: string;
  channel: string;
  reason: string | null;
  due: string;
  attempts: number;
};
type Result = {
  rules: Rule[];
  jobs: Run[];
  config: Record<string, string | number | null>;
  variables: string[];
  zone: string;
  demo: boolean;
};
const trigger: Record<string, string> = {
  confirmation: "On booking or rescheduling",
  reminder: "Before a scheduled tour",
  missed: "After a missed tour",
  posttour: "After tour completion",
  pending: "On pending enrollment",
  enrolled: "On enrollment",
  waitlist: "On joining the waitlist",
};
export default function Workflows({
  cid,
  d,
  api,
  tell,
}: {
  cid: string;
  d: Data;
  api: (path: string, body?: object) => Promise<unknown>;
  tell: (v: string) => void;
}) {
  const path = "workflows/" + cid,
    admin = d.role === "admin";
  const [tab, show] = useState("Workflows"),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [find, search] = useState("");
  function access(id: string) {
    const m = d.memberships.subscriptions.find((s) => s.centre === id);
    if (
      !m?.active ||
      !m.enabled.includes("automations") ||
      !m.enabled.includes("conversations")
    )
      return "This centre needs an active plan with automations and conversations.";
    if (
      admin &&
      (!m.agreement.includes("conversations") ||
        !d.centres.find((c) => c.id === id)?.services.includes("conversations"))
    )
      return "The service agreement and centre owner must both allow conversation management.";
    return "";
  }
  const reason = access(cid);
  const q = useQuery({
    queryKey: ["operations", "workflows", d.user_id, cid],
    queryFn: async () => (await api(path)) as Result,
    enabled: !reason,
    refetchInterval: 5000,
    retry: false,
  });
  async function save(route: string, body: object) {
    lock(true);
    warn("");
    try {
      await api(route, body);
      await q.refetch();
      tell("Changes saved");
      return true;
    } catch (e) {
      warn((e as Error).message);
      return false;
    } finally {
      lock(false);
    }
  }
  if (reason)
    return (
      <section>
        <h2>Communication workflows</h2>
        <p>
          <Lock /> {reason}
        </p>
        {d.me.upgrade && <a href={d.me.upgrade}>View plans on Skool ↗</a>}
      </section>
    );
  if (q.isError)
    return (
      <button onClick={() => q.refetch()}>
        Cannot load communication workflows · Retry
      </button>
    );
  const info = q.data;
  if (!info)
    return (
      <section className="skeleton">Loading communication workflows…</section>
    );
  const targets = d.centres.filter((c) => c.id !== cid && !access(c.id));
  const jobs = info.jobs.filter((j) =>
    [
      j.name,
      j.state,
      j.channel,
      j.kind,
      j.reason,
      info.rules.find((r) => r.kind === j.kind)?.title,
    ]
      .join(" ")
      .toLowerCase()
      .includes(find.toLowerCase()),
  );
  return (
    <section className="flows">
      <div className="msgbar">
        <MessagesSquare />
        <h2>Communication workflows</h2>
        <small>
          {info.demo ? "Demo delivery only" : "Sending unavailable"}
        </small>
      </div>
      <div className="msgbar">
        {[
          "Workflows",
          "Templates",
          "Scheduled & history",
          "Messaging hours",
        ].map((v) => (
          <button
            key={v}
            className={tab === v ? "" : "light"}
            aria-pressed={v === tab}
            onClick={() => show(v)}
          >
            {v}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === "Messaging hours" ? (
        <Preferences
          config={info.config}
          label={info.zone}
          busy={busy}
          save={(body) => save("inbox/settings/" + cid, body)}
        />
      ) : tab === "Scheduled & history" ? (
        <>
          <input
            type="search"
            aria-label="Search scheduled messages"
            placeholder="Search recent messages"
            value={find}
            onChange={(e) => search(e.target.value)}
          />
          <p>
            Up to 200 records, with scheduled messages first. Times shown in{" "}
            {info.zone}.
          </p>
          {jobs.map((j) => (
            <div className="op-row" key={j.id}>
              <div>
                <strong>
                  {j.name} · {info.rules.find((r) => r.kind === j.kind)?.title}
                </strong>
                <p>
                  {j.channel} ·{" "}
                  {new Date(j.due).toLocaleString(undefined, {
                    timeZone: info.zone,
                  })}{" "}
                  · {j.state} {j.reason && " · " + j.reason}
                </p>
              </div>
              {j.state === "Scheduled" && (
                <button
                  className="light"
                  disabled={busy}
                  onClick={() =>
                    confirm("Cancel this scheduled message?") &&
                    save(path + "/cancel/" + j.id, {})
                  }
                >
                  Cancel message
                </button>
              )}
            </div>
          ))}
          {!jobs.length && <p>No matching messages.</p>}
        </>
      ) : (
        <>
          <p>
            <Clock3 /> {info.config.opens}–{info.config.closes} h · {info.zone}{" "}
            · {info.rules.filter((r) => r.enabled).length} active
          </p>
          <p>
            {tab === "Templates"
              ? "Use these templates in Conversations. Changes also apply to future workflow events."
              : "New lead sequences start on first recorded consent before contact. Replies stop outreach. Tour confirmations, reminders and enrollment welcomes continue with consent. STOP or human takeover cancels all pending messages."}
          </p>
          {info.rules
            .filter((r) => tab === "Templates" || r.automatic)
            .map((r) => (
              <details key={r.kind + tab}>
                <summary>
                  {r.title}{" "}
                  <small>
                    {!r.automatic ? "Manual" : r.enabled ? "Enabled" : "Off"}
                  </small>{" "}
                  {r.manager !== "Default" &&
                    (r.manager === "admin"
                      ? "Agency managed"
                      : "Owner managed")}
                  {r.automatic && (
                    <span className="v3-flow">
                      <Clock3 />
                      {r.delay_minutes
                        ? r.delay_minutes + " min"
                        : "Immediately"}{" "}
                      → {r.channel}
                      {r.exit_stage ? " · Stop at " + r.exit_stage : ""}
                    </span>
                  )}
                </summary>
                <form
                  key={r.updated || "new"}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget),
                      copy = f.getAll("destinations");
                    const editing = tab === "Workflows";
                    if (
                      (copy.length || r.enabled) &&
                      !confirm(
                        "Save changes and cancel pending messages for this rule at all selected centres? Existing settings will be replaced.",
                      )
                    )
                      return;
                    void save(path + "/" + r.kind, {
                      body: f.get("body"),
                      channel: editing ? f.get("channel") : r.channel,
                      enabled: editing ? f.has("enabled") : r.enabled,
                      delay_minutes: editing
                        ? Number(f.get("delay"))
                        : r.delay_minutes,
                      exit_stage: editing
                        ? f.get("exit") || null
                        : r.exit_stage,
                      destinations: copy,
                    });
                  }}
                >
                  {tab === "Workflows" && (
                    <>
                      <p className="wide">
                        {trigger[r.kind] ||
                          "After first consent for a new inquiry"}
                      </p>
                      <label>
                        Channel
                        <select name="channel" defaultValue={r.channel}>
                          <option>SMS</option>
                          <option>Email</option>
                        </select>
                      </label>
                      <label>
                        {r.kind === "reminder"
                          ? "Minutes before tour"
                          : "Delay in minutes"}
                        <input
                          required
                          name="delay"
                          type="number"
                          min="0"
                          max="525600"
                          defaultValue={r.delay_minutes}
                        />
                      </label>
                      <label>
                        Additional exit stage
                        <select name="exit" defaultValue={r.exit_stage || ""}>
                          <option value="">None</option>
                          {[
                            "Contacted",
                            "Qualified",
                            "Tour scheduled",
                            "Tour completed",
                            "Enrollment pending",
                            "Waitlisted",
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <input
                          disabled={!info.demo}
                          name="enabled"
                          type="checkbox"
                          defaultChecked={r.enabled}
                        />{" "}
                        Enabled
                      </label>
                    </>
                  )}
                  <label className="wide">
                    Message content
                    <textarea
                      name="body"
                      required
                      maxLength={2000}
                      defaultValue={r.body}
                    />
                  </label>
                  <p className="wide">
                    {info.variables.map((v) => "#" + v + "#").join(" · ")}
                  </p>
                  {admin && targets.length > 0 && (
                    <fieldset className="wide">
                      <legend>
                        Also deploy this template and its workflow settings to
                      </legend>
                      {targets.map((c) => (
                        <label key={c.id}>
                          <input
                            name="destinations"
                            type="checkbox"
                            value={c.id}
                          />
                          {c.name}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <button disabled={busy}>
                    {tab === "Templates" ? "Save template" : "Save workflow"}
                  </button>
                </form>
              </details>
            ))}
          {tab === "Workflows" && (
            <p>
              Missed-call text responses require telephony and are unavailable.
            </p>
          )}
        </>
      )}
    </section>
  );
}
