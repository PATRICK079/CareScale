"use client";
import { SignIn, SignUp, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { StepHeader } from "./onboarding/workspace-choice";
import { Public } from "./marketing";
import { Feedback, Logo } from "./ui";
export function AccessFrame({ children }: { children: ReactNode }) {
  return (
    <Public>
      <div className="access-grid">
        <div className="access-side">
          <Logo />
          <h2>Grow with confidence.</h2>
          <p>
            From first enquiry to enrolment, keep every parent conversation in
            one place.
          </p>
          <ul>
            <li>Separate, secure business workspaces</li>
            <li>Local campaigns for each centre</li>
            <li>AI assistance with human review</li>
          </ul>
        </div>
        <div className="access-body">{children}</div>
      </div>
    </Public>
  );
}
type Options = { role?: "care" | "agency"; mode: string; token?: string };
export function Auth(options: Options) {
  return (
    <AccessFrame>
      {["sign-up", "verify-email"].includes(options.mode) && (
        <StepHeader step={2} />
      )}
      {process.env.NEXT_PUBLIC_DEMO === "1" ? (
        <>
          <h1>
            {options.mode === "sign-up"
              ? "Create your CareScale account"
              : "Sign in to CareScale"}
          </h1>
          <p>
            Local demo · Registration, email verification and password recovery
            require a configured identity provider.
          </p>
          <div className="grid gap-3">
            <Link className="cta" href="/owner">
              Owner and team sign in
            </Link>
            <Link className="cta alt" href="/#access">
              Agency demo
            </Link>
            <Link href="/onboarding">Preview workspace setup →</Link>
          </div>
        </>
      ) : (
        <Identity {...options} />
      )}
    </AccessFrame>
  );
}
function Identity({ mode, token, role }: Options) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  const suffix = role ? "?role=" + role : "";
  const next = token
    ? "/invite/" + encodeURIComponent(token)
    : "/onboarding" + suffix;
  useEffect(() => {
    if (isSignedIn && role && !token) window.location.replace(next);
  }, [isSignedIn, role, token, next]);
  if (isSignedIn && role && !token) return <p>Opening setup…</p>;
  if (!isLoaded) return <p role="status">Loading account…</p>;
  if (isSignedIn)
    return token ? (
      <>
        <h1>Join your workspace</h1>
        <p>Use the verified address that received this invitation.</p>
        <Feedback error={error} />
        <button
          disabled={busy}
          onClick={async () => {
            lock(true);
            try {
              const res = await fetch("/api/v1/users/accept", {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + (await getToken()),
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ code: token }),
              });
              if (!res.ok) throw Error();
              window.location.replace("/");
            } catch {
              warn("Check your signed-in email or request a fresh invitation.");
              lock(false);
            }
          }}
        >
          Accept invitation
        </button>
      </>
    ) : (
      <>
        <h1>Welcome back</h1>
        <div className="actions">
          <Link className="cta" href="/">
            Open workspace
          </Link>
          <Link href="/onboarding">Resume setup</Link>
        </div>
      </>
    );
  if (mode === "sign-up" && process.env.NEXT_PUBLIC_SELF_SERVICE !== "1")
    return (
      <>
        <h1>Registration by invitation</h1>
        <p>
          Use your invitation link or request a walkthrough to discuss access.
        </p>
        <Link href="/book-demo" className="cta">
          Request a demo
        </Link>
      </>
    );

  if (mode === "sign-up" || mode === "verify-email")
    return (
      <>
        {mode === "verify-email" && (
          <p>
            Use the verification code or link provided by Clerk. Restart
            registration if your session expired.
          </p>
        )}
        {role && (
          <div className="role-summary">
            {role === "care" ? "Childcare business" : "Marketing agency"} ·{" "}
            <Link href={"/sign-up" + suffix}>Change</Link>
          </div>
        )}
        <SignUp
          routing="hash"
          unsafeMetadata={role ? { workspacePreference: role } : undefined}
          forceRedirectUrl={next}
          signInForceRedirectUrl={next}
          signInUrl={"/sign-in" + suffix}
        />
      </>
    );
  return (
    <>
      {mode === "forgot-password" && (
        <p>
          Use the password recovery option in the secure sign-in form. If your
          account is eligible, follow the instructions sent to your email.
        </p>
      )}
      {token && <h1>Sign in to accept your invitation</h1>}
      <SignIn
        routing="hash"
        forceRedirectUrl={token || role ? next : "/"}
        signUpUrl={token ? undefined : "/sign-up" + suffix}
      />
    </>
  );
}
