import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Data } from "./workspace";
import { ChevronRight, Lock } from "lucide-react";
type Item = {
  id: string;
  centre: string;
  name: string;
  stage: string;
  score: number;
  tier: string;
  points: Record<string, number>;
  flags: string[];
  action: string;
  when: string;
  today: boolean;
  risk: boolean;
  due: string | null;
  unanswered: boolean;
  overdue: boolean;
  missed: boolean;
  received: boolean;
};
type Result = { enabled: boolean; items: Item[]; centres: number };
export default function Priorities({
  d,
  api,
  selected,
  open,
  compact = false,
}: {
  d: Data;
  api: (path: string) => Promise<unknown>;
  selected: string;
  open: (centre: string, id: string) => void;
  compact?: boolean;
}) {
  const [scope, choose] = useState(selected),
    [filter, set] = useState("All open"),
    [term, find] = useState(""),
    [size, more] = useState(compact ? 4 : 8);
  const route = "lead-priorities" + (scope ? "?centre_id=" + scope : "");
  const q = useQuery({
    queryKey: ["operations", d.user_id, route],
    queryFn: async () => (await api(route)) as Result,
    refetchInterval: 30000,
    retry: false,
  });
  const items = q.data?.items || [],
    label = (id: string) => d.centres.find((c) => c.id === id)?.name || "";
  const reached = items.filter((i) => i.received),
    pending = items.filter((i) => i.unanswered).length;
  const filters: Record<string, (i: Item) => boolean> = {
    "All open": () => true,
    Today: (i) => i.today,
    "At risk": (i) => i.risk,
    Overdue: (i) => i.overdue,
    Unanswered: (i) => i.unanswered,
    "Missed tour": (i) => i.missed,
    "Enrollment pending": (i) => i.stage === "Enrollment pending",
  };
  for (const t of ["Hot", "Warm", "Interested", "Low engagement"])
    filters[t] = (i) => i.tier === t;
  const results = items.filter(
    (i) =>
      filters[filter](i) &&
      [i.name, label(i.centre), i.stage]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  return (
    <section className="priorities">
      <header>
        <h2>Parent follow-up priorities</h2>
        {compact && !selected && d.role === "admin" && (
          <select
            aria-label="Filter priority centre"
            value={scope}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All authorized centres</option>
            {d.centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </header>
      {q.isError ? (
        <button onClick={() => q.refetch()}>
          Unable to load priorities · Retry
        </button>
      ) : !q.data ? (
        <p className="skeleton">Loading priorities…</p>
      ) : !q.data.enabled ? (
        <p>
          <Lock size={15} /> Follow-up scoring requires an active membership
          with AI Assistant.{" "}
          {d.me.upgrade && <a href={d.me.upgrade}>View plans on Skool ↗</a>}
        </p>
      ) : (
        <>
          <p>
            Open leads across {q.data.centres} eligible{" "}
            {q.data.centres === 1 ? "centre" : "centres"} · At-risk items first,
            then suggested date and score. For follow-up only.
          </p>
          <div className="priorityMetrics">
            {["Today", "At risk", "Overdue", "Unanswered", "Missed tour"].map(
              (k) => (
                <button
                  className="light"
                  key={k}
                  aria-pressed={filter === k}
                  onClick={() => set(filter === k ? "All open" : k)}
                >
                  {k} <b>{items.filter(filters[k]).length}</b>
                </button>
              ),
            )}
            <span title="Open leads with a successful outbound or logged reply after their latest inbound message">
              Latest inquiry answered ·{" "}
              {reached.length
                ? reached.length - pending + " / " + reached.length
                : "—"}
            </span>
          </div>
          <div className="priorityMetrics">
            <input
              type="search"
              aria-label="Search priorities"
              placeholder="Search parent or centre"
              value={term}
              onChange={(e) => find(e.target.value)}
            />
            <select
              aria-label="Priority filter"
              value={filter}
              onChange={(e) => set(e.target.value)}
            >
              {Object.keys(filters).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          {!results.length && <p>No open leads match this view.</p>}
          {results.slice(0, size).map((i) => (
            <article key={i.id}>
              <div>
                <strong>{i.name}</strong>
                <p>
                  {label(i.centre)} · {i.stage}
                </p>
              </div>
              <details>
                <summary>
                  {i.score}/100 · {i.tier}
                </summary>
                {Object.entries(i.points).map(([reason, n]) => (
                  <p key={reason}>
                    {reason} +{n}
                  </p>
                ))}
                {!i.score && <p>No current scoring signals.</p>}
                <small>Points capped at 100</small>
              </details>
              <div>
                {i.flags.length > 0 && <strong>{i.flags.join(" · ")}</strong>}
                <p>{i.action}</p>
                <small>
                  {i.today ? "Today · " : "Suggested · "}
                  {i.when}
                  {i.due && " · Scheduled " + i.due}
                </small>
              </div>
              <button className="light" onClick={() => open(i.centre, i.id)}>
                Open lead <ChevronRight size={15} />
              </button>
            </article>
          ))}
          {results.length > size && (
            <button className="light" onClick={() => more(size + 10)}>
              Show more · {results.length - size} remaining
            </button>
          )}
        </>
      )}
    </section>
  );
}
