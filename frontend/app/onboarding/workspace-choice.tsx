"use client";
import { Building2, BriefcaseBusiness, Check, ArrowRight } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Public } from "../marketing";
import { Logo, Panel } from "../ui";
export function workspace(value: unknown) {
  return value === "care" || value === "agency" ? value : undefined;
}
const choices = [
  {
    key: "care",
    icon: Building2,
    title: "I own a childcare business",
    description: "Attract parents, manage enquiries and increase enrolment.",
  },
  {
    key: "agency",
    icon: BriefcaseBusiness,
    title: "I run a marketing agency",
    description: "Manage and grow my childcare clients from one workspace.",
  },
] as const;
export function Choice({
  value,
  select,
}: {
  value?: string;
  select: (s: string) => void;
}) {
  return (
    <fieldset className="role-cards">
      <legend className="sr-only">Select your workspace</legend>
      {choices.map(({ key, title, description, icon: Icon }) => (
        <label key={key} className="role-card">
          <input
            type="radio"
            required
            name="role"
            value={key}
            checked={value === key}
            onChange={() => select(key)}
          />
          <span className="role-icon">
            <Icon size={24} strokeWidth={1.7} />
          </span>
          <span>
            <strong>{title}</strong>
            <span className="role-info">{description}</span>
          </span>
          <span className="role-check">
            {value === key && <Check size={15} strokeWidth={3} />}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
export const titles = [
  "Workspace type",
  "Account & email",
  "Business profile",
  "Growth goals",
  "Review",
];
export function StepHeader({ step }: { step: number }) {
  return (
    <>
      <div className="step-title">
        <Logo />
        <span>Step {step} of 5</span>
      </div>
      <div
        className="segments-v3"
        role="progressbar"
        aria-label="Registration"
        aria-valuenow={step}
        aria-valuemin={1}
        aria-valuemax={5}
      >
        {titles.map((label, i) => (
          <span key={label} data-done={i < step} />
        ))}
      </div>
    </>
  );
}
export function Start({ initial }: { initial?: string }) {
  const [role, set] = useState(initial),
    [busy, lock] = useState(false);
  const router = useRouter();
  return (
    <Public>
      <div className="registration signup-first">
        <Panel>
          <StepHeader step={1} />
          <h1>Let’s grow your business.</h1>
          <p>How will you use CareScale?</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!role) return;
              lock(true);
              const path =
                process.env.NEXT_PUBLIC_DEMO === "1"
                  ? "/onboarding?role="
                  : "/sign-up?account=1&role=";
              router.push(path + role);
            }}
          >
            <Choice value={role} select={set} />
            <div className="role-hint" role="status">
              {role === "care"
                ? "Run independently and invite an agency later if you choose."
                : role === "agency"
                  ? "Only authorised childcare clients will appear in your workspace."
                  : "Choose the workspace that fits your business."}
            </div>
            <div className="role-actions">
              <div>
                Already have an account?{" "}
                <a href={role ? "/sign-in?role=" + role : "/sign-in"}>
                  Sign in
                </a>
              </div>
              <button disabled={busy || !role}>
                {busy ? "Continuing…" : "Continue"}
                <ArrowRight size={17} />
              </button>
            </div>
          </form>
        </Panel>
      </div>
    </Public>
  );
}
