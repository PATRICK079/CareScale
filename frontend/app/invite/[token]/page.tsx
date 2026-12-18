import { Auth } from "../../auth";
export const metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return <Auth mode="invite" token={(await params).token} />;
}
