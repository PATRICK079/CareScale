import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Link2, ClipboardList } from "lucide-react";
import type { Data } from "./workspace";
type Lead = {
  id: string;
  centre: string;
  name: string;
  email: string;
  stage: string;
};
type Application = {
  lead: string;
  centre: string;
  state: string;
  version: number;
  updated: string;
  expires: string | null;
  active: boolean;
  feedback: string | null;
  answers: Record<string, string> | null;
};
type Props = {
  d: Data;
  selected: string;
  initialLead: string;
  leads: Lead[];
  api: (path: string, body?: object) => Promise<unknown>;
};
function Review({
  a,
  l,
  api,
  focus,
}: {
  a: Application;
  l: Lead;
  api: Props["api"];
  focus: boolean;
}) {
  const cache = useQueryClient(),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [feedback, write] = useState(""),
    [revenue, amount] = useState(""),
    [link, show] = useState<{ version: number; url: string }>(),
    [message, tell] = useState("");
  const open = a.state !== "Closed" && a.state !== "Enrolled";
  async function act(action: string) {
    const prompts: Record<string, string> = {
      "Replace link": "Invalidate the old link and create a replacement?",
      "Revoke link":
        "Disable parent access immediately? The application will be retained.",
      Approve:
        "Approve the submitted details? A place will be reserved only at enrollment.",
      Close:
        "Close this application and revoke the invitation? Starting again will clear the previous answers.",
      Enroll: "Confirm enrollment and reserve one place for " + l.name + "?",
      "Request changes":
        "Share the feedback with this parent and reopen editing?",
    };
    if (prompts[action] && !confirm(prompts[action])) return;
    lock(true);
    warn("");
    tell("");
    show(undefined);
    try {
      const result = (await api("applications/" + a.centre + "/" + a.lead, {
        action,
        version: a.version,
        feedback: ["Approve", "Request changes"].includes(action)
          ? feedback.trim() || null
          : null,
        revenue: action === "Enroll" ? revenue : null,
      })) as { token: string | null };
      if (result.token)
        show({
          version: a.version + 1,
          url: window.location.origin + "/enroll#" + result.token,
        });
      write("");
      amount("");
      await cache.invalidateQueries({ queryKey: ["operations"] });
      await cache.invalidateQueries({ queryKey: ["board"] });
      tell(
        result.token
          ? "Invitation created. No email was sent."
          : "Application updated.",
      );
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const button = (action: string, title = action, disabled = false) => (
    <button
      className={["Enroll", "Approve"].includes(action) ? "" : "light"}
      disabled={busy || disabled}
      onClick={() => act(action)}
    >
      {title}
    </button>
  );
  useEffect(() => {
    if (focus) {
      const detail = document.getElementById(
        "app-" + a.lead,
      ) as HTMLDetailsElement | null;
      if (detail) {
        detail.open = true;
        detail.scrollIntoView({ block: "center" });
      }
    }
  }, [focus, a.lead]);
  return (
    <details id={"app-" + a.lead} className="adReview">
      <summary>
        <strong>{l.name}</strong> · {a.state} ·{" "}
        {new Date(a.updated).toLocaleDateString()}
      </summary>
      <p>
        {l.email} · {l.stage}
      </p>
      {a.state !== "Closed" && (
        <p>
          {a.active && a.expires
            ? "Private link expires " + new Date(a.expires).toLocaleString()
            : a.expires
              ? "Invitation expired"
              : "Access revoked"}
        </p>
      )}
      {link && link.version === a.version && a.active && (
        <div className="portalFeedback">
          <b>Copy now and share privately with the verified guardian.</b>
          <p>
            This link is only shown here once. Anyone with the link can access
            this application.
          </p>
          <div className="reviewButtons">
            <input
              aria-label="Private invitation"
              value={link.url}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link.url);
                  tell("Private link copied.");
                } catch {
                  warn("Select the invitation and copy it manually.");
                }
              }}
            >
              <Link2 />
              Copy link
            </button>
            <button className="light" onClick={() => show(undefined)}>
              Hide
            </button>
          </div>
        </div>
      )}
      {a.answers && (
        <dl className="applicationFields">
          {Object.entries({
            guardian: "Guardian",
            relationship: "Relationship",
            child: "Child’s first name",
            age_group: "Age group",
            program: "Program",
            schedule: "Schedule",
            start: "Start date",
          }).map(([k, title]) => (
            <div key={k}>
              <dt>{title}</dt>
              <dd>{a.answers?.[k]}</dd>
            </div>
          ))}
        </dl>
      )}
      {a.feedback && <p>Feedback shared · {a.feedback}</p>}
      {["Submitted", "Approved"].includes(a.state) && (
        <>
          <label>
            Feedback for parent
            <textarea
              value={feedback}
              maxLength={2000}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <div className="reviewButtons">
            {button("Request changes", "Request changes", !feedback.trim())}
            {a.state === "Submitted" && button("Approve")}
          </div>
        </>
      )}
      {a.state === "Approved" && (
        <div className="reviewButtons">
          <label>
            Monthly revenue
            <input
              type="number"
              min="0"
              step=".01"
              value={revenue}
              onChange={(e) => amount(e.target.value)}
            />
          </label>
          {button(
            "Enroll",
            "Confirm enrollment",
            !revenue || Number(revenue) < 0,
          )}
        </div>
      )}
      <div className="reviewButtons">
        {open &&
          button("Replace link", a.active ? "Replace link" : "Issue new link")}
        {a.active && button("Revoke link")}
        {open && button("Close", "Close application")}
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
export default function Applications({
  d,
  selected,
  initialLead,
  leads,
  api,
}: Props) {
  const cache = useQueryClient(),
    path = "applications" + (selected ? "?centre_id=" + selected : "");
  const q = useQuery({
    queryKey: ["operations", "applications", d.user_id, path],
    queryFn: async () =>
      (await api(path)) as { centres: string[]; items: Application[] },
    refetchInterval: 15000,
    retry: false,
  });
  const [copied, setCopied] = useState(false);
  const [stage, filter] = useState(""),
    [search, find] = useState(""),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [invite, setInvite] = useState<{
      id: string;
      url: string;
      version: number;
    }>();
  const data = q.data;
  if (q.isError)
    return (
      <section>
        <button onClick={() => q.refetch()}>Retry applications</button>
      </section>
    );
  if (!data)
    return <section className="skeleton">Loading applications…</section>;
  if (!data.centres.length)
    return (
      <section>
        Applications require an active membership and owner or delegated
        enrollment access.
      </section>
    );
  const name = (id: string) => d.centres.find((c) => c.id === id)?.name;
  const byId = new Map(leads.map((l) => [l.id, l]));
  const existing = new Map(data.items.map((a) => [a.lead, a]));
  const available = leads.filter(
    (l) =>
      data.centres.includes(l.centre) &&
      !["Lost", "Enrolled"].includes(l.stage) &&
      (!existing.has(l.id) || existing.get(l.id)?.state === "Closed"),
  );
  const rows = data.items.filter((a) => {
    const l = byId.get(a.lead);
    return (
      l &&
      (!stage || a.state === stage) &&
      [name(a.centre), l.name, l.email]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const states = [
    "Invited",
    "Draft",
    "Submitted",
    "Changes requested",
    "Approved",
    "Enrolled",
    "Closed",
  ];
  return (
    <div className="v3-split">
      <section>
        <h2>
          <ClipboardList /> Parent applications
        </h2>
        <p>
          Private links last seven days. Share them directly with verified
          parents. No email or SMS is sent.
        </p>
        {available.length > 0 ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const l = byId.get(
                String(new FormData(e.currentTarget).get("lead")),
              );
              if (!l) return;
              const previous = existing.get(l.id);
              if (
                previous &&
                !confirm(
                  "Starting a new application clears the previous closed application. Continue?",
                )
              )
                return;
              lock(true);
              warn("");
              setCopied(false);
              setInvite(undefined);
              try {
                const r = (await api("applications/" + l.centre + "/" + l.id, {
                  action: "Invite",
                  version: previous?.version || 0,
                })) as { token: string };
                setInvite({
                  id: l.id,
                  version: (previous?.version || 0) + 1,
                  url: window.location.origin + "/enroll#" + r.token,
                });
                find("");
                filter("");
                await cache.invalidateQueries({ queryKey: ["operations"] });
              } catch (e) {
                warn((e as Error).message);
              } finally {
                lock(false);
              }
            }}
          >
            <label>
              Open parent lead
              <select name="lead" required disabled={busy}>
                <option value="">Choose parent</option>
                {available.map((l) => (
                  <option key={l.id} value={l.id}>
                    {name(l.centre)} · {l.name} · {l.email}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy}>Create invitation</button>
          </form>
        ) : (
          <p>No additional open parent leads to invite.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {invite &&
          existing.get(invite.id)?.active &&
          existing.get(invite.id)?.version === invite.version && (
            <div className="portalFeedback">
              <b>
                Private link for {byId.get(invite.id)?.name} · Copy before
                leaving this page
              </b>
              <p>
                Anyone with this link can access the application. Verify the
                recipient before sharing.
              </p>
              <div className="reviewButtons">
                <input
                  aria-label="Private portal link"
                  value={invite.url}
                  readOnly
                  onFocus={(e) => e.target.select()}
                />
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(invite.url);
                      warn("");
                      setCopied(true);
                    } catch {
                      warn("Select the URL to copy manually.");
                    }
                  }}
                >
                  Copy private link
                </button>
                <button className="light" onClick={() => setInvite(undefined)}>
                  Hide
                </button>
                <span role="status">{copied ? "Link copied" : ""}</span>
              </div>
            </div>
          )}
      </section>
      <section>
        <h2>Review applications · {rows.length}</h2>
        <div className="reviewButtons">
          <input
            type="search"
            aria-label="Find application"
            placeholder="Search parent or centre"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <select
            aria-label="Application status"
            value={stage}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All applications · {data.items.length}</option>
            {states.map((s) => (
              <option key={s} value={s}>
                {s} · {data.items.filter((a) => a.state === s).length}
              </option>
            ))}
          </select>
        </div>
        {!rows.length && <p>No matching applications.</p>}
        {rows.map((a) => (
          <div key={a.lead}>
            <small>{name(a.centre)}</small>
            <Review
              a={a}
              l={byId.get(a.lead)!}
              api={api}
              focus={a.lead === initialLead}
            />
          </div>
        ))}
      </section>
    </div>
  );
}
