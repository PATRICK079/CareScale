import { Branding, Csv } from "./insights";
import { Memberships } from "./memberships";
import { categories } from "./navigation";
import type { Data } from "./workspace";
import type { FormEvent } from "react";
import { Lock, ExternalLink } from "lucide-react";
import { UserButton } from "@clerk/nextjs";
export function Pages({
  d,
  view,
  selected,
  save,
  busy,
  navigate,
}: {
  d: Data;
  view: string;
  selected: string;
  save: (e: FormEvent<HTMLFormElement>, route: string, extra?: object) => void;
  busy: boolean;
  navigate: (v: string, c?: string) => void;
}) {
  const me = d.me,
    admin = d.role === "admin";
  const centres = d.centres.filter((c) => !selected || c.id === selected);
  if (view === "Analytics")
    return (
      <section>
        <h2>Facility occupancy</h2>
        {centres.map((c) => (
          <article key={c.id}>
            {c.name} · {c.enrolled} of {c.capacity} places{" "}
            <progress value={c.enrolled} max={c.capacity} />{" "}
            {Math.round((100 * c.enrolled) / c.capacity)}%
          </article>
        ))}
        {!centres.length && <p>Add a centre to see occupancy.</p>}
      </section>
    );
  if (view === "Reports")
    return me.reports ? (
      <section>
        <header>
          <h2>Task accountability</h2>
          <Csv
            rows={d.reports
              .filter((r) => !selected || r.id === selected)
              .map((r) => [
                r.name,
                r.total,
                r.completed,
                r.awaiting,
                r.overdue,
              ])}
            headers={[
              "Centre",
              "Total",
              "Completed",
              "Awaiting review",
              "Overdue",
            ]}
            filename="task-accountability"
          />
        </header>
        <p>All tasks · Current status</p>
        <div className="overflow-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Centre",
                  "Total",
                  "Completed",
                  "Awaiting review",
                  "Overdue",
                ].map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.reports
                .filter((r) => !selected || selected === r.id)
                .map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.total}</td>
                    <td>{r.completed}</td>
                    <td>{r.awaiting}</td>
                    <td>{r.overdue}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>{" "}
        {!d.reports.length && <p>No centres to report on yet.</p>}
      </section>
    ) : (
      <section>
        <Lock />
        <h2>Reports are locked</h2>
        <p>
          Your {centres[0]?.tier} membership does not include reports. Ask your
          agency about a plan with reporting access.
        </p>
        {me.upgrade && <a href={me.upgrade}>Upgrade on Skool ↗</a>}
      </section>
    );
  if (view === "Membership")
    return <Memberships d={d} selected={selected} busy={busy} save={save} />;
  if (view === "Settings")
    return (
      <>
        {admin && <Branding d={d} save={save} busy={busy} />}
        <section>
          {admin ? (
            <form
              onSubmit={(e) => {
                const f = new FormData(e.currentTarget);
                save(e, "settings", {
                  community: f.get("community") || null,
                  upgrade: f.get("upgrade") || null,
                });
              }}
            >
              <h2>{d.agency}</h2>
              <label>
                Skool community
                <input
                  type="url"
                  name="community"
                  defaultValue={me.community || ""}
                />
              </label>
              <label>
                Skool membership page
                <input
                  type="url"
                  name="upgrade"
                  defaultValue={me.upgrade || ""}
                />
              </label>
              <p>Manage plan features in Memberships → Plans.</p>
              <button disabled={busy}>Save agency settings</button>
            </form>
          ) : (
            <>
              <h2>{centres[0]?.name}</h2>
              <p>Owner · {centres[0]?.owner_name}</p>
              <p>Capacity · {centres[0]?.capacity}</p>
              {!d.business?.independent && (
                <p>Contact {d.agency} to update your plan.</p>
              )}
            </>
          )}
        </section>
      </>
    );
  if (view === "Skool Community")
    return (
      <section>
        {me.community ? (
          <a href={me.community}>
            Open Skool Community <ExternalLink />
          </a>
        ) : (
          <p>The agency hasn’t connected its Skool community yet.</p>
        )}
      </section>
    );
  if (view === "Help & Support")
    return (
      <div className="v3-split">
        <section>
          <h2>Workspace guide</h2>
          <p>
            Press Ctrl or ⌘ and K to find a centre or task. Open the bell to
            review updates and jump to the related record.
          </p>
          <button
            className="light"
            onClick={() => navigate("Overview", selected)}
          >
            Go to overview
          </button>
        </section>
        <section>
          <h2>Growth action plans</h2>
          <p>
            {admin
              ? "Create reusable checklists with Manage templates. Assign a plan to centres, then open the review queue on Overview."
              : "Open a task to read its history. Submit written evidence or a secure link for agency review. Never share passwords."}
          </p>
          <button
            className="light"
            onClick={() => navigate("Activity", selected)}
          >
            View task activity
          </button>
        </section>
      </div>
    );
  if (view === "Security")
    return (
      <section>
        <h2>Account security</h2>
        {process.env.NEXT_PUBLIC_DEMO === "1" ? (
          <p>
            This is a local demonstration with shared test access. Use only
            fictional data. Sign out before leaving this device.
          </p>
        ) : (
          <UserButton />
        )}
      </section>
    );
  if (
    [
      "Account Settings",
      "My Profile",
      "Appearance",
      "Notification Preferences",
    ].includes(view)
  )
    return (
      <section>
        <form
          onSubmit={(e) => {
            const f = new FormData(e.currentTarget);
            save(e, "me", {
              muted: categories.filter((c) => !f.getAll("enabled").includes(c)),
              email: f.has("email"),
            });
          }}
        >
          <label>
            Display name
            <input name="name" required defaultValue={me.name} />
          </label>
          <label>
            Appearance
            <select name="appearance" defaultValue={me.appearance}>
              {["system", "light", "dark"].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <h2>Notification preferences</h2>
          <p>Choose which new updates appear in your inbox.</p>
          {categories.map((c) => (
            <label key={c}>
              <input
                type="checkbox"
                name="enabled"
                value={c}
                defaultChecked={!me.muted.includes(c)}
              />
              {c}
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              name="email"
              disabled={!me.mail_available}
              defaultChecked={me.email}
            />
            Email alerts{" "}
            {!me.mail_available && "· Unavailable until configured"}
          </label>
          <button disabled={busy}>Save preferences</button>
        </form>
      </section>
    );
  return null;
}
