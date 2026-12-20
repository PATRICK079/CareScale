import { LocationContext } from "./locations";
import { useContext } from "react";
import { useState, type FormEvent } from "react";
import { Download, Paperclip, UserPlus } from "lucide-react";
import type { Data, Task } from "./workspace";
export type Member = {
  id: string;
  centre: string;
  role: string;
  name: string;
  disabled: boolean;
};
export type TeamData = {
  members: Member[];
  pending: {
    id: string;
    email: string;
    role: string;
    centre: string;
    expires: string;
  }[];
};
export type DocumentRow = {
  id: string;
  filename: string;
  uploader: string;
  task: string | null;
  centre: string;
  size: number;
  created: string;
};
type Save = (
  e: FormEvent<HTMLFormElement>,
  path: string,
  extra?: object,
) => void;
type Props = { d: Data; cid: string; save: Save; busy: boolean };
export function Team({
  d,
  cid,
  save,
  busy,
  invite,
}: Props & { invite: () => void }) {
  const [search, find] = useState("");
  const admin = d.role === "admin";
  const label = (id: string) => d.centres.find((c) => c.id === id)?.name;
  const members = d.team.members.filter(
    (m) =>
      (!cid || m.centre === cid) &&
      [m.name, m.role, label(m.centre)]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const pending = d.team.pending.filter((i) => !cid || i.centre === cid);
  return (
    <>
      <section>
        <header>
          <h2>Workspace members</h2>
          <input
            placeholder="Search team"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <button disabled={!d.centres.length} onClick={invite}>
            <UserPlus />
            Invite member
          </button>
        </header>
        <div className="overflow-auto">
          <table>
            <thead>
              <tr>
                {["Member", "Workspace", "Role", "Status", "Access"].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.name}</strong>
                  </td>
                  <td>{label(m.centre)}</td>
                  <td>{m.role === "agent" ? "Agency staff" : m.role}</td>
                  <td>
                    <small className={m.disabled ? "late" : "v3-pill"}>
                      {m.disabled ? "Suspended" : "Active"}
                    </small>
                  </td>
                  <td>
                    {(admin || m.role === "staff") && m.id !== d.user_id && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (
                            confirm(
                              (m.disabled ? "Restore" : "Suspend") +
                                " access for " +
                                m.name +
                                "?",
                            )
                          )
                            save(e, "team/" + m.id + "/access", {
                              disabled: !m.disabled,
                            });
                        }}
                      >
                        <button className="light" disabled={busy}>
                          {m.disabled ? "Restore access" : "Suspend"}
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!members.length && <p>No matching members.</p>}
      </section>
      <section>
        <h2>Pending invitations</h2>
        {pending.map((i) => (
          <div className="op-row" key={i.id}>
            <div>
              {i.email} · {i.role}
              <p>
                {label(i.centre)} · Expires{" "}
                {new Date(i.expires).toLocaleString()}
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (confirm("Revoke this invitation?"))
                  save(e, "team/" + i.id + "/revoke");
              }}
            >
              <button className="light" disabled={busy}>
                Revoke
              </button>
            </form>
          </div>
        ))}
        {!pending.length && <p>No pending invitations.</p>}
      </section>
    </>
  );
}

