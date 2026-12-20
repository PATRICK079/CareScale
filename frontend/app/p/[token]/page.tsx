"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { LandingView, type PageData } from "../../landing-view";

async function request(path: string, body?: object) {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    if (response.status === 404)
      throw Error("This page is no longer available.");
    if (response.status === 429)
      throw Error("Please wait a minute before trying again.");
    if (response.status === 409)
      throw Error("This page has changed. Reload to continue.");
    throw Error(
      "We couldn’t process the request. Check your details and try again.",
    );
  }
  return response.json();
}
export default function Page() {
  const { token } = useParams<{ token: string }>();
  return <PublicPage key={token} token={token} />;
}
function PublicPage({ token }: { token: string }) {
  const path = "/api/v1/p/" + encodeURIComponent(token);
  const [page, set] = useState<(PageData & { visit: string }) | null>(null),
    [error, warn] = useState("");
  useEffect(() => {
    let live = true;
    async function load() {
      const p = (await request(path)) as PageData;
      if (!live) return;
      const visit = crypto.randomUUID(),
        search = new URLSearchParams(location.search);
      const utm: Record<string, string> = {};
      for (const k of [
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_content",
        "utm_term",
      ]) {
        const v = search.get(k)?.trim();
        if (v) utm[k] = v.slice(0, 150);
      }
      await request(path + "/visit", { visit, version: p.version, utm });
      if (live) {
        document.title = p.name + " · " + p.content.headline;
        set({ ...p, visit });
      }
    }
    load().catch((err) => {
      if (live) warn(err.message);
    });
    return () => {
      live = false;
    };
  }, [path]);
  if (!page)
    return (
      <div className="landingStatus" role="status">
        {error || "Loading centre information…"}
        {error && <button onClick={() => location.reload()}>Reload</button>}
      </div>
    );
  return (
    <LandingView
      {...page}
      send={async (f) => {
        await request(path + "/inquiry", {
          version: page.version,
          visit: page.visit,
          name: f.get("name"),
          email: f.get("email"),
          phone: f.get("phone") || null,
          program: f.get("program") || null,
          ...(f.get("age_range") ? { age_range: f.get("age_range") } : {}),
          desired: f.get("desired") || null,
          contact: f.has("contact"),
          website: f.get("website"),
        });
      }}
    />
  );
}
