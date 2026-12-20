"use client";
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { SearchSelect, countries, friendly } from "../onboarding/options";
import { zoneOptions, suggested } from "../onboarding/controls";
import { Public } from "../marketing";
import { Panel, Field, Feedback, Progress } from "../ui";
const scheduler = process.env.NEXT_PUBLIC_DEMO_BOOKING_URL;
export default function Page() {
  const [zone, choose] = useState(""),
    [country, selectCountry] = useState("");
  const [step, set] = useState(0),
    [data, store] = useState<Record<string, string>>({}),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  return (
    <Public>
      <div className="journey-grid">
        <div className="guide">
          <CalendarDays />
          <h3>CareScale demo</h3>
          <p>30-minute product walkthrough</p>Explore the parent CRM, local
          campaigns and follow-ups. Please leave out parent and child details.
          {scheduler && (
            <p>
              <a
                className="cta"
                href={scheduler}
                target="_blank"
                rel="noreferrer"
              >
                Open live scheduler ↗
              </a>
            </p>
          )}
        </div>
        <Panel>
          <Progress step={step + 1} total={4} />
          <h1>
            {
              [
                "Book a personalised demo",
                "Choose a time",
                "Review your demo request",
                "Demo request received",
              ][step]
            }
          </h1>
          {step < 3 && (
            <p>
              Request a preferred time. A reservation requires separate
              confirmation.
            </p>
          )}
          {step >= 2 && (
            <div className="guide">
              {data.name} · {data.email}
              <br />
              {data.business} · {data.role} · {data.size}
              <br />
              {data.preferred.replace("T", " ")} ({friendly("zone", data.zone)})
              <p>{data.notes}</p>
            </div>
          )}
          {step === 3 ? (
            <p>
              Your request has been saved for review. Please wait for
              confirmation before adding it to your calendar.
            </p>
          ) : (
            <form
              key={step}
              onSubmit={async (e) => {
                e.preventDefault();
                warn("");
                const fields = Object.fromEntries(
                  new FormData(e.currentTarget),
                ) as Record<string, string>;
                const updated = {
                  ...data,
                  ...fields,
                  id: data.id || crypto.randomUUID(),
                };
                store(updated);
                if (step < 2) return set(step + 1);
                lock(true);
                try {
                  const res = await fetch("/api/v1/demo-requests", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...updated, consent: true }),
                  });
                  if (!res.ok) {
                    const msg = (await res.json()).detail;
                    throw Error(
                      typeof msg === "string"
                        ? msg
                        : "Check your details and time zone.",
                    );
                  }
                  set(3);
                } catch (err) {
                  warn(err instanceof Error ? err.message : "Please retry");
                } finally {
                  lock(false);
                }
              }}
            >
              {!step ? (
                <>
                  <label>
                    I am a
                    <select name="role" defaultValue={data.role}>
                      <option>Childcare owner or manager</option>
                      <option>Agency</option>
                      <option>Other</option>
                    </select>
                  </label>
                  {Object.entries({
                    name: "Full name",
                    email: "Work email",
                    business: "Business name",
                  }).map(([key, label]) => (
                    <Field
                      key={key}
                      name={key}
                      label={label}
                      required
                      type={key === "email" ? "email" : "text"}
                      defaultValue={data[key]}
                      maxLength={150}
                    />
                  ))}
                  <label>
                    Business or client size
                    <select required name="size" defaultValue={data.size}>
                      <option>1</option>
                      <option>2–5</option>
                      <option>6–20</option>
                      <option>21+</option>
                    </select>
                  </label>
                  <label>
                    What would you like to discuss? (optional)
                    <textarea
                      name="notes"
                      maxLength={600}
                      defaultValue={data.notes}
                    />
                  </label>
                </>
              ) : step === 1 ? (
                <>
                  <Field
                    name="preferred"
                    label="Preferred date and time"
                    type="datetime-local"
                    required
                    defaultValue={data.preferred}
                  />
                  <SearchSelect
                    label="Country for time zone"
                    options={countries}
                    value={country}
                    optional
                    select={(code) => {
                      selectCountry(code);
                      choose(suggested(code).zone);
                    }}
                  />
                  <SearchSelect
                    label="Time zone"
                    options={zoneOptions(country)}
                    value={
                      zone ||
                      data.zone ||
                      Intl.DateTimeFormat().resolvedOptions().timeZone
                    }
                    select={choose}
                  />
                  <input
                    type="hidden"
                    name="zone"
                    value={
                      zone ||
                      data.zone ||
                      Intl.DateTimeFormat().resolvedOptions().timeZone
                    }
                  />
                </>
              ) : (
                <label className="check">
                  <input type="checkbox" required />I agree to be contacted
                  about this demo.
                </label>
              )}
              <Feedback error={error} />
              <button disabled={busy}>
                {busy
                  ? "Saving…"
                  : ["Choose a time", "Review request", "Confirm demo request"][
                      step
                    ]}
              </button>
              {step > 0 && (
                <button
                  type="button"
                  className="alt"
                  disabled={busy}
                  onClick={() => {
                    warn("");
                    set(step - 1);
                  }}
                >
                  Back
                </button>
              )}
            </form>
          )}
        </Panel>
      </div>
    </Public>
  );
}
