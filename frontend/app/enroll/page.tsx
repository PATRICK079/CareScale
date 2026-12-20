"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { GraduationCap, LockKeyhole } from "lucide-react";
import { Programmes } from "../onboarding/controls";
type Application = {
  centre: string;
  state: string;
  version: number;
  feedback: string | null;
  expires: string;
  answers: Record<string, string>;
};
const steps: Record<string, string> = {
  Invited:
    "Start your application. You can save it and return using your invitation.",
  Draft: "Your draft is saved. Complete every field before submitting.",
  Submitted:
    "The centre has your application. Return with this link to check for updates.",
  "Changes requested":
    "The centre needs a few updates. Review the feedback and resubmit.",
  Approved:
    "Your application is approved. The centre still needs to confirm a place.",
  Enrolled:
    "Your place is confirmed. Contact the centre directly if your plans change.",
};
const fields = [
  ["guardian", "Parent or guardian name"],
  ["relationship", "Relationship to child"],
  ["child", "Child’s preferred first name"],
  ["age_group", "Age group"],
  ["program", "Requested program"],
  ["schedule", "Preferred days and hours"],
  ["start", "Preferred start date"],
];
function AgeGroup({ initial }: { initial: string }) {
  const [value, set] = useState(initial);
  return (
    <Programmes
      name="age_group"
      label="Age group"
      optional={false}
      value={value}
      change={set}
    />
  );
}
async function request(token: string, body: object) {
  const res = await fetch("/api/v1/parent-portal", {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, token }),
  });
  const result = await res.json();
  if (!res.ok)
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Unable to load your application.",
    );
  return result as Application;
}
export default function Portal() {
  const token = useRef(""),
    [record, set] = useState<Application>(),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [saved, tell] = useState("");
  useEffect(() => {
    let live = true;
    const read = () => {
      token.current = window.location.hash.slice(1);
      const current = token.current;
      set(undefined);
      warn("");
      tell("");
      if (!/^[A-Za-z0-9_-]{43}$/.test(current)) {
        warn("Open the full invitation link supplied by your centre.");
        return;
      }
      request(current, { action: "View" })
        .then((r) => {
          if (live && token.current === current) set(r);
        })
        .catch((e) => {
          if (live && token.current === current) warn(e.message);
        });
    };
    read();
    window.addEventListener("hashchange", read);
    return () => {
      live = false;
      window.removeEventListener("hashchange", read);
    };
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!record || busy) return;
    const f = new FormData(e.currentTarget),
      action =
        (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
        "Submit"
          ? "Submit"
          : "Save";
    if (
      action === "Submit" &&
      !confirm(
        "Submit your application for review? Editing will pause until the centre requests changes.",
      )
    )
      return;
    const answers = Object.fromEntries(
      fields.map(([k]) => [k, String(f.get(k) || "").trim() || null]),
    );
    const current = token.current;
    lock(true);
    warn("");
    tell("");
    try {
      const updated = await request(current, {
        action,
        version: record.version,
        confirmed: f.has("confirmed"),
        answers,
      });
      if (current === token.current) {
        set(updated);
        tell(action === "Save" ? "Draft saved" : "Application submitted");
      }
    } catch (e) {
      if (current === token.current) warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (!record)
    return (
      <div className="landingStatus" role="status">
        {error || "Opening your invitation…"}
      </div>
    );
  const editable = ["Invited", "Draft", "Changes requested"].includes(
    record.state,
  );
  return (
    <div className="familyPage livePage Forest enrollmentPortal">
      <div className="familyContent">
        <div className="familyIntro">
          <strong>
            <GraduationCap />
            {record.centre}
          </strong>
          <h1>Enrollment application</h1>
          <span className="v3-pill">{record.state}</span>
          <ol className="v3-track">
            {["Family details", "Centre review", "Decision"].map((stage, i) => (
              <li
                key={stage}
                data-active={
                  i === (editable ? 0 : record.state === "Submitted" ? 1 : 2)
                }
              >
                {stage}
              </li>
            ))}
          </ol>
          <p>{steps[record.state]}</p>
          {record.feedback && (
            <div className="portalFeedback">
              <strong>From the centre</strong>
              <p>{record.feedback}</p>
            </div>
          )}
          <p>
            <LockKeyhole /> Keep your invitation private. Anyone with the link
            can access this application until{" "}
            {new Date(record.expires).toLocaleString()}.
          </p>
          <small>
            Only include the information requested. Leave out medical details,
            identity numbers and financial information.
          </small>
          {process.env.NEXT_PUBLIC_DEMO === "1" && (
            <p>Local demo · Use fictional details only.</p>
          )}
        </div>
        <div className="familyForm">
          <h2>{editable ? "Family details" : "Application details"}</h2>
          {editable ? (
            <form
              key={record.version}
              onSubmit={save}
              onChange={() => tell("")}
            >
              <fieldset disabled={busy}>
                {fields.map(([k, label]) =>
                  k === "age_group" ? (
                    <AgeGroup key={k} initial={record.answers[k] || ""} />
                  ) : (
                    <label key={k}>
                      {label}
                      <input
                        type={k === "start" ? "date" : "text"}
                        required
                        name={k}
                        maxLength={150}
                        defaultValue={record.answers[k] || ""}
                      />
                    </label>
                  ),
                )}
                <label className="permission">
                  <input type="checkbox" required name="confirmed" />I am
                  authorized to apply for this child and confirm these details
                  are accurate.
                </label>
                <button value="Save" formNoValidate>
                  Save draft
                </button>
                <button value="Submit">Submit for review</button>
              </fieldset>
            </form>
          ) : (
            <>
              <dl>
                {fields.map(([k, label]) => (
                  <div key={k}>
                    <dt>{label}</dt>
                    <dd>{record.answers[k]}</dd>
                  </div>
                ))}
              </dl>
              <button onClick={() => location.reload()}>Refresh status</button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {saved && <p role="status">{saved}</p>}
        </div>
      </div>
    </div>
  );
}
