"use client";
import { useAuth } from "@clerk/nextjs";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Public } from "../marketing";
import { Panel, Progress, Feedback, Field } from "../ui";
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
      {demo ? <Wizard initial={{ step: 1, draft: {} }} /> : <Verified />}
    </Public>
  );
}
function Verified() {
  const { userId } = useAuth();
  return <VerifiedAccount key={userId} />;
}
function VerifiedAccount() {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  const [state, set] = useState<State>(),
    [error, warn] = useState("");
  useEffect(() => {
    let current = true;
    if (isSignedIn)
      request(getToken)
        .then((d) => {
          if (current) set(d);
        })
        .catch((e) => {
          if (current) warn(e.message);
        });
    return () => {
      current = false;
    };
  }, [getToken, isSignedIn, userId]);
  if (isLoaded && !isSignedIn)
    return (
      <Link className="cta" href="/sign-in">
        Sign in to continue
      </Link>
    );
  if (error) return <Feedback error={error} />;
  if (!state) return <p>Loading profile…</p>;
  if (state.existing)
    return (
      <Link className="cta" href="/">
        Open existing workspace
      </Link>
    );
  return <Wizard key={userId} initial={state} token={getToken} />;
}
const titles = [
  "Workspace type",
  "Business profile",
  "Growth goals",
  "Connections",
  "Review",
];
const defaults: Record<string, string[]> = {
  US: ["USD", "America/New_York"],
  CA: ["CAD", "America/Toronto"],
  GB: ["GBP", "Europe/London"],
  AU: ["AUD", "Australia/Sydney"],
  NG: ["NGN", "Africa/Lagos"],
};
function Wizard({ initial, token }: { initial: State; token?: Token }) {
  const [step, go] = useState(initial.step),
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
      maxLength={150}
    />
  );
  async function advance(to: number) {
    warn("");
    lock(true);
    try {
      if (to === 4 && care && Number(v.enrolled) > Number(v.capacity || 0))
        throw Error("Enter a capacity at least as large as current enrolment.");
      const draft = { ...v };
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
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to save. Retry.");
    } finally {
      lock(false);
    }
  }
  return (
    <div className="journey-grid">
      <div className="steps">
        <h3>Set up CareScale</h3>
        <p>{step < 6 ? "Step " + step + " of 5" : "Preview complete"}</p>
        {titles.map((t, i) => (
          <button
            key={t}
            className="alt"
            aria-current={step === i + 1 ? "step" : undefined}
            disabled={busy || i + 1 >= step}
            onClick={() => advance(i + 1)}
          >
            {i + 1} · {t}
          </button>
        ))}
        <p>
          {demo
            ? "Local preview only. Use fictional details. No account will be created."
            : "Progress saves when you change steps."}
        </p>
      </div>
      <Panel>
        <Progress step={Math.min(step, 5)} total={5} />
        <h1>
          {
            [
              "How will you use CareScale?",
              "Set up your " + kind + " profile",
              "What are your growth goals?",
              "Connect your existing tools",
              "Review your workspace",
              "Setup preview complete",
            ][step - 1]
          }
        </h1>
        <form
          key={step}
          onSubmit={(e) => {
            e.preventDefault();
            advance(step + 1);
          }}
        >
          {step === 1 &&
            ["care", "agency"].map((r) => (
              <label className="check guide" key={r}>
                <input
                  type="radio"
                  name="role"
                  required
                  checked={v.role === r}
                  onChange={() => change("role", r)}
                />
                {r === "care"
                  ? "I own or manage childcare"
                  : "I run a marketing agency"}
              </label>
            ))}
          {step === 2 && (
            <>
              {field("contact", "Full name", true)}
              {field("name", "Business name", true)}
              {field("email", "Business email", true, "email")}
              <Field
                label="Country code"
                placeholder="US"
                required
                pattern="[A-Z]{2}"
                value={v.country || ""}
                onChange={(e) => {
                  const country = e.target.value.toUpperCase(),
                    [currency, zone] = defaults[country] || ["", ""];
                  set({
                    ...v,
                    country,
                    currency,
                    zone,
                    units: country === "US" ? "mi" : "km",
                  });
                }}
              />
              {field(
                "street",
                care
                  ? "Physical childcare address"
                  : "Office address (optional)",
                care,
              )}
              {field("city", "City", care)}
              {field(
                "region",
                "State or region",
                care && ["US", "AU", "CA"].includes(v.country),
              )}
              {field(
                "postal",
                "Postal code",
                care && ["US", "AU", "CA", "GB"].includes(v.country),
              )}
              {field("zone", "IANA time zone", true)}
              {field("currency", "Currency code", true)}
              <label>
                Distance units
                <select
                  value={v.units || "km"}
                  onChange={(e) => change("units", e.target.value)}
                >
                  <option value="km">Kilometres</option>
                  <option value="mi">Miles</option>
                </select>
              </label>
              {field("phone", "International phone (optional)", false, "tel")}
              {field("website", "Website (optional)", false, "url")}
            </>
          )}
          {step === 3 && (
            <>
              <p>Optional · You can skip these questions.</p>
              {care ? (
                <>
                  {field("capacity", "Capacity", false, "number")}
                  {field("enrolled", "Current enrolments", false, "number")}
                  {field("program", "Age programme")}
                </>
              ) : (
                field("clients", "Current clients", false, "number")
              )}
              {field("priority", "Primary growth priority")}
            </>
          )}
          {step === 4 && (
            <>
              <p>
                Optional connections can be configured after setup where
                available.
              </p>
              {[
                "Meta Ads reporting",
                "Google Ads reporting",
                "Lead webhooks",
              ].map((t) => (
                <div className="guide" key={t}>
                  {t} ·{" "}
                  {care
                    ? "Unavailable during setup"
                    : "Configure later in Integrations"}
                </div>
              ))}
            </>
          )}
          {step === 5 && (
            <>
              <p>
                {care
                  ? "Your centre address supports local campaign planning. Address verification is pending."
                  : "Parent campaigns use the authorised childcare client address, never your office."}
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
                      <dt className="capitalize">{key}</dt>
                      <dd className="break-all">{value}</dd>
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
          {step < 6 ? (
            <button disabled={busy || !v.role}>
              {busy
                ? "Saving…"
                : step === 5
                  ? demo
                    ? "Finish preview"
                    : "Create workspace"
                  : step === 4
                    ? "Continue without connecting"
                    : "Continue"}
            </button>
          ) : (
            <Link href={care ? "/owner" : "/#access"}>
              Explore the existing demo →
            </Link>
          )}
          {step > 1 && (
            <button
              disabled={busy}
              type="button"
              className="alt"
              onClick={() => advance(step - 1)}
            >
              Back
            </button>
          )}
        </form>
      </Panel>
    </div>
  );
}
