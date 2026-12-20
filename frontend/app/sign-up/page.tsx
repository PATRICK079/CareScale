import { Auth } from "../auth";
import { Start } from "../onboarding/workspace-choice";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; account?: string }>;
}) {
  const { role, account } = await searchParams;
  const choice = role === "care" || role === "agency" ? role : undefined;
  if (choice && account === "1") return <Auth mode="sign-up" role={choice} />;
  return <Start key={choice} initial={choice} />;
}
