import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
export default process.env.NEXT_PUBLIC_DEMO === "1"
  ? () => NextResponse.next()
  : clerkMiddleware();
export const config = {
  matcher: [
    "/owner",
    "/",
    "/sign-in",
    "/sign-up",
    "/verify-email",
    "/forgot-password",
    "/invite/(.*)",
    "/onboarding(.*)",
    "/api/(.*)",
  ],
};
