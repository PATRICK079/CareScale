import { AdAccounts } from "./ad-reports";
import Workflows from "./workflows";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Data } from "./workspace";
type Rule = {
  centre: string;
  kind: string;
  blocked: string | null;
  title: string;
  priority: string;
  enabled: boolean;
  wait_hours: number;
  due_days: number;
};
type History = {
  id: string;
  centre: string;
  kind: string;
  provider: string;
  action: string;
  state: string;
  result: string;
  attempts: number;
  created: string;
  updated: string;
  next_try: string;
};
type ResponseData = {
  rules: Rule[];
  heartbeat: string;
  runs: History[];
  items: {
    id: string;
    provider: string;
    status: string;
    centre: string;
    verified: string;
  }[];
  activity: History[];
  demo: boolean;
  blocked: Record<string, string>;
};
const names: Record<string, string> = {
  inquiry: "New parent inquiry",
  tour: "Completed facility tour",
  target: "Monthly enrollment below target",
  stale: "Parent still uncontacted",
  webhook: "Lead webhook",
};
const date = (s: string) => new Date(s).toLocaleString();
export default function Operations({
  workspace,
  view,
  upgrade,
  centres,
  api,
  tell,
}: {
  workspace: Data;
  view: string;
  upgrade: string | null;
  centres: Data["centres"];
  api: (path: string, body?: object) => Promise<unknown>;
  tell: (s: string) => void;
}) {
  const [selected, choose] = useState(centres[0]?.id),
    [secret, setSecret] = useState(""),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [filter, search] = useState("");
  const cid = centres.find((c) => c.id === selected)?.id || centres[0]?.id;
  const auto = view === "Automations",
    path = view.toLowerCase();
  const q = useQuery({
    queryKey: ["operations", path, centres.map((c) => c.id)],
    queryFn: async () => (await api(path)) as ResponseData,
    refetchInterval: 5000,
  });
  async function save(url: string, body: object) {
    setBusy(true);
    fail("");
    setSecret("");
    try {
      const response = (await api(url, body)) as {
        signing_key?: string;
      } | null;
      setSecret(response?.signing_key || "");
      await q.refetch();
      tell("Changes saved");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const d = q.data;
  if (!cid) return <p>Add a centre to get started.</p>;
  if (q.isError)
    return <button onClick={() => q.refetch()}>Unable to load · Retry</button>;
  if (!d) return <p aria-busy="true">Loading {view}…</p>;
  const events = (auto ? d.runs : d.activity).filter(
    (h) =>
      h.centre === cid &&
      [names[h.kind], h.provider, h.action, h.state, h.result]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  return (
    <div className="ops">
      <section>
        <label>
          Childcare centre
          <select
            value={cid}
            disabled={busy}
            onChange={(e) => {
              choose(e.target.value);
              fail("");
              setSecret("");
              search("");
            }}
          >
            {centres.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {auto ? (
          <p>
            Worker ·{" "}
            {d.heartbeat
              ? (new Date().getTime() - Date.parse(d.heartbeat) < 60000
                  ? "Online"
                  : "Delayed") +
                " · " +
                date(d.heartbeat)
              : "Waiting for first check"}
          </p>
        ) : (
          <p>Signed inquiries and ad reporting have separate connections.</p>
        )}
      </section>
      {auto && (
        <Workflows key={cid} cid={cid} d={workspace} api={api} tell={tell} />
      )}
      {upgrade &&
        (auto
          ? d.rules.some(
              (r) =>
                r.centre === cid && r.blocked?.toLowerCase().includes("plan"),
            )
          : d.blocked[cid]?.includes("Plan")) && (
          <a href={upgrade}>View upgrade options on Skool ↗</a>
        )}
      {error && <p role="alert">{error}</p>}
      {secret && (
        <section>
          <strong>Save this signing key now. It appears only once.</strong>
          <code>{secret}</code>
          <button onClick={() => setSecret("")}>Hide key</button>
        </section>
      )}
      {auto ? (
        <section>
          <h3>Growth rules</h3>
          <p>
            Timing applies to new events. Disabling a rule cancels pending work.
          </p>
          {d.rules
            .filter((r) => r.centre === cid)
            .map((r) => (
              <details key={cid + r.kind}>
                <summary>
                  {names[r.kind]} ·{" "}
                  {r.blocked || (r.enabled ? "Enabled" : "Off")}
                </summary>
                <form
                  key={JSON.stringify(r)}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    const enabled = data.has("enabled");
                    if (
                      r.enabled &&
                      !enabled &&
                      !confirm("Disable rule and cancel pending work?")
                    )
                      return;
                    void save("automations/" + cid + "/" + r.kind, {
                      title: r.title,
                      priority: r.priority,
                      ...Object.fromEntries(data),
                      enabled,
                    });
                  }}
                >
                  {r.kind === "target" ? (
                    <p>
                      Notify agency staff once per month when below the centre’s
                      enrollment goal.
                    </p>
                  ) : (
                    <>
                      <label>
                        Task title
                        <input required name="title" defaultValue={r.title} />
                      </label>
                      {r.kind === "stale" ? (
                        <label>
                          Hours before urgent reminder
                          <input
                            type="number"
                            min="1"
                            max="720"
                            name="wait_hours"
                            required
                            defaultValue={r.wait_hours}
                          />
                        </label>
                      ) : (
                        <label>
                          Priority
                          <select name="priority" defaultValue={r.priority}>
                            {["Normal", "High", "Urgent"].map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        Days until due
                        <input
                          type="number"
                          min="0"
                          max="30"
                          required
                          name="due_days"
                          defaultValue={r.due_days}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      name="enabled"
                      defaultChecked={r.enabled}
                    />{" "}
                    Enabled
                  </label>
                  <button disabled={busy || (!!r.blocked && !r.enabled)}>
                    Save rule
                  </button>
                </form>
              </details>
            ))}
        </section>
      ) : (
        <section>
          <AdAccounts key={cid} cid={cid} user={workspace.user_id} api={api} />
          <h3>Other connections</h3>
          <div className="v3-providers">
            {[
              "Lead webhook",
              "Meta Lead Ads",
              ...(d.items.some(
                (i) =>
                  i.provider === "Google Ads" &&
                  i.centre === cid &&
                  i.status !== "Disconnected",
              )
                ? ["Google Ads"]
                : []),
              "GoHighLevel",
              "Resend",
              "Twilio",
              "Skool",
            ].map((provider) => {
              const item = d.items.find(
                  (i) => i.centre === cid && i.provider === provider,
                ),
                active = item && item.status !== "Disconnected",
                native = provider === "Lead webhook";
              return (
                <details key={cid + provider}>
                  <summary>
                    {provider} · {item?.status || "Disconnected"}
                  </summary>
                  {native && d.blocked[cid] && <p>{d.blocked[cid]}</p>}
                  {active && native && (
                    <>
                      <code>
                        {window.location.origin}/api/v1/webhooks/lead/{item.id}
                      </code>
                      <small>
                        Last signed event ·{" "}
                        {item.verified ? date(item.verified) : "None"}
                      </small>
                    </>
                  )}
                  {provider === "Google Ads" ? (
                    <p>Legacy storage only. Configure reporting above.</p>
                  ) : native || !d.demo ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (
                          active &&
                          !confirm(
                            "Replace the key and invalidate previous credentials?",
                          )
                        )
                          return;
                        const form = e.currentTarget;
                        void save(path, {
                          provider,
                          centre: cid,
                          action: "configure",
                          ...Object.fromEntries(new FormData(form)),
                        });
                        form.reset();
                      }}
                    >
                      {!native && (
                        <label>
                          Token for storage only
                          <input
                            type="password"
                            name="credential"
                            required
                            autoComplete="off"
                          />
                        </label>
                      )}
                      <button disabled={busy || (native && !!d.blocked[cid])}>
                        {native
                          ? active
                            ? "Rotate key"
                            : "Create webhook"
                          : "Store credential"}
                      </button>
                    </form>
                  ) : (
                    <p>Vendor credentials are disabled in demo mode.</p>
                  )}
                  {active && (
                    <button
                      className="light"
                      disabled={busy}
                      onClick={() =>
                        confirm(
                          "Disconnect " + provider + " and remove its key?",
                        ) &&
                        save(path, {
                          provider,
                          centre: cid,
                          action: "disconnect",
                        })
                      }
                    >
                      Disconnect
                    </button>
                  )}
                </details>
              );
            })}
          </div>
        </section>
      )}
      <section>
        <h3>{auto ? "Run history" : "Connection activity"}</h3>
        <input
          placeholder="Search recent activity"
          aria-label="Search recent activity"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <small>Filtered from the latest {auto ? 200 : 150} agency events</small>
        {!events.length && <p>No matching activity.</p>}
        {events.map((h) => (
          <div className="op-row" key={h.id}>
            <div>
              <strong>
                {auto ? names[h.kind] + " · " + h.state : h.provider}
              </strong>
              <small>
                {date(h.updated || h.created)} ·{" "}
                {auto ? h.result || "Scheduled " + date(h.next_try) : h.action}
              </small>
            </div>
            {auto && <span>{h.attempts} attempts</span>}
            {h.state === "Failed" && (
              <button
                disabled={busy}
                onClick={() => save("automations/retry/" + h.id, {})}
              >
                Retry
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
