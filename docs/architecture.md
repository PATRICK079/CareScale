# CareScale architecture and schema

The Next.js App Router frontend uses TypeScript, TanStack Query and a same-origin FastAPI proxy. The modular backend uses SQLAlchemy Core, PostgreSQL, Alembic and a separate dispatch process. Clerk verifies live identities. Demo identities are local fixtures only.

A childcare organisation owns one or more centre records. An agency has its own sales pipeline, templates and administrators. A centre retains its original storage partition and every legacy composite key. Business identity, effective partner access and physical location are separate concerns. See the [CareScale decision record](carescale.md) for authentication, location switching, revocation, rollout and known limits.

[Skool documents Pro Zapier paid signup](https://help.skool.com/article/162-zapier-new-paid-member-info-to-crm). Tier, cancellation and expiry feeds remain unverified. Require manual reconciliation. Live Clerk, Neon, Resend, S3, GoHighLevel, Meta, Twilio and OpenAI require credentials and validation.

## Workspace updates

Migration 003 stores per-owner local demo access codes. Migration 004 adds profile and agency preferences, task onboarding flags and a recipient-scoped notification history. PostgreSQL triggers publish events within the source transaction. A unique partial index prevents duplicate overdue notices per task and recipient. A separate scheduled process handles overdue reminders and optional SMTP delivery. The API uses a transaction-local user ID, agency and centre for inbox row security. Report permission is computed from the agency’s report tiers on every request. Agency staff remain centre-scoped.

The authenticated stream sends an opaque digest of scoped changes. Clients reload authorized records after a change. Move to a persisted event cursor, paginated history and shared fan-out before high-concurrency deployment.

## Growth operations

Migration 005 separates prospects and acquisition_campaigns from leads and campaigns. The former are agency-admin only. Client records carry agency and centre keys with composite foreign keys, PostgreSQL row security and explicit API checks. The centre services array delegates operational writes to authorized agency users. Owners control those grants. Centre staff can manage inquiries, conversation logs and appointments.

Mutation handlers lock the centre before checking delegation and related records. All tour bookings use a 30-minute interval. Enrollment creation, lead stage, activity, centre capacity and notifications commit together. A unique enrollment per lead prevents a second conversion. Existing facility totals are not backfilled as unverified conversions. Conversion is based on registered inquiries. Tour conversion uses distinct leads attending completed tours. Monthly goals use enrollment start dates in local centre time. Spend ratios use all tracked parent campaigns and leads in scope.

## Membership policy

Migration 006 scopes plans by agency, binds each centre tier to a valid agency plan, and stores one subscription per centre. PostgreSQL row policies scope subscription reads to the current workspace and management writes to agency administrators. Database triggers record manual changes and provision subscriptions. The existing tier field is a composite foreign key with cascading plan renames. The legacy report_tiers column is only migration input.

Authentication and membership access are separate dependencies. Suspended or expired users can read their own limited account summary, while operational requests recheck access on the server. A paid end timestamp is exclusive. Cancellation keeps access through the paid interval and configured grace. Explicit expiry bypasses grace. An owner-only archive window begins after access ends. Suspension disables exports as well. Centre overrides take precedence over plan features. Neither overrides nor owner permissions bypass suspension.

Agency service writes require active access, any applicable feature, an agency agreement and an owner grant. Agency administrators retain cross-centre visibility within their agency. The manual Skool adapter records human verification only. Verified event coverage, identity matching and idempotent processing remain prerequisites for future automation.

## Team access, documents and presentation

Migration 007 adds restricted roster and access functions. Every authenticated request checks the disabled flag before resolving membership. Invitations use the existing one-use redemption path. The demo-only endpoint issues a random member identity and code. Production seats rely on Clerk. Role is chosen at invitation time. Multiple grants and role transfers remain pending.

Task assignees reference a user in the same agency and centre. Submissions lock the task row and check its assignee. File submission and review transitions share one database transaction. Weekly and monthly successors use a unique previous_task reference, preserving an auditable chain. Each new due date advances from the prior due date, including when approval is late.

Document metadata and bytes live in a row-secured PostgreSQL table. Files are checked for extension, header markers and size, then served via an authenticated, non-cacheable attachment response. File checks do not establish safety. No upload should be treated as trusted.

Migration 008 adds agency presentation fields and campaign finance columns. Campaign ROI is a generated PostgreSQL column. Date-filtered analytics joins inquiries to enrollments in the same centre and uses the centre's time zone for grouping. Client acquisition campaigns remain outside the parent funnel.
