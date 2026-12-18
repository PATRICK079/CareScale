import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChartColumn, Lock } from "lucide-react";

type Props = {
  api: (path: string, body?: object) => Promise<unknown>;
  cid?: string;
  user: string;
};
type Accounts = {
  items: { account_id: string; platform: string; verified: string | null }[];
  blocked: Record<string, string | null>;
};
type Report = {
  id: string;
  starts: string;
  ends: string;
  created: string;
  spend: string;
  currency: string;
  clicks: number;
  impressions: number;
  error: string | null;
};
type History = { items: Report[]; blocked: string | null };
const scope = (cid?: string) => (cid ? "?centre_id=" + cid : "");
function useAction() {
  const cache = useQueryClient();
  const [busy, set] = useState(false),
    [error, warn] = useState(""),
    [notice, tell] = useState("");
  async function run(work: () => Promise<string>) {
    if (busy) return;
    set(true);
    warn("");
    tell("");
    try {
      const msg = await work();
      await cache.invalidateQueries({
        queryKey: ["operations", "adReporting"],
      });
      tell(msg);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      set(false);
    }
  }
  return {
    busy,
    run,
    result: (
      <>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </>
    ),
  };
}
export function AdAccounts({ api, cid, user }: Props) {
  const path = "ads/accounts" + scope(cid);
  const q = useQuery({
    queryKey: ["operations", "adReporting", user, path],
    queryFn: async () => (await api(path)) as Accounts,
    retry: false,
  });
  const { busy, run, result } = useAction(),
    data = q.data;
  return (
    <div className="adReview">
      <h3>
        Ad reporting accounts ·{" "}
        {cid ? "Childcare centre" : "Agency acquisition"}
      </h3>
      <p>
        Read-only reporting. Connect an account here, then request a date range
        from its mapped campaign. Provider publishing and budget changes are
        disabled.
      </p>
      {q.isError ? (
        <button onClick={() => q.refetch()}>Retry accounts</button>
      ) : !data ? (
        <p className="skeleton">Loading accounts…</p>
      ) : (
        ["Meta Ads", "Google Ads"].map((platform) => {
          const google = platform === "Google Ads",
            accounts = data.items.filter((a) => a.platform === platform),
            blocked = data.blocked[platform];
          return (
            <details key={platform}>
              <summary>
                {platform} ·{" "}
                {accounts.length
                  ? accounts.length + " saved"
                  : blocked
                    ? "Unavailable"
                    : "No accounts"}
              </summary>
              {accounts.map((a) => (
                <div key={a.account_id} className="op-row">
                  <div>
                    <b>{a.account_id}</b>
                    <p>
                      {a.verified
                        ? "Last successful report · " +
                          new Date(a.verified).toLocaleString()
                        : "Credential saved · awaiting first report"}
                    </p>
                  </div>
                  <button
                    className="light"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Remove the saved credential for " +
                            a.account_id +
                            "? Previously imported reports will remain.",
                        )
                      )
                        void run(async () => {
                          await api("ads/accounts", {
                            action: "disconnect",
                            centre: cid,
                            platform,
                            account_id: a.account_id,
                          });
                          return "Credential removed";
                        });
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              ))}
              {blocked ? (
                <p>
                  <Lock size={14} /> {blocked}
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget,
                      f = new FormData(form);
                    if (
                      accounts.some(
                        (a) => a.account_id === f.get("account_id"),
                      ) &&
                      !confirm("Replace the existing credential?")
                    )
                      return;
                    void run(async () => {
                      await api("ads/accounts", {
                        centre: cid,
                        platform,
                        action: "connect",
                        account_id: f.get("account_id"),
                        manager: f.get("manager") || null,
                        token: f.get("token"),
                      });
                      form.reset();
                      return "Encrypted credential saved. Request a campaign report to verify access.";
                    });
                  }}
                >
                  <label>
                    {google ? "Customer ID" : "Ad account ID"}
                    <input
                      required
                      name="account_id"
                      pattern={google ? "[0-9]{10}" : "[0-9]{1,32}"}
                      inputMode="numeric"
                      placeholder="Digits only"
                    />
                  </label>
                  {google && (
                    <label>
                      Manager customer ID (optional)
                      <input
                        name="manager"
                        pattern="[0-9]{10}"
                        inputMode="numeric"
                      />
                    </label>
                  )}
                  <label>
                    {google
                      ? "OAuth refresh token"
                      : "Access token with ads_read"}
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      name="token"
                      maxLength={8192}
                    />
                  </label>
                  <button disabled={busy}>Save credential</button>
                </form>
              )}
            </details>
          );
        })
      )}
      {result}
    </div>
  );
}
export function AdReports({
  api,
  user,
  cid,
  campaign,
}: Props & {
  campaign: {
    id: string;
    platform: string;
    account_id: string | null;
    external_id: string | null;
  };
}) {
  const [open, toggle] = useState(false),
    { run, busy, result } = useAction();
  const path = "ads/reports/" + campaign.id + scope(cid),
    mapped = !!campaign.account_id && !!campaign.external_id;
  const q = useQuery({
    queryKey: [
      "operations",
      "adReporting",
      user,
      path,
      campaign.platform,
      campaign.account_id,
      campaign.external_id,
    ],
    enabled: open && mapped,
    queryFn: async () => (await api(path)) as History,
    retry: false,
  });
  const data = q.data;
  return (
    <div className="adReview">
      <button
        className="light"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <ChartColumn />
        Provider reports
      </button>
      {open &&
        (!mapped ? (
          <p>
            Select Meta Ads or Google Ads and save both numeric IDs in the
            campaign form.
          </p>
        ) : q.isError ? (
          <button onClick={() => q.refetch()}>Retry reports</button>
        ) : !data ? (
          <p className="skeleton">Loading reports…</p>
        ) : (
          <>
            <p>
              {campaign.platform} · Account {campaign.account_id} · Campaign{" "}
              {campaign.external_id}
            </p>
            <p>
              Each report covers up to 90 days in the ad account’s time zone.
              Reports are kept separately from lifetime campaign totals.
            </p>
            {data.blocked ? (
              <p>{data.blocked}</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (
                    !confirm(
                      "Request a read-only report from " +
                        campaign.platform +
                        " for " +
                        f.get("start") +
                        " through " +
                        f.get("end") +
                        "? This uses provider API quota.",
                    )
                  )
                    return;
                  void run(async () => {
                    const r = (await api("ads/reports", {
                      campaign: campaign.id,
                      centre: cid,
                      start: f.get("start"),
                      end: f.get("end"),
                      confirm: true,
                    })) as { error: string | null };
                    return r.error
                      ? "Report failed · " + r.error
                      : "Report imported";
                  });
                }}
              >
                <label>
                  From
                  <input type="date" name="start" required />
                </label>
                <label>
                  Through
                  <input type="date" name="end" required />
                </label>
                <button disabled={busy}>
                  {busy ? "Requesting…" : "Request report"}
                </button>
              </form>
            )}
            {result}
            {!data.items.length ? (
              <p>No reports for this mapping yet.</p>
            ) : (
              <div
                className="performanceTable"
                role="region"
                aria-label="Latest 30 provider requests"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      {[
                        "Period",
                        "Requested",
                        "Spend",
                        "Impressions",
                        "Clicks",
                        "CTR",
                        "Cost per click",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.starts} – {r.ends}
                        </td>
                        <td>{new Date(r.created).toLocaleString()}</td>
                        {r.error ? (
                          <td colSpan={5}>{r.error}</td>
                        ) : (
                          <>
                            <td>
                              {r.currency} {r.spend}
                            </td>
                            <td>{r.impressions.toLocaleString()}</td>
                            <td>{r.clicks.toLocaleString()}</td>
                            <td>
                              {r.impressions
                                ? ((100 * r.clicks) / r.impressions).toFixed(
                                    2,
                                  ) + "%"
                                : "—"}
                            </td>
                            <td>
                              {r.clicks
                                ? r.currency +
                                  " " +
                                  (Number(r.spend) / r.clicks).toFixed(2)
                                : "—"}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ))}
    </div>
  );
}