export function WorkForm({
  d,
  cid,
  save,
  busy,
  task,
  onboarding,
}: Props & { task?: Task; onboarding: boolean }) {
  const [centre, choose] = useState(task?.centre || cid || d.centres[0]?.id);
  return (
    <form
      onSubmit={(e) => {
        const f = new FormData(e.currentTarget);
        save(e, "work", {
          id: task?.id,
          centre,
          assignee: f.get("assignee") || null,
          onboarding: f.has("onboarding"),
        });
      }}
    >
      <label>
        Centre
        <select
          required
          value={centre}
          disabled={!!task}
          onChange={(e) => choose(e.target.value)}
        >
          {d.centres.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Task title
        <input required name="title" defaultValue={task?.title} />
      </label>
      <textarea
        name="instructions"
        placeholder="Instructions and required evidence"
        maxLength={3000}
        defaultValue={task?.instructions}
      />
      <label>
        Assigned to
        <select
          name="assignee"
          key={centre}
          defaultValue={task?.assignee || ""}
        >
          <option value="">Centre team</option>
          {d.roster
            .filter(
              (m) =>
                m.centre === centre &&
                !m.disabled &&
                ["owner", "staff"].includes(m.role),
            )
            .map((m) => (
              <option value={m.id} key={m.id}>
                {m.name} · {m.role}
              </option>
            ))}
        </select>
      </label>
      <label>
        Category
        <input
          name="category"
          required
          defaultValue={
            task?.category || (onboarding ? "Onboarding" : "General")
          }
        />
      </label>
      <label>
        Due date
        <input type="date" required name="due" defaultValue={task?.due} />
      </label>
      <label>
        Priority
        <select name="priority" defaultValue={task?.priority}>
          {["Normal", "High", "Urgent"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label>
        Repeat
        <select name="cadence" defaultValue={task?.cadence}>
          {["Once", "Weekly", "Monthly"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <p>
        Repeating tasks renew after approval, based on the previous due date.
      </p>
      <label>
        <input
          type="checkbox"
          name="onboarding"
          defaultChecked={task?.onboarding ?? onboarding}
        />
        Include in onboarding
      </label>
      <button disabled={busy || !centre}>Save task</button>
    </form>
  );
}
type Transfer = {
  token: () => Promise<string | null>;
  refresh: () => Promise<void>;
};
export function Upload({
  d,
  cid,
  task,
  token,
  refresh,
}: { d: Data; cid: string; task?: Task } & Transfer) {
  const location = useContext(LocationContext);
  const [status, show] = useState(""),
    [busy, lock] = useState(false);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form),
      file = fields.get("file") as File;
    if (file.size > 16 * 1024 * 1024 || !file.size) {
      show("Choose a nonempty file up to 16 MiB.");
      return;
    }
    lock(true);
    show("");
    try {
      const params = new URLSearchParams({ filename: file.name });
      if (task) params.set("task", task.id);
      const r = await fetch(
        "/api/v1/documents/" +
          (task?.centre || fields.get("centre")) +
          "?" +
          params,
        {
          method: "POST",
          headers: {
            ...(location ? { "X-CareScale-Location": location } : {}),
            Authorization: "Bearer " + (await token()),
            "Content-Type": "application/octet-stream",
          },
          body: file,
        },
      );
      if (!r.ok) {
        const error = await r.json();
        throw Error(
          typeof error.detail === "string"
            ? error.detail
            : "Check file name and type.",
        );
      }
      form.reset();
      await refresh();
      show("Upload complete");
    } catch (e) {
      show(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <form onSubmit={send} className="uploader">
      {!task && (
        <label>
          Centre
          <select name="centre" required defaultValue={cid}>
            {d.centres
              .filter((c) => !cid || cid === c.id)
              .map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        {task ? "File evidence" : "File"}
        <input
          type="file"
          name="file"
          required
          accept=".pdf,.jpg,.jpeg,.png,.mp4"
        />
      </label>
      <p>
        PDF, JPEG, PNG or MP4 · 16 MiB maximum. Use fictional demo files only.
      </p>
      <button className="light" disabled={busy}>
        <Paperclip />
        {busy
          ? "Uploading…"
          : task
            ? "Submit file for review"
            : "Upload document"}
      </button>
      {status && <p role="status">{status}</p>}
    </form>
  );
}
export function DownloadFile({
  file,
  token,
}: {
  file: DocumentRow;
  token: Transfer["token"];
}) {
  const location = useContext(LocationContext);
  const [error, warn] = useState("");
  async function download() {
    try {
      warn("");
      const response = await fetch("/api/v1/documents/" + file.id, {
        headers: {
          ...(location ? { "X-CareScale-Location": location } : {}),
          Authorization: "Bearer " + (await token()),
        },
      });
      if (!response.ok) throw Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = file.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    } catch {
      warn("Download unavailable. Check your access.");
    }
  }
  return (
    <>
      <button type="button" className="light" onClick={download}>
        <Download />
        {file.filename}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Documents({
  d,
  cid,
  token,
  refresh,
}: { d: Data; cid: string } & Transfer) {
  const [search, find] = useState("");
  const files = d.documents.filter(
    (f) =>
      (!cid || cid === f.centre) &&
      f.filename.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <section>
        <h2>Share a centre file</h2>
        <Upload d={d} cid={cid} token={token} refresh={refresh} />
      </section>
      <section>
        <header>
          <h2>Files and task evidence</h2>
          <input
            value={search}
            placeholder="Search files"
            onChange={(e) => find(e.target.value)}
          />
        </header>
        <div className="overflow-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Document",
                  "Centre",
                  "Category / task",
                  "Size",
                  "Uploaded by",
                  "Uploaded",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td>
                    <DownloadFile file={f} token={token} />
                  </td>
                  <td>{d.centres.find((c) => c.id === f.centre)?.name}</td>
                  <td>
                    {d.tasks.find((t) => t.id === f.task)?.title ||
                      "Shared document"}
                  </td>
                  <td>{Math.ceil(f.size / 1024)} KB</td>
                  <td>
                    {f.uploader === d.user_id
                      ? "You"
                      : d.roster.find((m) => m.id === f.uploader)?.name ||
                        "Workspace member"}
                  </td>
                  <td>{new Date(f.created).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!files.length && <p>No matching files.</p>}
      </section>
    </>
  );
}
export function Join() {
  const [msg, show] = useState("");
  async function accept(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      const r = await fetch("/api/v1/auth/demo-join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      if (!r.ok) throw Error();
      show(
        "Save your personal sign-in code and use it above · " +
          (await r.json()).code,
      );
    } catch {
      show("Check your email and invitation code.");
    }
  }
  return (
    <details>
      <summary>Accept a demo invitation</summary>
      <form onSubmit={accept}>
        <input name="name" required placeholder="Display name" />
        <input name="email" type="email" required placeholder="Invited email" />
        <input name="code" required placeholder="Invitation code" />
        <button>Join team</button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </details>
  );
}
