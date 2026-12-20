"use client";
import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Public } from "../../marketing";
function Welcome() {
  const { getToken, isSignedIn, isLoaded } = useAuth();
  const [role, set] = useState("");
  useEffect(() => {
    if (isSignedIn)
      getToken()
        .then((token) =>
          fetch("/api/v1/me", {
            headers: { Authorization: "Bearer " + token },
          }),
        )
        .then((r) => r.json())
        .then((d) => set(d.role || "unknown"))
        .catch(() => set("unknown"));
  }, [isSignedIn, getToken]);
  if (!isLoaded || (!role && isSignedIn)) return <p>Checking workspace…</p>;
  return (
    <div className="block-site">
      {role && role !== "unknown" && (
        <>
          <h1>Your workspace is ready</h1>
          <ol className="welcome-list">
            {(role === "admin"
              ? [
                  "Add or invite your first client",
                  "Create a growth action plan",
                  "Prepare a draft campaign",
                  "Review available integrations",
                ]
              : [
                  "Confirm your centre profile and address",
                  "Preview your parent enquiry form",
                  "Add a parent lead or plan a campaign",
                ]
            ).map((t, i) => (
              <li key={t}>
                <span>{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
        </>
      )}
      <Link className="cta" href="/">
        Open workspace
      </Link>
    </div>
  );
}
export default function Page() {
  return (
    <Public>
      {process.env.NEXT_PUBLIC_DEMO === "1" ? (
        <Link href="/">Open demo</Link>
      ) : (
        <Welcome />
      )}
    </Public>
  );
}
