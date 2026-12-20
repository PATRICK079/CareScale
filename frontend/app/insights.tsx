import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Download } from "lucide-react";
import type { Data } from "./workspace";

type Metric = {
  id: string;
  name: string;
  inquiries: number;
  conversions: number;
  monthly_revenue: number;
  rate: number | null;
};
export function Csv({
  rows,
  headers,
  filename,
}: {
  rows: unknown[][];
  headers: string[];
  filename: string;
}) {
  function download() {
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return (
        '"' + (/^\s*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
      );
    };
    const text = [headers, ...rows]
      .map((row) => row.map(escape).join(","))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([text], { type: "text/csv;charset=utf-8" }),
    );
    a.download = filename + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  return (
    <button
      type="button"
      disabled={!rows.length}
      className="light"
      aria-label={"Download CSV · " + filename}
      onClick={download}
    >
      <Download />
      Download CSV
    </button>
  );
}

export function Insights({
  selected,
  api,
  download,
  d,
}: {
  d: Data;
  selected: string;
  api: (url: string) => Promise<unknown>;
  download: boolean;
}) {
  const [start, from] = useState(() =>
    new Date(Date.now() - 29 * 86400000).toLocaleDateString("sv-SE"),
  );
  const [end, to] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const valid = Boolean(start && end && start <= end);
  const path =
    "analytics?start=" +
    start +
    "&end=" +
    end +
    (selected ? "&centre_id=" + selected : "");
  const q = useQuery({
    queryKey: ["operations", path],
    queryFn: async () => (await api(path)) as Metric[],
    enabled: valid,
  });
  const rows = q.data || [];
  return (
    <>
      {" "}
      <section>
        <header>
          <h2>Inquiry conversion</h2>
          <label>
            From
            <input
              type="date"
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          {download && (
            <Csv
              rows={rows.map((r) => [
                r.name,
                start,
                end,
                r.inquiries,
                r.conversions,
                r.rate,
                r.monthly_revenue,
              ])}
              headers={[
                "Centre",
                "Start",
                "End",
                "Inquiries",
                "Enrolled",
                "Conversion %",
                "Expected monthly revenue",
              ]}
              filename={"growth-" + start + "-" + end}
            />
          )}
        </header>
        <p>
          Inquiries received during the selected dates, by centre time zone, and
          how many have enrolled to date.
        </p>
        {!valid ? (
          <p role="alert">Select a valid date range.</p>
        ) : q.isError ? (
          <button onClick={() => q.refetch()}>Retry analytics</button>
        ) : q.isLoading ? (
          <p>Loading analytics…</p>
        ) : rows.some((r) => r.inquiries) ? (
          <>
            <div className="chart">
              <ResponsiveContainer
                width="100%"
                height={Math.max(165, rows.length * 60 + 50)}
              >
                <BarChart
                  data={rows}
                  layout="vertical"
                  barSize={12}
                  margin={{ left: 10, right: 16 }}
                >
                  <CartesianGrid
                    horizontal={false}
                    strokeDasharray="3 5"
                    stroke="var(--line)"
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={110}
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                  />
                  <XAxis type="number" allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--surface)",
                      borderColor: "var(--line)",
                    }}
                  />
                  <Legend />
                  <Bar
                    dataKey="inquiries"
                    name="Inquiries"
                    fill="#7664d6"
                    radius={[0, 5, 5, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="conversions"
                    name="Enrolled"
                    fill="#16957c"
                    radius={[0, 5, 5, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Group",
                      "Inquiries",
                      "Enrolled",
                      "Conversion",
                      "Expected monthly revenue",
                    ].map((col) => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td>{r.inquiries}</td>
                      <td>{r.conversions}</td>
                      <td>{r.rate == null ? "—" : r.rate + "%"}</td>
                      <td>{r.monthly_revenue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>{" "}
          </>
        ) : (
          <p>No inquiries for these dates.</p>
        )}
      </section>
      {valid && (
        <Performance
          api={api}
          d={d}
          path={path.replace("analytics?", "assistant-performance?")}
          start={start}
          end={end}
          download={download}
        />
      )}
    </>
  );
}

export function Branding({
  d,
  save,
  busy,
}: {
  d: Data;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra?: object) => void;
  busy: boolean;
}) {
  const [logo, change] = useState(d.me.logo),
    [error, warn] = useState("");
  return (
    <section>
      <h2>Workspace branding</h2>
      <p>Applies to both agency and childcare dashboards.</p>
      <form
        onSubmit={(e) => {
          const f = new FormData(e.currentTarget);
          save(e, "branding", {
            brand_name: f.get("brand_name") || null,
            accent: f.get("accent") || null,
            logo,
          });
        }}
      >
        <label>
          Brand name
          <input
            name="brand_name"
            maxLength={150}
            placeholder="CareScale"
            defaultValue={d.me.brand_name || ""}
          />
        </label>
        <label>
          Accent colour
          <select name="accent" defaultValue={d.me.accent || ""}>
            <option value="">Workspace default</option>
            {["Indigo", "Ocean", "Forest", "Berry"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Logo · PNG up to 100 KiB
          <input
            type="file"
            accept=".png"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 102400 || file.type !== "image/png") {
                warn("Use a PNG up to 100 KiB.");
                return;
              }
              warn("");
              const reader = new FileReader();
              reader.onload = () => change(String(reader.result).split(",")[1]);
              reader.readAsDataURL(file);
            }}
          />
        </label>
        {logo && (
          <div className="flex gap-2">
            <span
              className="brand-logo"
              style={{
                backgroundImage: "url(data:image/png;base64," + logo + ")",
              }}
            />
            <button
              type="button"
              className="light"
              onClick={() => {
                warn("");
                change(null);
              }}
            >
              Remove logo
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy || !!error}>Save branding</button>
      </form>
    </section>
  );
}

type Stats = {
  drafts: number;
  external_drafts: number;
  approved: number;
  dismissed: number;
  edited: number;
  gaps: number;
  faq_drafts: number;
  runs: number;
  replies: number;
  escalations: number;
  cancelled: number;
  pending: number;
  faq_replies: number;
  qualified: number;
  bookings: number;
  requests: number;
  failures: number;
  discarded: number;
  outstanding: number;
  priced: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  approval: number | null;
  escalation: number | null;
  review_time: number | null;
  reply_time: number | null;
  cost: string | null;
};
type PerformanceReport = {
  total: Stats;
  centres: (Stats & {
    id: string;
    name: string;
    automatic: boolean;
    tours: boolean;
    leads: boolean;
  })[];
  days: { day: string; drafts: number; replies: number; escalations: number }[];
};
function pct(x: number | null) {
  return x === null ? "—" : x + "%";
}
function duration(s: number | null) {
  if (s === null) return "—";
  if (s < 60) return s + " s";
  if (s < 3600) return (s / 60).toFixed(1) + " min";
  return (s / 3600).toFixed(1) + " h";
}
function Performance({
  api,
  path,
  start,
  end,
  d,
  download,
}: {
  api: (url: string) => Promise<unknown>;
  path: string;
  start: string;
  end: string;
  d: Data;
  download: boolean;
}) {
  const q = useQuery({
    queryKey: ["operations", d.user_id, path],
    queryFn: async () => (await api(path)) as PerformanceReport,
    refetchInterval: 30000,
    retry: false,
  });
  const report = q.data;
  const [term, find] = useState("");
  const centres =
    report?.centres.filter((r) =>
      r.name.toLowerCase().includes(term.trim().toLowerCase()),
    ) || [];
  const t = report?.total;
  const automatic = report?.centres.some((c) => c.automatic);
  return (
    <section className="performance">
      <header>
        <h2>AI performance</h2>
        {download && report && report.centres.length > 0 && (
          <Csv
            filename={"assistant-" + start + "-" + end}
            headers={[
              "Centre",
              "From",
              "Through",
              "Drafts",
              "OpenAI drafts",
              "Approved",
              "Dismissed",
              "Edited approvals",
              "Approval %",
              "Mean review seconds",
              "Gap flags",
              "FAQ drafts",
              "Demo replies",
              "Escalations",
              "Escalation %",
              "Mean reply seconds",
              "FAQ replies",
              "Qualifications",
              "Bookings",
              "Cancelled",
              "Pending",
              "OpenAI requests",
              "Failed",
              "Discarded",
              "Outstanding",
              "Input tokens",
              "Cached input",
              "Output tokens",
              "Priced requests",
              "Estimated USD",
            ]}
            rows={report.centres.map((r) => [
              r.name,
              start,
              end,
              r.drafts,
              r.external_drafts,
              r.approved,
              r.dismissed,
              r.edited,
              r.approval,
              r.review_time,
              r.gaps,
              r.faq_drafts,
              ...(r.automatic
                ? [
                    r.replies,
                    r.escalations,
                    r.escalation,
                    r.reply_time,
                    r.faq_replies,
                    r.leads ? r.qualified : null,
                    r.tours ? r.bookings : null,
                    r.cancelled,
                    r.pending,
                  ]
                : Array(9).fill(null)),
              r.requests,
              r.failures,
              r.discarded,
              r.outstanding,
              r.input_tokens,
              r.cached_tokens,
              r.output_tokens,
              r.priced,
              r.cost,
            ])}
          />
        )}
      </header>
      {q.isError ? (
        <button onClick={() => q.refetch()}>
          Unable to load assistant activity · Retry
        </button>
      ) : !report || !t ? (
        <p className="skeleton">Loading assistant activity…</p>
      ) : !report.centres.length ? (
        <p>
          Requires active AI Assistant and Conversations access. Agency users
          also need delegated conversation permissions.{" "}
          {d.me.upgrade && <a href={d.me.upgrade}>View plans on Skool ↗</a>}
        </p>
      ) : (
        <>
          <p>
            {start} – {end} · {report.centres.length} eligible{" "}
            {report.centres.length === 1 ? "centre" : "centres"} · Current
            outcomes for activity created during the selected dates in each
            centre’s time zone.
          </p>
          {!t.drafts && !t.runs && !t.requests ? (
            <p>No assistant activity recorded for these dates.</p>
          ) : (
            <>
              <div className="performanceGrid">
                {[
                  [
                    "Drafts",
                    t.drafts,
                    t.external_drafts +
                      " OpenAI · " +
                      (t.drafts - t.external_drafts) +
                      " simulator",
                  ],
                  [
                    "Staff approval",
                    pct(t.approval),
                    t.approved + " approved · " + t.dismissed + " dismissed",
                  ],
                  [
                    "Mean review time",
                    duration(t.review_time),
                    t.drafts - t.approved - t.dismissed + " unreviewed",
                  ],
                  ...(automatic
                    ? [
                        [
                          "Simulated replies",
                          t.replies,
                          duration(t.reply_time) + " mean delay",
                        ],
                        [
                          "Staff handoff",
                          pct(t.escalation),
                          t.escalations + " escalations",
                        ],
                      ]
                    : []),
                ].map(([label, value, detail]) => (
                  <article key={label}>
                    <p>{label}</p>
                    <b>{value}</b>
                    <small>{detail}</small>
                  </article>
                ))}
              </div>
              {report.days.length > 0 && (
                <>
                  <h3>Activity by creation date</h3>
                  <div className="chart">
                    <ResponsiveContainer width="100%" height={210}>
                      <BarChart
                        data={report.days}
                        margin={{ left: -20, right: 12, top: 8 }}
                      >
                        <CartesianGrid vertical={false} stroke="var(--line)" />
                        <XAxis
                          dataKey="day"
                          tick={{ fontSize: 11, fill: "var(--muted)" }}
                          minTickGap={24}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: "var(--muted)" }}
                        />
                        <Tooltip
                          contentStyle={{
                            background: "var(--surface)",
                            borderColor: "var(--line)",
                          }}
                        />
                        <Legend />
                        <Bar
                          dataKey="drafts"
                          name="Drafts"
                          fill="#7868d9"
                          isAnimationActive={false}
                          maxBarSize={30}
                        />
                        {automatic && (
                          <Bar
                            dataKey="replies"
                            name="Demo replies"
                            fill="#15997d"
                            isAnimationActive={false}
                            maxBarSize={30}
                          />
                        )}
                        {automatic && (
                          <Bar
                            dataKey="escalations"
                            name="Handoffs"
                            fill="#d98831"
                            isAnimationActive={false}
                            maxBarSize={30}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <small>
                    Only dates with drafts or Autopilot runs appear. Approval
                    uses reviewed drafts. Handoff uses simulated replies and
                    escalations.
                  </small>
                </>
              )}
              <div className="performanceGrid">
                <article>
                  <h3>Copilot review</h3>
                  <p>
                    {t.edited} approvals with edits · {t.faq_drafts} FAQ drafts
                    · {t.gaps} knowledge gap flags
                  </p>
                  <small>
                    Approval records a staff decision. Delivery is tracked
                    separately.
                  </small>
                </article>
                {automatic && (
                  <article>
                    <h3>Autopilot · simulation</h3>
                    <p>
                      {t.faq_replies} FAQ replies ·{" "}
                      {report.centres.some((c) => c.leads) ? t.qualified : "—"}{" "}
                      qualifications ·{" "}
                      {report.centres.some((c) => c.tours) ? t.bookings : "—"}{" "}
                      tour bookings
                    </p>
                    <small>
                      {t.pending} pending · {t.cancelled} cancelled · Includes
                      scheduled waiting time. Outcomes reflect permitted
                      services.
                    </small>
                  </article>
                )}
                <article>
                  <h3>OpenAI usage</h3>
                  {t.requests ? (
                    <>
                      <p>
                        {t.requests} requests · {t.failures} failed ·{" "}
                        {t.discarded} discarded · {t.outstanding} pending
                      </p>
                      <p>
                        {t.input_tokens} input tokens ({t.cached_tokens} cached)
                        · {t.output_tokens} output tokens
                      </p>
                      <small>
                        {t.cost === null
                          ? "No cost estimates"
                          : new Intl.NumberFormat("en-US", {
                              style: "currency",
                              currency: "USD",
                              maximumFractionDigits: 9,
                            }).format(Number(t.cost)) + " estimated"}{" "}
                        · {t.requests - t.priced} unpriced
                      </small>
                    </>
                  ) : (
                    <p>No external requests recorded.</p>
                  )}
                </article>
              </div>
              <header>
                <h3>Centre breakdown</h3>
                {(report.centres.length > 1 || term) && (
                  <input
                    type="search"
                    aria-label="Search centre breakdown"
                    placeholder="Find a centre"
                    value={term}
                    onChange={(e) => find(e.target.value)}
                  />
                )}
              </header>
              {!centres.length ? (
                <p>No matching centre.</p>
              ) : (
                <div
                  className="performanceTable"
                  tabIndex={0}
                  role="region"
                  aria-label="Assistant performance by centre"
                >
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Centre",
                          "Drafts",
                          "Approved",
                          "Approval rate",
                          "Mean review",
                          "Gap flags",
                          "Demo replies",
                          "Handoffs",
                          "Tour bookings",
                          "API requests",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {centres.map((r) => (
                        <tr key={r.id}>
                          <td>{r.name}</td>
                          <td>{r.drafts}</td>
                          <td>{r.approved}</td>
                          <td>{pct(r.approval)}</td>
                          <td>{duration(r.review_time)}</td>
                          <td>{r.gaps}</td>
                          <td>{r.automatic ? r.replies : "—"}</td>
                          <td>{r.automatic ? r.escalations : "—"}</td>
                          <td>{r.tours ? r.bookings : "—"}</td>
                          <td>{r.requests}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
