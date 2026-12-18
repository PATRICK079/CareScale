import {
  ArrowUpRight,
  MessagesSquare,
  MapPin,
  Workflow,
  UsersRound,
  Check,
  CalendarDays,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
export const brand = (
  <strong className="flex items-center gap-2 text-lg">
    <Image src="/icon.svg" width={34} height={34} alt="" />
    CareScale
  </strong>
);
const booking = process.env.NEXT_PUBLIC_DEMO_BOOKING_URL;
export function Marketing({ login }: { login: React.ReactNode }) {
  return (
    <div className="market">
      <nav>
        {brand}
        <a href="#product">Product</a>
        <a href="#solutions">Solutions</a>
        <a href="#faq">FAQ</a>
        <a href="#access">
          Sign in <ArrowUpRight size={16} />
        </a>
      </nav>
      <div className="hero">
        <div>
          <small>Helping childcare businesses grow.</small>
          <h1>
            More enquiries.
            <br />
            More enrolments.
            <br />
            <em>Less manual work.</em>
          </h1>
          <p>
            CareScale brings CRM, marketing automation, AI assistants and
            enrolment management together for childcare businesses and marketing
            agencies.
          </p>
          <div className="flex flex-wrap gap-3">
            <a className="cta" href="#access">
              Get started <ArrowUpRight size={18} />
            </a>
            <a className="cta outline" href={booking || "#demo"}>
              Book a demo
            </a>
          </div>
        </div>
        <div className="journey">
          <small>Parent journey · Example workflow</small>
          {[
            [
              UsersRound,
              "Capture an enquiry",
              "Route the enquiry to its centre",
            ],
            [
              MessagesSquare,
              "Start a conversation",
              "Review an AI-assisted reply",
            ],
            [
              CalendarDays,
              "Schedule a tour",
              "Arrange a visit with the family",
            ],
            [Check, "Confirm enrolment", "Update the parent pipeline"],
          ].map(([Icon, title, copy]) => (
            <div key={String(title)}>
              <Icon />
              <div>
                <b>{String(title)}</b>
                <span>{String(copy)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div id="product">
        {[
          [
            UsersRound,
            "CRM & enrolment",
            "Track enquiries, tours and follow-ups in one pipeline.",
          ],
          [
            MessagesSquare,
            "AI communication",
            "Draft answers using your centre’s approved information.",
          ],
          [
            Workflow,
            "Marketing & automation",
            "Connect campaigns with landing pages and follow-up rules.",
          ],
          [
            MapPin,
            "Multiple locations",
            "Manage local hours, languages and teams for each centre.",
          ],
        ].map(([Icon, title, copy]) => (
          <div key={String(title)}>
            <Icon />
            <h3>{String(title)}</h3>
            {String(copy)}
          </div>
        ))}
      </div>
      <div id="solutions">
        <h2 id="access">How will you use CareScale?</h2>
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <h3>I own or manage a childcare business.</h3>
            <p>
              Run your centre independently or delegate selected services to an
              agency.
            </p>
            <Link href="/owner">Owner sign in →</Link>
          </div>
          <div>
            <h3>I run a marketing agency.</h3>
            <p>
              Manage authorised client workspaces and keep agency sales separate
              from parent enquiries.
            </p>
            {login}
          </div>
        </div>
      </div>
      <div id="faq">
        <h2>Frequently asked questions</h2>
        <details>
          <summary>Do parents need an account?</summary>Parents can submit an
          enquiry through your public landing page without signing in.
        </details>
        <details>
          <summary>Can I leave my agency?</summary>Owners can disconnect their
          agency in Settings. The centre keeps its business records.
        </details>
        <details>
          <summary>How do I get access?</summary>CareScale currently uses
          provisioned accounts and team invitations. Public registration is
          planned.
        </details>
        {!booking && (
          <div id="demo">
            <h3>Book a demo</h3>Online scheduling is currently unavailable.
            Please contact your CareScale representative to arrange a
            walkthrough.
          </div>
        )}
      </div>
      <footer>{brand} Helping childcare businesses grow.</footer>
    </div>
  );
}
