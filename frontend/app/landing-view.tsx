"use client";
import { LeadBands, Phone } from "./onboarding/controls";
import { useState, type FormEvent } from "react";
import { ArrowRight, Check, MapPin, Flower2 } from "lucide-react";

export type PageCopy = {
  headline: string;
  introduction: string;
  location: string;
  highlights: string[];
  programs: string[];
  theme: string;
  button: string;
  thanks: string;
  phone: boolean;
  start: boolean;
};
export type PageData = { name: string; content: PageCopy; version: number };
export function LandingView({
  name,
  content: c,
  send,
}: {
  name: string;
  content: PageCopy;
  send?: (form: FormData) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, warn] = useState(""),
    [done, finish] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!send || busy) return;
    setBusy(true);
    warn("");
    try {
      await send(new FormData(e.currentTarget));
      finish(true);
    } catch (err) {
      warn((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={"familyPage " + c.theme + (send ? " livePage" : "")}>
      <div className="familyContent">
        <div className="familyIntro">
          <strong>
            <Flower2 />
            {name}
          </strong>
          <h1>{c.headline}</h1>
          <div className="location">
            <MapPin />
            {c.location}
          </div>
          <p>{c.introduction}</p>
          <ul>
            {c.highlights.map((v, i) => (
              <li key={i}>
                <Check />
                {v}
              </li>
            ))}
          </ul>
          {c.programs.length > 0 && (
            <div className="v3-programs">
              <h2>Programmes</h2>
              {c.programs.map((name, i) => (
                <span key={i}>{name}</span>
              ))}
            </div>
          )}
        </div>
        <div className="familyForm">
          {done ? (
            <div role="status">
              <Check />
              <h2>Inquiry received</h2>
              <p>{c.thanks}</p>
            </div>
          ) : (
            <>
              <h2>Tell us about your needs</h2>
              <p>
                Use a parent or guardian’s details. Please leave out children’s
                names and medical information.
              </p>
              <form onSubmit={submit}>
                <fieldset disabled={!send || busy}>
                  <label>
                    Your name
                    <input
                      name="name"
                      required
                      maxLength={150}
                      autoComplete="name"
                    />
                  </label>
                  <label>
                    Email address
                    <input
                      type="email"
                      name="email"
                      required
                      maxLength={254}
                      autoComplete="email"
                    />
                  </label>
                  {c.phone && <Phone label="Phone number" />}
                  <LeadBands />
                  {c.programs.length > 0 && (
                    <label>
                      Program
                      <select name="program">
                        <option value="">Still deciding</option>
                        {c.programs.map((v, i) => (
                          <option key={i}>{v}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {c.start && (
                    <label>
                      Preferred start date (optional)
                      <input name="desired" type="date" />
                    </label>
                  )}
                  <input
                    type="text"
                    name="website"
                    hidden
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                  />
                  <label className="permission">
                    <input type="checkbox" name="contact" required />I agree
                    that {name} may contact me about this inquiry.
                  </label>
                  {error && <p role="alert">{error}</p>}
                  <button type="submit">
                    {busy ? "Sending…" : c.button}
                    <ArrowRight />
                  </button>
                </fieldset>
              </form>
              {!send && <small>Preview only · Submissions disabled</small>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
