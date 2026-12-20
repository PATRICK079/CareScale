import Image from "next/image";
import { LandingView, type PageCopy } from "./landing-view";
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Data } from "./workspace";
import { ChevronDown, Paperclip } from "lucide-react";

type Context = {
  d: Data;
  api: (url: string, body?: object) => Promise<unknown>;
  cid: string;
  manage: boolean;
};
type Terms = { mode: string; ceiling: string | null };
type Policy = Terms & { proposal: Terms | null; version: number };
type Settings = {
  policy: Policy;
  team: { id: string; role: string; name: string }[];
};
type Creative = {
  headline: string;
  copy: string;
  description: string;
  url: string;
  cta: string;
  media: string | null;
};
type Brief = {
  objective: string;
  target: number;
  audience: string;
  location: string;
  target_profile?: Record<string, string> | null;
  offer: string;
  team: string[];
  assigned: string[];
  creatives: Creative[];
};
type Snapshot = {
  landing?: PageCopy | null;
  brief: Brief | null;
  budget: string;
  name: string;
  platform: string;
  starts_on: string;
  ends_on: string;
  policy: string;
};
type Timeline = {
  landing?: PageCopy | null;
  state: string;
  version: number;
  brief: Brief | null;
  budget: string;
  starts_on: string | null;
  ends_on: string | null;
  platform: string;
  history: {
    id: string;
    created: string;
    revision: number;
    author: string;
    action: string;
    note: string;
    snapshot: Snapshot | null;
  }[];
};
function useSettings({ cid, api, d }: Context) {
  const path = "campaign-review/" + cid;
  return useQuery({
    queryKey: ["operations", "policy", d.user_id, cid],
    queryFn: async () => (await api(path)) as Settings,
    refetchInterval: 20000,
    retry: false,
  });
}
function terms(p: Terms) {
  return (
    p.mode +
    (p.mode === "Full management"
      ? " · up to " + p.ceiling + " per campaign"
      : "")
  );
}
function useSave() {
  const cache = useQueryClient(),
    [busy, lock] = useState(false),
    [notice, show] = useState(""),
    [error, warn] = useState("");
  async function run(job: () => Promise<void>, message: string) {
    if (busy) return;
    lock(true);
    warn("");
    show("");
    try {
      await job();
      await cache.invalidateQueries({ queryKey: ["operations"] });
      show(message);
      setTimeout(() => show(""), 3000);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return {
    busy,
    run,
    feedback: (
      <>
        {error && <p role="alert">{error}</p>}
        {notice && (
          <p role="status" className="toast">
            {notice}
          </p>
        )}
      </>
    ),
  };
}
export function PolicyEditor(props: Context & { name: string }) {
  const q = useSettings(props),
    { busy, run, feedback } = useSave(),
    p = q.data?.policy,
    owner = props.d.role === "owner";
  if (q.isError)
    return <button onClick={() => q.refetch()}>Retry approval settings</button>;
  if (!p) return <p className="skeleton">Loading approval settings…</p>;
  const draft = p.proposal || p;
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!p) return;
    const f = new FormData(e.currentTarget),
      mode = String(f.get("mode")),
      ceiling = mode === "Full management" ? f.get("ceiling") : null;
    if (
      owner &&
      !confirm(
        "Apply " +
          mode +
          " to " +
          props.name +
          "? Changing the policy resets reviews for future activations. Existing active ads stay active.",
      )
    )
      return;
    void run(
      async () => {
        await props.api("campaign-review/" + props.cid, {
          mode,
          ceiling: ceiling || null,
          version: p.version,
        });
      },
      owner ? "Policy saved" : "Proposal sent to owner",
    );
  }
  return (
    <details className="adReview">
      <summary>
        {props.name} · {terms(p)} {p.proposal && " · Owner decision pending"}
      </summary>
      <p>
        Approval required covers the budget and all variations. Budget only lets
        the agency revise creatives within the approved budget. Full management
        allows internal clearance up to the agreed limit. Higher budgets require
        owner approval.
      </p>
      {p.proposal && (
        <p>
          <strong>Agency proposal · {terms(p.proposal)}</strong>
        </p>
      )}
      {props.manage && (owner || props.d.role === "admin") && (
        <form key={p.version} onSubmit={apply}>
          <label>
            Approval policy
            <select name="mode" defaultValue={draft.mode}>
              <option>Approval required</option>
              <option>Budget only</option>
              <option>Full management</option>
            </select>
          </label>
          <label>
            Full management limit per campaign
            <input
              name="ceiling"
              type="number"
              min="0.01"
              step=".01"
              defaultValue={draft.ceiling || ""}
            />
          </label>
          <button disabled={busy}>
            {owner ? "Confirm policy" : "Propose to owner"}
          </button>
          {owner && p.proposal && (
            <button
              type="button"
              className="light"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await props.api("campaign-review/" + props.cid, {
                    mode: p.mode,
                    ceiling: p.ceiling,
                    version: p.version,
                  });
                }, "Current policy retained")
              }
            >
              Keep current policy
            </button>
          )}
        </form>
      )}
      {feedback}
    </details>
  );
}
function Media({ src, api }: { src: string; api: Context["api"] }) {
  const [open, set] = useState(false);
  const q = useQuery({
    queryKey: ["adMedia", src],
    queryFn: async () => (await api(src)) as { src: string },
    enabled: open,
    gcTime: 0,
    retry: false,
  });
  return (
    <div>
      <button type="button" className="light" onClick={() => set(!open)}>
        <Paperclip size={14} />
        {open ? "Hide media" : "Preview media"}
      </button>
      {open &&
        (q.isError ? (
          <button onClick={() => q.refetch()}>Retry media</button>
        ) : !q.data ? (
          <p>Loading media…</p>
        ) : q.data.src.startsWith("data:video") ? (
          <video controls src={q.data.src} />
        ) : (
          <Image
            unoptimized
            width={600}
            height={400}
            style={{ height: "auto" }}
            alt="Ad creative"
            src={q.data.src}
          />
        ))}
    </div>
  );
}
type PreviewProps = { brief: Brief; api: Context["api"]; path: string };
function Preview({ brief: b, api, path }: PreviewProps) {
  return (
    <div className="v3-split">
      <div>
        <h3>Campaign brief</h3>
        <p>
          <b>{b.objective}</b> · Target {b.target} enrollments
        </p>
        <p>
          {b.audience} · {b.location}
          {b.target_profile && (
            <span className="block">
              Reviewed address ·{" "}
              {[
                b.target_profile.street,
                b.target_profile.city,
                b.target_profile.region,
                b.target_profile.postal,
                b.target_profile.country,
              ]
                .filter(Boolean)
                .join(", ")}{" "}
              {b.target_profile.radius &&
                " · " + b.target_profile.radius + " " + b.target_profile.units}
            </span>
          )}
        </p>
        {b.offer && <p>Offer · {b.offer}</p>}
        <small>Team · {b.assigned.join(", ") || "Unassigned"}</small>
      </div>
      <div>
        <h3>Creative variations</h3>
        <div className="creativeGrid">
          {b.creatives.map((v, i) => (
            <article key={i}>
              <small>Variation {i + 1}</small>
              <p>{v.copy}</p>
              {v.media && <Media api={api} src={path + "/media/" + v.media} />}
              <h3>{v.headline}</h3>
              <p>{v.description}</p>
              <a href={v.url} target="_blank" rel="noopener noreferrer">
                {v.cta} ↗
              </a>
              <small>{v.url}</small>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
const empty = (): Creative => ({
  headline: "",
  copy: "",
  description: "",
  cta: "",
  url: "",
  media: null,
});
function Editor({
  area,
  brief,
  settings,
  busy,
  save,
}: {
  area: string;
  brief: Brief | null;
  settings: Settings;
  busy: boolean;
  save: (f: FormData, items: { key: number; value: Creative }[]) => void;
}) {
  const [items, set] = useState(() =>
    (brief?.creatives || [empty()]).map((value, key) => ({ value, key })),
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(new FormData(e.currentTarget), items);
      }}
    >
      <fieldset disabled={busy}>
        <legend>Campaign brief</legend>
        <label>
          Objective
          <textarea
            name="objective"
            required
            maxLength={2000}
            defaultValue={brief?.objective}
          />
        </label>
        <label>
          Enrollment target
          <input
            type="number"
            min={1}
            max={100000}
            required
            name="target"
            defaultValue={brief?.target}
          />
        </label>
        <label>
          Target audience
          <input required name="audience" defaultValue={brief?.audience} />
        </label>
        <label>
          Location
          <input
            required
            maxLength={150}
            name="location"
            defaultValue={brief?.location || area}
          />
        </label>
        <label>
          Offer
          <input name="offer" defaultValue={brief?.offer || ""} />
        </label>
        <label>
          Assigned team
          <select multiple name="team" defaultValue={brief?.team || []}>
            {settings.team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.role}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {items.map(({ key: k, value: v }, i) => (
        <fieldset key={k} disabled={busy}>
          <legend>Variation {i + 1}</legend>
          <label>
            Headline
            <input
              required
              name={"headline" + k}
              maxLength={150}
              defaultValue={v.headline}
            />
          </label>
          <label>
            Primary copy
            <textarea
              required
              name={"copy" + k}
              maxLength={2000}
              defaultValue={v.copy}
            />
          </label>
          <label>
            Description
            <textarea
              name={"description" + k}
              maxLength={2000}
              defaultValue={v.description || ""}
            />
          </label>
          <label>
            Call to action
            <input
              required
              name={"cta" + k}
              maxLength={150}
              defaultValue={v.cta}
            />
          </label>
          <label>
            Landing page URL
            <input
              required
              type="url"
              pattern="https?://.+"
              name={"url" + k}
              defaultValue={v.url}
            />
          </label>
          <label>
            {v.media ? "Replace media" : "Optional media"} · PNG, JPEG or MP4 up
            to 8 MB
            <input
              type="file"
              accept="image/png,image/jpeg,video/mp4"
              name={"file" + k}
            />
          </label>
          {v.media && (
            <label>
              <input type="checkbox" name={"clear" + k} />
              Remove saved media
            </label>
          )}
          {items.length > 1 && (
            <button
              type="button"
              className="light"
              onClick={() => {
                if (confirm("Remove this variation from the next revision?"))
                  set(items.filter((a) => a.key !== k));
              }}
            >
              Remove variation
            </button>
          )}
        </fieldset>
      ))}
      <button
        disabled={busy || items.length >= 10}
        type="button"
        className="light"
        onClick={() =>
          set([
            ...items,
            { key: items[items.length - 1].key + 1, value: empty() },
          ])
        }
      >
        Add variation
      </button>
      <button disabled={busy}>Save revision</button>
    </form>
  );
}
export function CampaignReview(
  props: Context & { id: string; status: string; updated: string },
) {
  const [open, set] = useState(false);
  return (
    <div className="adReview">
      <button className="light" aria-expanded={open} onClick={() => set(!open)}>
        <ChevronDown size={16} />
        Planning, creatives & approvals
      </button>
      {open && <Panel {...props} />}
    </div>
  );
}
function Panel(
  props: Context & { id: string; status: string; updated: string },
) {
  const { api, d, cid, id, manage, status } = props,
    path = "campaign-review/" + cid + "/" + id;
  const settings = useSettings(props);
  const q = useQuery({
    queryKey: ["operations", "campaignReview", d.user_id, path],
    queryFn: async () => (await api(path)) as Timeline,
    refetchInterval: 15000,
    retry: false,
  });
  const [note, write] = useState(""),
    { busy, run, feedback } = useSave();
  const r = q.data,
    s = settings.data;
  if (q.isError || settings.isError)
    return (
      <button
        onClick={() => {
          void q.refetch();
          void settings.refetch();
        }}
      >
        Retry review
      </button>
    );
  if (!s || !r) return <p className="skeleton">Loading review…</p>;
  const owner = d.role === "owner" && !d.business?.independent,
    waiting = r.state === "Awaiting client approval",
    internal = r.state === "Internal review",
    paused = status === "Paused";
  const send = (action: string) => {
    if (
      action === "Approve" &&
      !confirm(
        "Approve " +
          (s.policy.mode === "Budget only"
            ? "this budget"
            : "this campaign and its creatives") +
          " for " +
          r.budget +
          "?",
      )
    )
      return;
    void run(async () => {
      await api(path, {
        action,
        version: r.version,
        note: note.trim() || null,
      });
      write("");
    }, "Review updated");
  };
  return (
    <>
      <p>
        {r.platform} · {r.starts_on || "Start date needed"} –{" "}
        {r.ends_on || "End date needed"}
      </p>
      <h3>
        {r.state} · {d.business?.independent ? "Self-managed" : terms(s.policy)}
      </h3>
      <p>Proposed lifetime budget · {r.budget ?? "Not set"}</p>
      {r.landing && (
        <details>
          <summary>Landing page included in this review</summary>
          <LandingView
            name={d.centres.find((c) => c.id === cid)?.name || ""}
            content={r.landing}
          />
          <p>After submission · {r.landing.thanks}</p>
        </details>
      )}
      {r.brief ? (
        <Preview brief={r.brief} api={api} path={path} />
      ) : (
        <p>No brief yet. Add one while this campaign is paused.</p>
      )}
      {!paused && <p>Pause the campaign to revise the plan.</p>}
      {paused && manage && !owner && (
        <details>
          <summary>Edit brief and variations</summary>
          <p>
            Saving creates a new draft and restarts internal review. Only upload
            media cleared for advertising.
          </p>
          <Editor
            area={d.centres.find((c) => c.id === cid)?.location.city || ""}
            key={r.version}
            settings={s}
            brief={r.brief}
            busy={busy}
            save={(f, items) => {
              if (
                (waiting || r.state === "Ready to launch") &&
                !confirm("Replace the current review with a new draft?")
              )
                return;
              void run(async () => {
                const creatives = [];
                for (const { key: k, value: v } of items) {
                  const file = f.get("file" + k) as File;
                  let media = f.has("clear" + k) ? null : v.media;
                  if (file.size) {
                    if (file.size > 8 * 1024 * 1024)
                      throw Error("Choose a file up to 8 MB");
                    const content = await new Promise<string>(
                      (resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () =>
                          resolve(String(reader.result).split(",")[1]);
                        reader.onerror = () =>
                          reject(Error("File unavailable"));
                        reader.readAsDataURL(file);
                      },
                    );
                    media = (
                      (await api(path + "/media", { content })) as {
                        id: string;
                      }
                    ).id;
                  }
                  creatives.push({
                    headline: f.get("headline" + k),
                    copy: f.get("copy" + k),
                    description: f.get("description" + k) || null,
                    url: f.get("url" + k),
                    cta: f.get("cta" + k),
                    media,
                  });
                }
                await api(path, {
                  version: r.version,
                  action: "Save revision",
                  brief: {
                    objective: f.get("objective"),
                    target: Number(f.get("target")),
                    audience: f.get("audience"),
                    location: f.get("location"),
                    offer: f.get("offer") || null,
                    team: f.getAll("team"),
                    creatives,
                  },
                });
              }, "Revision saved");
            }}
          />
        </details>
      )}
      {manage && (
        <div className="v3-decision">
          <h3>Review decision</h3>
          <label>
            Review comment
            <textarea
              value={note}
              onChange={(e) => write(e.target.value)}
              maxLength={2000}
              placeholder="Share feedback with the agency and owner"
            />
          </label>
          <div className="reviewButtons">
            <button
              className="light"
              disabled={busy || !note.trim()}
              onClick={() => send("Comment")}
            >
              Comment
            </button>
            {paused &&
              !owner &&
              r.brief &&
              ["Draft", "Changes requested"].includes(r.state) && (
                <button disabled={busy} onClick={() => send("Internal review")}>
                  Start internal review
                </button>
              )}
            {paused && !owner && internal && (
              <button disabled={busy} onClick={() => send("Submit")}>
                Complete internal review
              </button>
            )}
            {paused && owner && waiting && (
              <button disabled={busy} onClick={() => send("Approve")}>
                {s.policy.mode === "Budget only"
                  ? "Approve budget"
                  : "Approve campaign"}
              </button>
            )}
            {paused && ((owner && waiting) || (!owner && internal)) && (
              <button
                disabled={busy || !note.trim()}
                className="light"
                onClick={() => send("Request changes")}
              >
                Request changes
              </button>
            )}
          </div>
        </div>
      )}
      {feedback}
      <details className="timeline">
        <summary>Review history · {r.history.length}</summary>
        {r.history.map((e) => (
          <article key={e.id}>
            <b>{e.action}</b> · {e.author} ·{" "}
            {new Date(e.created).toLocaleString()}
            <p>{e.note}</p>
            {e.snapshot && (
              <details>
                <summary>
                  Version {e.revision} · {e.snapshot.name}
                </summary>
                <p>
                  {e.snapshot.platform} · {e.snapshot.starts_on} –{" "}
                  {e.snapshot.ends_on} · Budget {e.snapshot.budget} ·{" "}
                  {e.snapshot.policy}
                </p>
                {e.snapshot.landing && (
                  <>
                    <LandingView
                      name={d.centres.find((c) => c.id === cid)?.name || ""}
                      content={e.snapshot.landing}
                    />
                    <p>After submission · {e.snapshot.landing.thanks}</p>
                  </>
                )}
                {e.snapshot.brief && (
                  <Preview brief={e.snapshot.brief} api={api} path={path} />
                )}
              </details>
            )}
          </article>
        ))}
      </details>
    </>
  );
}
