import { Programmes, bands } from "./onboarding/controls";
import { Switcher } from "./surfaces";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { LandingView, type PageCopy } from "./landing-view";
type Props = {
  cid: string;
  id: string;
  manage: boolean;
  d: {
    user_id: string;
    role: string;
    business?: { independent: boolean } | null;
  };
  api: (path: string, body?: object) => Promise<unknown>;
};
type Landing = {
  name: string;
  page: string;
  version: number;
  content: PageCopy | null;
  published: string | null;
  state: string;
  status: string;
  delegated: boolean;
  stats: { visits: number; inquiries: number; leads: number };
  sources: { source: string; visits: number; inquiries: number }[];
};
const initial: PageCopy = {
  headline: "Find childcare that fits your family",
  introduction:
    "Tell us which program you’re looking for and when you’d like to start.",
  location: "",
  programs: [],
  highlights: [],
  theme: "Forest",
  button: "Send inquiry",
  thanks: "Thank you for getting in touch. Our team has received your inquiry.",
  phone: false,
  start: true,
};
export function LandingEditor(props: Props) {
  const [open, set] = useState(false);
  return (
    <div className="adReview">
      <button className="light" aria-expanded={open} onClick={() => set(!open)}>
        Landing page & lead capture
      </button>
      {open && <Editor {...props} />}
    </div>
  );
}
function Editor({ cid, id, d, manage, api }: Props) {
  const [size, resize] = useState("Desktop");
  const cache = useQueryClient(),
    path = "landing/" + cid + "/" + id;
  const q = useQuery({
    queryKey: ["operations", "landing", d.user_id, cid, id],
    queryFn: async () => (await api(path)) as Landing,
    refetchInterval: 15000,
    retry: false,
  });
  const r = q.data;
  const [draft, edit] = useState<{ version: number; content: PageCopy } | null>(
      null,
    ),
    [error, warn] = useState(""),
    [busy, set] = useState(false),
    [message, tell] = useState("");
  if (q.isError)
    return <button onClick={() => q.refetch()}>Retry landing page</button>;
  if (!r) return <p className="skeleton">Loading page…</p>;
  const link = window.location.origin + "/p/" + r.page,
    stats = r.stats,
    agency = manage && (d.role !== "owner" || d.business?.independent),
    ready =
      r.state === "Ready to launch" && r.status === "Active" && r.delegated;
  const change = async (action: string) => {
    if (
      !confirm(
        action === "Save"
          ? "Save this page and restart campaign review?"
          : action === "Publish"
            ? "Make this page and its inquiry form available to anyone with the link?"
            : "Disable this link and stop collecting inquiries?",
      )
    )
      return;
    set(true);
    warn("");
    tell("");
    try {
      await api(path, {
        action,
        version: draft?.version ?? r.version,
        content: draft?.content ?? null,
      });
      edit(null);
      await cache.invalidateQueries({ queryKey: ["operations"] });
      tell(
        action === "Save"
          ? "Draft saved"
          : action === "Publish"
            ? "Page published"
            : "Page unpublished",
      );
    } catch (e) {
      warn((e as Error).message);
    } finally {
      set(false);
    }
  };
  const shown = draft?.content || r.content;
  return (
    <>
      <h3>
        {r.published && r.delegated
          ? "Published"
          : r.content
            ? "Unpublished"
            : "No page yet"}{" "}
        · {r.state}
      </h3>
      <p>
        Use this URL in your campaign brief. Parents can open it after
        publication. Pausing the campaign withdraws the page.
      </p>
      <div className="reviewButtons">
        <input
          aria-label="Campaign page URL"
          value={link}
          readOnly
          onFocus={(e) => e.target.select()}
        />
        <button
          className="light"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              tell("Link copied");
            } catch {
              warn("Select the URL to copy it manually.");
            }
          }}
        >
          Copy URL
        </button>
        {r.published && r.delegated && (
          <a href={link} target="_blank" rel="noopener noreferrer">
            Open page ↗
          </a>
        )}
      </div>
      {!r.delegated && (
        <p>
          Publishing needs campaign and lead management in the service agreement
          and owner permissions.
        </p>
      )}
      {agency && r.status === "Paused" && !draft && (
        <button
          className="light"
          onClick={() =>
            edit({ version: r.version, content: r.content || initial })
          }
        >
          {r.content ? "Edit page" : "Create page"}
        </button>
      )}
      {agency && !draft && !r.published && r.content && ready && (
        <button disabled={busy} onClick={() => change("Publish")}>
          Publish page
        </button>
      )}
      {manage && r.published && (
        <button
          disabled={busy}
          className="light"
          onClick={() => change("Unpublish")}
        >
          Unpublish
        </button>
      )}
      {!r.published && !ready && (
        <p>
          Build the page while paused, complete campaign review, then activate
          the campaign before publishing.
        </p>
      )}
      <div className={draft ? "v3-split" : ""}>
        <div>
          {draft && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void change("Save");
              }}
            >
              <fieldset disabled={busy}>
                <legend>Page content</legend>
                {(
                  [
                    "headline",
                    "location",
                    "introduction",
                    "button",
                    "thanks",
                  ] as const
                ).map((k) => (
                  <label key={k}>
                    {
                      {
                        headline: "Headline",
                        location: "Location",
                        introduction: "Introduction",
                        button: "Submit button",
                        thanks: "Confirmation message",
                      }[k]
                    }
                    <textarea
                      required
                      maxLength={
                        k === "introduction" || k === "thanks" ? 2000 : 150
                      }
                      rows={k === "introduction" ? 4 : 2}
                      value={draft.content[k]}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          content: { ...draft.content, [k]: e.target.value },
                        })
                      }
                    />
                  </label>
                ))}
                <Programmes
                  name=""
                  allowUnsure={false}
                  value={draft.content.programs
                    .filter((p) => bands.includes(p))
                    .join(" | ")}
                  change={(value) =>
                    edit({
                      ...draft,
                      content: {
                        ...draft.content,
                        programs: [
                          ...draft.content.programs.filter(
                            (p) => !bands.includes(p),
                          ),
                          ...(value ? value.split(" | ") : []),
                        ],
                      },
                    })
                  }
                />
                {(["highlights", "programs"] as const).map((k) => (
                  <label key={k}>
                    {k === "highlights"
                      ? "Highlights · up to six"
                      : "Programs · up to ten"}{" "}
                    (one per line)
                    <textarea
                      rows={4}
                      key={
                        k === "programs"
                          ? draft.content.programs
                              .filter((p) => bands.includes(p))
                              .join()
                          : "highlights"
                      }
                      defaultValue={draft.content[k].join("\n")}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          content: {
                            ...draft.content,
                            [k]: e.target.value
                              .split("\n")
                              .map((v) => v.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  Palette
                  <select
                    value={draft.content.theme}
                    onChange={(e) =>
                      edit({
                        ...draft,
                        content: { ...draft.content, theme: e.target.value },
                      })
                    }
                  >
                    <option>Forest</option>
                    <option>Ocean</option>
                    <option>Plum</option>
                  </select>
                </label>
                {(["phone", "start"] as const).map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={draft.content[k]}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          content: { ...draft.content, [k]: e.target.checked },
                        })
                      }
                    />
                    {k === "phone"
                      ? "Include optional phone"
                      : "Include preferred start date"}
                  </label>
                ))}
              </fieldset>
              <button disabled={busy}>Save page for review</button>
              <button
                type="button"
                className="light"
                disabled={busy}
                onClick={() => {
                  if (confirm("Discard edits?")) edit(null);
                }}
              >
                Discard edits
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
        </div>
        <div>
          {" "}
          {shown && (
            <>
              <h3>{draft ? "Live preview" : "Saved preview"}</h3>
              <Switcher
                options={["Desktop", "Mobile"]}
                value={size}
                change={resize}
                label="Preview width"
              />
              <div
                style={{
                  maxWidth: size === "Mobile" ? 390 : "100%",
                  margin: "auto",
                }}
              >
                <LandingView content={shown} name={r.name} />
              </div>
              <p>After submission · {shown.thanks}</p>
            </>
          )}
        </div>
      </div>
      <h3>Lifetime page activity</h3>
      <p>
        {stats.visits} visits · {stats.inquiries} inquiries · {stats.leads} new
        leads ·{" "}
        {stats.visits
          ? ((100 * stats.inquiries) / stats.visits).toFixed(1) + "% submitted"
          : "No visits yet"}
      </p>
      {r.sources.length > 0 && (
        <details>
          <summary>Top traffic sources</summary>
          {r.sources.map((s) => (
            <p key={s.source}>
              {s.source} · {s.visits} visits · {s.inquiries} inquiries
            </p>
          ))}
        </details>
      )}
    </>
  );
}
