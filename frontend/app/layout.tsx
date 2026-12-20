import "./style.css";
import "./v2.css";
import "./v3.css";
import { ClerkProvider } from "@clerk/nextjs";
const title = "CareScale | Helping childcare businesses grow.";
const description =
  "AI-powered childcare CRM, marketing automation and enrolment management for childcare businesses and agencies.";
export const metadata = {
  title,
  description,
  openGraph: { title, description, type: "website" },
  twitter: { card: "summary", title, description },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {process.env.NEXT_PUBLIC_DEMO === "1" ? (
          children
        ) : (
          <ClerkProvider>{children}</ClerkProvider>
        )}
      </body>
    </html>
  );
}
