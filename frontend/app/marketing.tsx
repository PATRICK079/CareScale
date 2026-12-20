import Link from "next/link";
import {
  ArrowRight,
  ChartColumn,
  MapPin,
  Menu,
  CalendarDays,
  UsersRound,
  Workflow,
  Sparkles,
  Check,
} from "lucide-react";
import { Bars, Funnel, Logo, Panel } from "./ui";
import type { ReactNode } from "react";
export const brand = <Logo />;
export function Public({ children }: { children: ReactNode }) {
  const links = (
    <>
      <Link href="/#product">Product</Link>
      <Link href="/solutions">Solutions</Link>
      <Link href="/pricing">Plans</Link>
      <Link href="/sign-in">Sign in</Link>
      <Link href="/book-demo" className="cta alt">
        Book a demo
      </Link>
      <Link href="/sign-up" className="cta">
        Get started
      </Link>
    </>
  );
  return (
    <div className="site">
      <nav>
        <Logo />
        <div>{links}</div>
        <details>
          <summary aria-label="Menu">
            <Menu />
          </summary>
          <div>{links}</div>
        </details>
      </nav>
      {children}
      <footer>
        <Logo />
        <span>Helping childcare businesses grow.</span>
        <Link href="/solutions">Solutions</Link>
        <Link href="/pricing">Plans</Link>
        <Link href="/book-demo">Book a demo</Link>
      </footer>
    </div>
  );
}
const actions = (
  <div className="actions">
    <Link className="cta" href="/sign-up">
      Get started <ArrowRight size={17} />
    </Link>
    <Link className="cta alt" href="/book-demo">
      Book a personalised demo
    </Link>
  </div>
);
function Preview() {
  return (
    <div className="sample">
      <div className="flex justify-between items-center">
        <Logo />
        <span>Illustrative data</span>
      </div>
      <h3>Good morning, Olivia</h3>
      <p>Little Sprouts Academy · This month</p>
      <div className="sample-kpis">
        {["Enquiries", "Tours", "Enrolled"].map((t, i) => (
          <Panel key={t}>
            {t}
            <b>{[128, 36, 18][i]}</b>
          </Panel>
        ))}
      </div>
      <div className="sample-stats">
        <Panel>
          <strong>Enquiry performance</strong>
          <Bars
            series={[
              [23, 33, 27, 40, 36, 44, 33],
              [3, 6, 2, 10, 7, 16, 11],
            ]}
            labels={["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]}
          />
        </Panel>
        <Panel>
          <strong>Enrolment funnel</strong>
          <Funnel
            values={[
              ["Enquiries", 128],
              ["Qualified", 82],
              ["Tours", 36],
              ["Enrolled", 18],
            ]}
          />
        </Panel>
      </div>
      <div className="tip">
        <Sparkles />
        Review AI-assisted replies before sending.
      </div>
    </div>
  );
}
const benefits = [
  [
    MapPin,
    "Attract local families",
    "Plan campaigns around your childcare address.",
  ],
  [
    UsersRound,
    "Organise parent enquiries",
    "Track each family from first contact to enrolment.",
  ],
  [
    CalendarDays,
    "Turn interest into tours",
    "Schedule visits and record outcomes.",
  ],
  [
    Workflow,
    "Keep follow-ups moving",
    "Set reminders and review scheduled messages.",
  ],
  [
    Sparkles,
    "Get AI assistance",
    "Draft replies using approved centre information.",
  ],
  [
    ChartColumn,
    "Understand performance",
    "Compare lead sources, tours and enrolments.",
  ],
] as const;
export function Solutions() {
  return (
    <div className="block-site">
      <h2>Choose your workspace</h2>
      <div className="site-grid two">
        {["Childcare businesses", "Marketing agencies"].map((t, i) => (
          <Panel key={t}>
            {i ? <UsersRound /> : <MapPin />}
            <h3>{t}</h3>
            <ul className="benefit-list">
              {(i
                ? [
                    "Client reporting",
                    "Campaign approvals",
                    "Agency sales pipeline",
                  ]
                : ["Parent enquiries", "Tour scheduling", "Enrolment tracking"]
              ).map((x) => (
                <li key={x}>
                  <Check size={15} />
                  {x}
                </li>
              ))}
            </ul>
            <p>
              {i
                ? "Manage client campaigns and reporting while keeping agency prospects separate."
                : "Manage your team, parent conversations and tours independently or with an agency."}
            </p>
            <Link href={"/sign-up?role=" + (i ? "agency" : "care")}>
              Get started →
            </Link>
          </Panel>
        ))}
      </div>
    </div>
  );
}
export function Plans() {
  return (
    <div className="block-site">
      <h1>Plans for your next stage</h1>
      <p>
        Proposed plans. Pricing is under review. No payment is collected here.
      </p>
      <div className="site-grid">
        {["Starter", "Growth", "Agency"].map((name, i) => (
          <Panel key={name}>
            <h3>{name}</h3>
            <p>
              {
                [
                  "Parent CRM and enrolment tracking",
                  "Campaigns, AI assistance and follow-ups",
                  "Client workspaces and portfolio reporting",
                ][i]
              }
            </p>
            <Link href="/book-demo">Discuss your needs →</Link>
          </Panel>
        ))}
      </div>
    </div>
  );
}
export function Marketing({ login }: { login: ReactNode }) {
  return (
    <Public>
      <div className="hero-site">
        <div>
          <strong className="eyebrow">The childcare growth platform</strong>
          <h1>
            More enquiries.
            <br />
            More enrolments.
            <br />
            <em>Less busywork.</em>
          </h1>
          <p>
            Bring local campaigns, parent relationships, tours and AI-assisted
            follow-ups into one workspace built for childcare businesses and the
            agencies that help them grow.
          </p>
          {actions}
          <div className="segments">
            <Check /> Independent childcare owners <Check /> Marketing agencies
          </div>
        </div>
        <Preview />
      </div>
      <div id="product" className="block-site">
        <h2>From the first enquiry to the first day</h2>
        <div className="site-grid">
          {benefits.map(([Icon, t, p]) => (
            <Panel key={t}>
              <Icon />
              <h3>{t}</h3>
              <p>{p}</p>
            </Panel>
          ))}
        </div>
      </div>
      <Solutions />
      <div className="block-site">
        <h2>Frequently asked questions</h2>
        {[
          [
            "Do I need an agency?",
            "No. You can operate independently and choose which services to delegate.",
          ],
          [
            "Do parents need an account?",
            "No. Families can use a campaign form or a private application link.",
          ],
          [
            "Can I manage multiple centres?",
            "Yes. Manage addresses in business profiles and switch between authorised centres.",
          ],
          [
            "Will AI send replies automatically?",
            "Drafts support human review. The local Autopilot experience simulates replies.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <div className="site-end">
        <h2>Ready to grow your childcare business?</h2>
        {actions}
      </div>
      <div id="access" className="actions">
        {login}
        <Link href="/owner">Owner sign in →</Link>
      </div>
    </Public>
  );
}
