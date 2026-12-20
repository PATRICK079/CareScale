import { Auth } from "../auth";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role } = await searchParams;
  return (
    <Auth
      mode="sign-in"
      role={role === "care" || role === "agency" ? role : undefined}
    />
  );
}
