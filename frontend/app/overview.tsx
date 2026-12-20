import type { Growth } from "./growth";
import { useQuery } from "@tanstack/react-query";
import { Bars, Funnel, Panel } from "./ui";
import { ArrowRight } from "lucide-react";
import type { Data } from "./workspace";
type Activity = {
  series: number[][];
  labels: string[];
  stages: [string, number][];
  recent: { id: string; name: string; stage: string; source: string }[];
};
export default function Overview({
  d,
  cid,
  api,
  navigate,
}: {
  d: Data;
  cid?: string;
  api: (url: string) => Promise<unknown>;
  navigate: (view: string, cid?: string, id?: string) => void;
}) {
  const agency = d.role === "admin" && !cid;
  const sales = useQuery({
    queryKey: ["operations", "overview-sales", d.user_id],
    enabled: agency,
    queryFn: async () => (await api("acquisition")) as Growth,
    retry: false,
    refetchInterval: 30000,
  });
  const deals = sales.data?.prospects || [];
  const open = deals.filter((p) => !["Won", "Lost"].includes(p.stage));
  const totals = new Map<string, number>();
  for (const p of open)
    if (p.value != null)
      totals.set(
        p.currency,
        (totals.get(p.currency) || 0) + Math.round(Number(p.value) * 100),
      );
  const q = useQuery({
    queryKey: ["operations", "overview", cid, d.user_id],
    queryFn: async () =>
      (await api("overview" + (cid ? "?centre_id=" + cid : ""))) as Activity,
    refetchInterval: 30000,
    retry: false,
  });
  if (q.isError)
    return <button onClick={() => q.refetch()}>Retry overview</button>;
  if (!q.data) return <p className="skeleton">Loading activity…</p>;
  const { series, labels, stages, recent } = q.data;
  const view = agency ? "Agency Acquisition" : "Parent Leads";
  return (
    <>
      {agency &&
        (sales.isError ? (
          <button onClick={() => sales.refetch()}>Retry sales summary</button>
        ) : sales.data ? (
          <div className="v3-strip">
            <strong>Agency acquisition</strong>
            <span>{deals.length} prospects</span>
            <span>{open.length} open</span>
            {Array.from(totals, ([currency, value]) => (
              <span key={currency}>
                Estimated · {currency} {(value / 100).toLocaleString()}
              </span>
            ))}
            <button className="light" onClick={() => navigate(view)}>
              View deals
            </button>
          </div>
        ) : (
          <p className="skeleton">Loading prospects…</p>
        ))}
      <div className="overview-grid">
        <Panel>
          <h2>{agency ? "Prospect" : "Enquiry"} performance</h2>
          <p>
            Last 7 days · {agency ? "New prospects" : "New enquiries"} and{" "}
            {agency ? "wins" : "enrolments"} from that group
          </p>
          {series[0].some(Boolean) ? (
            <Bars series={series} labels={labels} />
          ) : (
            <p className="empty-chart">
              No new {agency ? "prospects" : "enquiries"} this week.
            </p>
          )}
        </Panel>
        <Panel>
          <h2>{agency ? "Sales" : "Enrolment"} pipeline</h2>
          <p>Current stages · All time</p>
          {stages.length ? <Funnel values={stages} /> : <p>No records yet.</p>}
        </Panel>
        <Panel>
          <div className="flex justify-between gap-2 items-center">
            <h2>Recent {agency ? "prospects" : "enquiries"}</h2>
            <button className="light" onClick={() => navigate(view, cid)}>
              View all <ArrowRight />
            </button>
          </div>
          {recent.length ? (
            <div className="overflow-auto">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>{agency ? "Business" : "Source"}</th>
                    <th>Stage</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <button
                          className="link"
                          onClick={() => navigate(view, cid, r.id)}
                        >
                          {r.name}
                        </button>
                      </td>
                      <td>{r.source}</td>
                      <td>
                        <span className="cs-stage">{r.stage}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>New records will appear here.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
