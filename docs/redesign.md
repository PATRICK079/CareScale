# CareScale interface

## V3 review

See the [screen and regression checklist](v3-acceptance.md). The role-first flow now moves from workspace choice to provider verification, profile and preferences, optional goals, then review. The workspace updates reuse the existing API and schema. Remaining verification is tracked per screen.

## V2 baseline

The baseline was f7f8c1e. The offline V2 prototype in the supplied ZIP provided the visual reference. The preview selectors, simulated account creation and invented bookings are excluded from the live application.

## Routes and reuse

- The homepage and authenticated workspace still share /. The public site adds /solutions, /pricing and /book-demo. The sample performance panel is labelled. Plan names are proposed and do not change subscription records.
- /owner retains code entry in local demo mode. /sign-in, /sign-up, /verify-email, /forgot-password and /invite/[token] use provider-managed identity in live builds. Verification and recovery steps depend on Clerk settings. An invitation still requires a matching verified email and server acceptance.
- Get started opens /sign-up with workspace cards. The selected care or agency preference travels in the Clerk redirect and registration metadata. The server still checks identity and existing membership. A saved draft takes priority over a URL preference. Invite links keep their own destination.
- /onboarding saves the workspace choice, business details, growth goals, preferences and review through the existing setup endpoints. Country, currency and time zone labels map to ISO and IANA values. Keep the code lists in frontend/app/onboarding/options.tsx aligned with backend/app/locations.py. Physical childcare addresses remain in the business profile. /onboarding/complete checks the signed-in workspace. This flow is separate from operational onboarding tasks. Local preview uses in-memory values only.
- Both dashboards share frontend/app/ui.tsx, v2.css, navigation.tsx and overview.tsx. The /api/v1/overview endpoint returns recent activity, current stage counts and a seven-day creation cohort. Wins and enrolments in that chart are current outcomes for records created on each day. Agency acquisition uses UTC. Centre views use the centre time zone. Existing module forms, permissions, notifications, file transfers, provider gates and approval paths remain in place.
- Addresses belong to Settings → Business profile. Additional centres remain in Settings and Switch Workspace. Parent campaign revisions snapshot the authorised centre address and radius on the server. Changes require a refreshed brief for review. Campaigns without complete addresses can still be drafted. Local campaign status does not launch paid ads. No geocoder or live publishing was introduced.
- Parent-facing /p/[token] and /enroll retain existing scopes. No anonymous parent directory or platform role selector was added.

## Configuration and migration

Run alembic upgrade head from backend with a backup of the intended database. Revision 027 creates a private demo intake table. Revision 028 creates private setup drafts and organisation profiles. Both are additive and forward-only.

NEXT_PUBLIC_DEMO_BOOKING_URL opens a configured external scheduler. The separate request form stores a preferred time and consent with duplicate protection and a peer-based throttle. Requests require operator review in demo_requests. There is no automated confirmation email, availability sync or reservation. Configure trusted proxy limits, retention, monitoring and an operator notification process before collecting real contact data.

Self-service is closed by default. A non-demo deployment needs Clerk configured for verified_email, the existing issuer and origin checks, NEXT_PUBLIC_SELF_SERVICE=1 at frontend build, CARESCALE_SELF_SERVICE=1 on the API, CARESCALE_LEGAL_VERSION and approved HTTPS CARESCALE_TERMS_URL and CARESCALE_PRIVACY_URL. Acceptance occurs at final review. Drafts save per verified subject on step changes. Creation serializes on that subject, checks existing membership and provisions a direct owner or an agency admin inside one transaction. New agencies receive a Standard plan. Unknown capacity starts at zero until the owner sets it in the business profile. Goals and contact details are stored as setup information. Optional provider connections remain in existing integration settings.

## Regression and release checks

Use a disposable database with DEMO=1. Apply migrations and run python -m app.seed before pytest -q. Run ruff check app alembic test_api.py and mypy app --check-untyped-defs. Use another fresh seeded database for the browser suite with the API, dispatch worker and NEXT_PUBLIC_DEMO=1 frontend on loopback. Run npx eslint app proxy.ts demo.spec.ts v2.spec.ts registration.spec.ts, npx tsc --noEmit, npm run build and npx playwright test demo.spec.ts v2.spec.ts registration.spec.ts --workers=1. Set CARE_SHOTS to an output directory to capture screenshots. Use fictional records only.

This is a local implementation. Live Clerk flows, managed email, billing, scheduler callbacks, provider integrations, geocoding, retention, malware scanning, recovery drills, production deployment and formal accessibility review require separate validation. The shared visual treatment retains existing operational layouts where the prototype is illustrative. The app does not implement every proposed board, calendar, editor or AI interaction.
