"use client";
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
          <svg className="hills" aria-hidden="true" viewBox="0 0 460 130">
            <circle cx="330" cy="54" r="38" fill="#f6bc5a" />
            <path
              d="M0 125Q85 0 226 88T460 89V130H0Z"
              fill="currentColor"
              opacity=".16"
            />
            <path
              d="M130 130Q330 24 460 87V130Z"
              fill="currentColor"
              opacity=".32"
            />
            <path d="M92 107V53L133 23L174 53V107Z" fill="#fffdf5" />
            <path
              d="M86 55L133 17L180 55"
              stroke="#d5734d"
              strokeWidth="11"
              strokeLinecap="round"
              fill="none"
            />
            <rect
              x="122"
              y="68"
              width="22"
              height="39"
              fill="currentColor"
              rx="6"
            />
            {[48, 210, 403].map((x, i) => (
              <g key={x} transform={"translate(" + x + " " + i * 5 + ")"}>
                <path d="M0 108V55" stroke="currentColor" strokeWidth="5" />
                <ellipse
                  cy="50"
                  rx={18 + i * 2}
                  ry={29 + i * 2}
                  fill="currentColor"
                />
              </g>
            ))}
          </svg>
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
                  {c.phone && (
                    <label>
                      Phone number (optional)
                      <input
                        type="tel"
                        autoComplete="tel"
                        name="phone"
                        maxLength={25}
                      />
                    </label>
                  )}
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
