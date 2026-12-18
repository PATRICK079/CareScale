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
          <p>
            {role === "admin"
              ? "Add your first client, assign an action plan and review a draft campaign."
              : "Confirm your business profile, add a parent lead and preview your campaign form."}
          </p>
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
