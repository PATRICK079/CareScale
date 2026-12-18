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
  api: (url: string) => Promise<Activity>;
  navigate: (view: string, cid?: string, id?: string) => void;
}) {
  const agency = d.role === "admin" && !cid;
  const q = useQuery({
    queryKey: ["operations", "overview", cid, d.user_id],
    queryFn: () => api("overview" + (cid ? "?centre_id=" + cid : "")),
    refetchInterval: 30000,
    retry: false,
  });
  if (q.isError)
    return <button onClick={() => q.refetch()}>Retry overview</button>;
  if (!q.data) return <p className="skeleton">Loading activity…</p>;
  const { series, labels, stages, recent } = q.data;
  const view = agency ? "Agency Acquisition" : "Parent Leads";
  return (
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
  );
}
