"use client";
import { Choice, workspace, StepHeader, titles } from "./workspace-choice";
import { friendly } from "./options";
import { ProfileFields, Goal, Programmes, prettyPhone } from "./controls";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useUser, useAuth } from "@clerk/nextjs";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Public } from "../marketing";
import { Panel, Feedback, Field } from "../ui";
const demo = process.env.NEXT_PUBLIC_DEMO === "1";
type Values = Record<string, string>;
type State = {
  step: number;
  draft: Values;
  existing?: boolean;
  legal?: string;
  terms?: string;
  privacy?: string;
};
type Token = () => Promise<string | null>;
async function request(token: Token, path = "", data?: State) {
  const res = await fetch("/api/v1/setup" + path, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + (await token()),
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  const json = await res.json();
  if (res.status === 409) {
    window.location.replace("/");
    throw Error("Existing workspace found.");
  }
  if (!res.ok)
    throw Error(
      typeof json.detail === "string"
        ? json.detail
        : "Check your business details.",
    );
  return json;
}
export default function Page() {
  return (
    <Public>
      <Suspense fallback={<p>Loading setup…</p>}>
        <Entry />
      </Suspense>
    </Public>
  );
}
function Entry() {
  const role = workspace(useSearchParams().get("role"));
  return demo ? (
    <Wizard
      key={role}
      initial={{ step: role ? 2 : 1, draft: role ? { role } : {} }}
    />
  ) : (
    <Verified role={role} />
  );
}
function Verified({ role }: { role?: string }) {
  const { userId } = useAuth();
  return <VerifiedAccount key={userId} role={role} />;
}
function VerifiedAccount({ role }: { role?: string }) {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  const { user, isLoaded: userLoaded } = useUser();
  const preference =
    role || workspace(user?.unsafeMetadata?.workspacePreference);
  const [state, set] = useState<State>(),
    [error, warn] = useState("");
  useEffect(() => {
    let current = true;
    if (isSignedIn && userLoaded)
      request(getToken)
        .then(async (d: State) => {
          if (!current) return;
          if (!d.existing && !d.draft.role && preference) {
            const draft = { ...d.draft, role: preference };
            await request(getToken, "", { step: 2, draft });
            d = { ...d, draft, step: 2 };
          }
          if (current) set(d);
        })
        .catch((e) => {
          if (current) warn(e.message);
        });
    return () => {
      current = false;
    };
  }, [getToken, isSignedIn, userId, userLoaded, preference]);
  if (isLoaded && !isSignedIn)
    return (
      <Link className="cta" href={role ? "/sign-in?role=" + role : "/sign-in"}>
        Sign in to continue
      </Link>
    );
  if (error)
    return (
      <>
        <Feedback error={error} />
        <button onClick={() => window.location.reload()}>Retry setup</button>
      </>
    );
  if (!state) return <p>Loading profile…</p>;
  if (state.existing)
    return (
      <Link className="cta" href="/">
        Open existing workspace
      </Link>
    );
  return <Wizard key={userId} initial={state} token={getToken} />;
}
function Wizard({ initial, token }: { initial: State; token?: Token }) {
  const [step, go] = useState(initial.step === 4 ? 2 : initial.step),
    [v, set] = useState<Values>(initial.draft),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const care = v.role === "care",
    kind = care ? "childcare" : "agency";
  const change = (key: string, value: string) =>
    set((prev) => ({ ...prev, [key]: value }));
  const field = (
    key: string,
    label: string,
    required = false,
    type = "text",
  ) => (
    <Field
      name={key}
      label={label}
      type={type}
      required={required}
      value={v[key] || ""}
      onChange={(e) => change(key, e.target.value)}
      min={key === "capacity" ? 1 : 0}
      max={["capacity", "enrolled"].includes(key) ? 100000 : undefined}
      maxLength={150}
    />
  );
  async function advance(to: number, skip = false) {
    warn("");
    lock(true);
    try {
      if (
        step === 3 &&
        to === 5 &&
        !skip &&
        care &&
        Number(v.enrolled) > Number(v.capacity || 0)
      )
        throw Error("Enter a capacity at least as large as current enrolment.");
      if (
        to === 3 &&
        step === 2 &&
        v.phone &&
        !/^\+[1-9][0-9]{6,14}$/.test(v.phone)
      )
        throw Error(
          "Enter your phone number with a country prefix, for example +14165550123.",
        );
      const draft = { ...v };
      if (skip) {
        for (const key of [
          "priority",
          "capacity",
          "enrolled",
          "program",
          "clients",
        ])
          delete draft[key];
        set(draft);
      }
      if (care) delete draft.clients;
      else
        for (const key of ["capacity", "enrolled", "program"])
          delete draft[key];
      if (token) {
        const result = await request(token, to === 6 ? "/complete" : "", {
          step: Math.min(to, 5),
          draft,
        });
        if (to === 6) {
          window.location.replace(
            result.existing ? "/" : "/onboarding/complete",
          );
          return;
        }
      }
      go(to);
      window.scrollTo(0, 0);
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Unable to save. Retry.";
      const key =
        reason.match(/^Check ([a-z_]+)$/)?.[1] ||
        (reason.includes("centre address")
          ? "street"
          : reason.includes("capacity")
            ? "capacity"
            : "");
      if (key) {
        const page = [
          "capacity",
          "enrolled",
          "clients",
          "priority",
          "program",
        ].includes(key)
          ? 3
          : key === "role"
            ? 1
            : key === "legal"
              ? 5
              : 2;
        go(page);
        requestAnimationFrame(() => {
          const field = document.querySelector<HTMLInputElement>(
            '[name="' + key + '"]',
          );
          field?.setAttribute("aria-invalid", "true");
          field?.focus();
        });
      }
      warn(reason);
    } finally {
      lock(false);
    }
  }
  const stage = step === 1 ? 1 : step < 4 ? step + 1 : 5;
  return (
    <div
      className={
        "registration signup-first" +
        (step > 1 && step < 6 ? " setup-wizard" : "")
      }
    >
      {step > 1 && step < 6 && (
        <div className="steps">
          <h3>Set up CareScale</h3>
          <p>Step {stage} of 5</p>
          <ol>
            {titles.map((title, i) => (
              <li
                key={title}
                className="registration-step"
                aria-current={stage === i + 1 ? "step" : undefined}
              >
                <span>{i + 1 < stage && !(demo && i === 1) ? "✓" : i + 1}</span>
                {demo && i === 1 ? "Account (preview)" : title}
              </li>
            ))}
          </ol>
          <p>
            {demo
              ? "Local preview only."
              : "Your draft is saved when you move between steps."}
          </p>
        </div>
      )}
      <Panel>
        <StepHeader step={stage} />
        {demo && (
          <p className="role-hint">
            Local preview · No verification or account creation. Use fictional
            details.
          </p>
        )}
        <h1>
          {
            [
              "How will you use CareScale?",
              "Set up your " + kind + " profile",
              "What are your growth goals?",
              "Set your workspace preferences",
              "Review your workspace",
              "Setup preview complete",
            ][step - 1]
          }
        </h1>
        <form
          key={step}
          onInvalid={(e) => {
            const target = e.target as HTMLInputElement;
            target.setAttribute("aria-invalid", "true");
            warn(
              "Please check the highlighted fields. " +
                target.validationMessage,
            );
          }}
          onInput={(e) => {
            (e.target as HTMLInputElement).removeAttribute("aria-invalid");
            warn("");
          }}
          onSubmit={(e) => {
            e.preventDefault();
            advance(step === 3 ? 5 : step + 1);
          }}
        >
          {step === 1 && (
            <Choice
              value={v.role}
              select={(role) => {
                if (role !== v.role) {
                  const next = { ...v, role, priority: "", legal: "" };
                  for (const key of [
                    "street",
                    "city",
                    "region",
                    "postal",
                    "capacity",
                    "enrolled",
                    "program",
                    "clients",
                  ] as const)
                    delete (next as Values)[key];
                  set(next);
                }
              }}
            />
          )}
          {step === 2 && (
            <div className="profile-fields">
              {field(
                "name",
                care ? "Childcare business name" : "Agency name",
                true,
              )}
              {field("email", "Business email", true, "email")}
              <div className="wide">{field("contact", "Full name", true)}</div>
              <ProfileFields
                v={v}
                set={set}
                mode={care ? "care" : "agency"}
                website={field("website", "Website (optional)", false, "url")}
              />
            </div>
          )}
          {step === 3 && (
            <>
              <p>Optional · You can skip these questions.</p>
              {care ? (
                <>
                  {field("capacity", "Capacity", false, "number")}
                  {field("enrolled", "Current enrolments", false, "number")}
                  <Programmes
                    value={v.program || ""}
                    change={(value) => change("program", value)}
                  />
                </>
              ) : (
                field("clients", "Current clients", false, "number")
              )}
              <Goal
                agency={!care}
                value={v.priority}
                change={(value) => change("priority", value)}
              />
            </>
          )}
          {step === 5 && (
            <>
              <p>
                {care
                  ? "Your centre address supports local campaign planning. Address verification is pending."
                  : "Parent campaigns use the authorised childcare client address, never your office."}
              </p>
              <div className="edit-row">
                {[
                  ["Workspace", 1],
                  ["Profile", 2],
                  ["Goals", 3],
                ].map(([label, i]) => (
                  <button
                    type="button"
                    className="alt"
                    key={label}
                    disabled={busy}
                    onClick={() => advance(Number(i))}
                  >
                    Edit {label}
                  </button>
                ))}
              </div>
              <p>
                By continuing, you confirm that you’re creating{" "}
                {care ? "a childcare business" : "a marketing agency"}{" "}
                workspace. No campaigns will launch and no payment will be
                taken.
              </p>
              <dl>
                {Object.entries(v)
                  .filter(
                    ([key, value]) =>
                      value &&
                      key !== "legal" &&
                      (care
                        ? key !== "clients"
                        : !["capacity", "enrolled", "program"].includes(key)),
                  )
                  .map(([key, value]) => (
                    <div
                      key={key}
                      className="flex flex-wrap justify-between gap-2 border-b py-2"
                    >
                      <dt className="capitalize">
                        {{
                          role: "Workspace",
                          contact: "Full name",
                          zone: "Time zone",
                          units: "Distance units",
                          program: "Age programmes",
                          priority: "Primary growth goal",
                          postal: "Postal code",
                          name: care ? "Centre name" : "Agency name",
                        }[key] || key}
                      </dt>
                      <dd className="break-all">
                        {key === "phone"
                          ? prettyPhone(value)
                          : key === "program"
                            ? value.split(" | ").join(", ")
                            : key === "currency"
                              ? friendly(key, value) + " (" + value + ")"
                              : friendly(key, value)}
                      </dd>
                    </div>
                  ))}
              </dl>
              {!demo && (
                <label className="check">
                  <input
                    type="checkbox"
                    required
                    checked={!!initial.legal && v.legal === initial.legal}
                    onChange={(e) =>
                      change(
                        "legal",
                        e.target.checked ? initial.legal || "" : "",
                      )
                    }
                  />
                  <span>
                    I accept the{" "}
                    <a href={initial.terms} target="_blank" rel="noreferrer">
                      terms
                    </a>{" "}
                    and{" "}
                    <a href={initial.privacy} target="_blank" rel="noreferrer">
                      privacy policy
                    </a>{" "}
                    ({initial.legal})
                  </span>
                </label>
              )}
            </>
          )}
          <Feedback error={error} />
          <div className="wizard-actions">
            {" "}
            {step > 1 && (
              <button
                disabled={busy}
                type="button"
                className="alt"
                onClick={(e) => {
                  const phone =
                    e.currentTarget.form?.querySelector<HTMLInputElement>(
                      'input[type="tel"]',
                    );
                  if (phone && !phone.reportValidity()) return;
                  void advance(step === 5 ? 3 : step - 1);
                }}
              >
                Back
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={busy}
                className="alt"
                onClick={() => advance(5, true)}
              >
                Skip for now
              </button>
            )}
            {step < 6 ? (
              <button disabled={busy || !v.role}>
                {busy
                  ? "Saving…"
                  : step === 5
                    ? demo
                      ? "Finish preview"
                      : "Create workspace"
                    : step === 3
                      ? "Review workspace"
                      : "Continue"}
              </button>
            ) : (
              <Link href={care ? "/owner" : "/#access"}>
                Explore the existing demo →
              </Link>
            )}
          </div>{" "}
        </form>
      </Panel>
    </div>
  );
}
