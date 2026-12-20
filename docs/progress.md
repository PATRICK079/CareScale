# CareScale progress

## V3 review

See the [screen and regression checklist](v3-acceptance.md). The role-first flow now moves from workspace choice to provider verification, profile and preferences, optional goals, then review. The workspace updates reuse the existing API and schema. Remaining verification is tracked per screen.

## V2 interface

[Implementation and release notes](redesign.md) cover the public site, account setup, demo intake, workspace changes and centre-based advertising briefs. Apply migrations through 028. Live provider validation remains pending.

## CareScale foundation

See [Phase 1](carescale.md) for current architecture, rollout and limitations. Revisions 024 through 026 introduce childcare organisations, owner-managed locations, manager permissions and revocable partner access. The original module milestones below describe the earlier implementation.


## Phase 1
Implemented a Next App Router client with Tailwind and TanStack Query, FastAPI, SQLAlchemy Core and fifteen PostgreSQL migrations. Five fictional centres, local role switching, scoped agency and owner dashboards, capacity and targets, centre creation and editing, search and email-bound invitations. PostgreSQL row policies plus role checks restrict access.

## Phase 2
Implemented automatic onboarding, reusable checklist editing, bulk assignment, overdue state, written evidence, review feedback, resubmission, locked approval transitions, activity feed and shared completion counts. Tasks belong to the centre. Due dates advance one day per step. The activity feed refreshes every 15 seconds.

## Verified through E1.5
Native PostgreSQL migrations, fifteen API tests, Ruff, mypy, ESLint, strict TypeScript, Next build and eleven Chrome tests including mobile width, independent owner login and two-way live updates. Invitation tests inject the authenticated identity. Live Clerk and Docker Compose remain unverified.

## Remaining
- Platform admin, multiple grants per user, role transfers, custom domains and invitation email delivery.
- Automated verification, scheduled recurrence independent of approval, and richer accountability reporting. Current lists load all scoped records.
- Configurable tour availability, live message delivery, enrollment withdrawals and provider-backed subscription synchronization. No external synchronization or AI is enabled.
- Complete component library and form integration, API pagination, production role hardening, rate limits, full audit and retention controls, CI and deployment validation. Local demo provisioning uses a privileged database login. Never use it in production.

## Dashboard increment

- Separate agency and centre navigation, persistent workspace bar, scoped search, keyboard palette, profile, preferences, appearance modes and inbox. Unavailable modules are labelled. Task activity remains accessible in Help & Support.
- Added assignment, submission, approval, change request, overdue, enrollment count and membership tier notifications with live delivery and record navigation. SMTP is opt-in and unverified. SMS is not implemented. Parent inquiries, bookings, campaign changes and logged conversations now produce notifications. Exhausted queue retries now generate integration failure alerts.
- Plan access is checked at the API. Live Skool synchronization remains future work. One grant per user is supported. The agency workspace switcher selects an authorized centre, and an owner sees only their own centre.
- Native PostgreSQL, API, Next and deadline worker tested locally. Browser coverage includes read controls, locked reports, dashboard switching, keyboard search, profile appearance and a submission/approval round trip between independent sessions. Shared demo identity shortcuts are development-only and do not provide production authentication.

## Phase 3

- Activated the existing Growth navigation and added an admin-only Agency Acquisition page. Centre filters scope operational pages and analytics. Owners can grant five service permissions independently in Settings. New centres start with agency viewing only for client operations. Agency staff remain restricted to their assigned centre.
- Added eight-stage parent pipelines, search, stage filtering, notes and history, email duplicate checks, per-centre CSV contact exchange, bulk follow-ups, conversation logs, manually tracked campaigns, tour calendar and list, outcomes and enrollment registration. A confirmed enrollment reserves a place immediately. The register counts only leads converted through the CRM, while occupancy includes pre-existing enrollments.
- API coverage includes inaccessible centres and campaigns, grant checks, overlapping bookings, capacity, duplicate enrollment and CSV rollback. Chrome coverage includes cross-session enrollment updates and switching to a view-only client.
- No external ads, outbound conversations or automatic appointment messages. Financial totals assume one accounting currency across the agency. Current datasets are unpaginated. Tour entry uses browser time and the list uses the centre time zone. Demo shortcuts remain unsuitable for real parent data.

## Phase 4

- Added agency plan creation, renaming and editing, centre-specific overrides, manual Skool reconciliation, status history, billing periods, service agreements and owner access summaries. Changes refresh signed-in sessions over the existing event stream.
- Enforced paid-through access, timed trials, cancellation, grace periods, immediate suspension and expiry. Owners can download a JSON archive within a configured post-expiry window. Internal agency users retain oversight.
- Preserved the five existing centre tiers, owner codes, operating permissions and reporting rights on migration. New subscriptions have no automatic agency agreement. Existing service permissions were copied into initial agreements.
- Seven API tests and five browser tests passed. Both a fresh database and an upgrade were checked. Browser coverage includes a new plan, access changes while signed in, suspension, reactivation and history. API tests cover cross-agency editing, grace boundaries and export isolation.
- No billing transactions, external membership lookup or automatic Skool updates. Dates and reviews are entered by administrators. Expiry is calculated on access and is not a separate history entry. The history view shows the latest 200 manual events.

## Phase 4.5

- Team Management and My Team now show centre members and pending invitations. Managers can revoke invitations, suspend members and restore access. Each account has a single role and centre grant. Demo invitees redeem their code and email for a personal login code at /owner. Live accounts require verified Clerk identities.
- Added a private, centre-scoped file library and a file submission option for task evidence. Files use PostgreSQL storage with type and size checks and attachment-only downloads. They are visible to authorized centre members and assigned agency personnel. Single-task assignment restricts who submits, not who can view a shared document.
- Agencies can create and edit assignments with instructions, category, priority, deadline and individual assignee. Weekly or monthly tasks generate one successor on approval. Onboarding has separate progress per centre.
- Agency settings support workspace name, PNG logo and colour presets. Both campaign types support optional budget and attributed contribution. Analytics displays a filterable inquiry conversion chart and downloadable data. Reports supports task CSV downloads.
- Tested 10 API cases and 7 Chrome workflows. Native migrations preserved five centres, 30 parent leads, 55 tasks and original access codes. The signed authentication tests use a local signing key. Live Clerk, email delivery, deployment and production file processing remain unverified.
- Before handling real uploads, add malware screening, retention and deletion workflows, storage quotas and private object storage. Expired-account JSON exports currently omit file binaries. No external storage service is connected. Continue using fictional demo data.

## Phases 5A and 5B

- Agency admins can configure signed lead webhooks, rotate keys, disconnect, inspect activity, manage per-centre rules, check worker health and retry failed jobs. Local demo Premium and VIP include automations. Rules default to off. Existing onboarding and overdue checks continue independently.
- New inquiries and completed tours can generate tasks. An uncontacted lead can escalate an open follow-up after a configurable delay. Monthly target alerts use enrollment starts in the centre’s local calendar month. The worker checks current plan, service agreement and owner authorization before each action.
- Migration 009 preserved the local demo data. Eleven API tests and eight Chrome workflows passed on separate test databases. Tested rejected signatures, duplicate events, cross-tenant access, retry recovery, revoked authorization, escalations and completed tours. Type checks, lint and Next production build passed. Native API and worker verified locally. Compose remains untested.
- Phase 5C covers actual provider connections and vendor-specific verification. Demo mode rejects vendor tokens. Production needs managed key storage, rate limiting, audit retention, least-privilege database credentials and deployment testing.

## Parent communication · Phases A and B

### Storage and delivery

- Migrations 010 and 011 extend existing lead, message, task and notification tables. Each parent lead has one centre-scoped thread. Existing interactions retain the Log channel. Prospects in Agency Acquisition never receive parent threads. Assignment, channel consent, opt-out and takeover state live on the thread. Actor-stamped activity records capture changes. Read positions are private to each user. Delivery events provide monthly usage and optional cost estimates for simulated outgoing messages.
- PostgreSQL row policies, composite foreign keys and authenticated service checks enforce tenant boundaries. Active Conversations entitlement is required for inbox records. Agency personnel can monitor authorized clients. Writing requires both owner delegation and the agreed service. The settings editor is restricted to owners and delegated agency admins. Assignment uses the active centre roster.
- A provider interface isolates the local simulator. It has no network transport. Each centre has its own settings and can use a distinct fictional business number. All sends and received replies are labelled. A unique event UUID per centre prevents processing retries twice. Demo mode disables SMTP. Live parent delivery is disabled even with stored vendor tokens.
- Manual sends require recorded channel consent. STOP and related keywords disable both channels. Messaging windows use the existing centre time zone, with whole-hour daily start and end. Defaults allow all hours, 12 outbound attempts per parent per rolling day and 5,000 per centre per calendar month. A second limit allows 60 simulated messages per centre per minute. Failed attempts count toward frequency limits. Costs are optional user-entered estimates per successful outbound message, excluding SMS segmentation, provider fees and inbound charges.
- Existing SSE refreshes inbox data with a polling fallback. Reply notifications link to their parent. The assigned staff member, owners and authorized agency team receive alerts subject to preferences. First-contact jobs stop on an inbound message, a successful outbound interaction or a closed lead. Existing completed work and task history remain intact.

### Local setup and walkthrough

Use PostgreSQL 16, DATABASE_URL, DEMO=1 on the API and worker, and NEXT_PUBLIC_DEMO=1 at frontend build time. Run alembic upgrade head and the existing seed and startup instructions. No Twilio, Resend, GoHighLevel or OpenAI account is needed. Use fictional information only.

1. Open Conversations as agency admin, select Acorn House and choose Add demo parent. Open the new parent. Owners can use the same inbox from /owner.
2. Use the Message action selector to simulate an inbound SMS. In another logged-in session, open the notification and mark the conversation read. The thread and the notification use separate read states.
3. Record fictional consent under Parent details. Select Reply and send a demo SMS or email. Try Simulate failure, Take over, an internal note, assignment, a follow-up task and a tour. Simulate STOP last. There is no self-service opt-in after STOP.
4. Use Messaging settings to change sender information, booking URL, signature, hours, limits, funding and optional unit estimates. Choose the time zone under the owner's Settings. These settings do not register senders or create billing transactions.

For optional signed simulator callbacks, set a private environment variable named DEMO_MESSAGE_KEY_ followed by the centre UUID in lowercase without hyphens, with at least 32 random characters, on the demo API only. The endpoint remains disabled without it. POST to /api/v1/inbox/demo-webhook/{centre_uuid} with event_id (UUID), channel (SMS or Email), contact and body. Use X-CareScale-Timestamp in Unix seconds within five minutes, and X-CareScale-Signature as lowercase hex HMAC-SHA256 over timestamp, period, canonical centre UUID, period and raw JSON bytes. Supply a new event ID for each unique message. Only one matching contact in that centre is accepted. This is a local test protocol.

### Limits and next steps

- Current delivery is synchronous simulation. At the end of Phase B, live transport, file delivery, booking confirmation, automated outbound sequences and AI responses were disabled. Human takeover records manual control for future workflows. The AI-managed filter remains unavailable. Usage is informational. List search and response time calculations operate on loaded records. The inbox has no pagination or automated retention policy yet.
- Phase D should verify one vendor at a time with managed secrets, provider-specific signatures, sender and consent verification, registration, real delivery receipts, retention and abuse controls. Phase E covers Copilot before any autonomous AI. Phase F covers other channels. No real contact data should be used in the demo.

### Verification for A and B

12 API tests and 9 Chrome workflows passed on isolated databases. Ruff, mypy, ESLint, TypeScript and the Next production build passed. Tests covered signed simulator callback rejection and replay, owner and agency isolation, blocked membership, consent and STOP, delivery failures, limits, private read positions, targeted notification links, two-session live replies, cancellation of a pending reminder, human takeover, tour scheduling and a 390-pixel phone layout. Also verified the fictional inquiry generator separately. Native migration to 011 preserved 5 centres, 30 leads, 5 logged messages and 55 tasks. A final read-only Chrome check on the restored demo showed 30 threads for the agency and 6 for Acorn House. No external provider or Docker deployment was tested.

## Parent communication · Phase C

### Setup and behavior

- Apply migration 012 using alembic upgrade head. Run the API and python -m app.dispatch against the same DATABASE_URL with DEMO=1 and build the frontend with NEXT_PUBLIC_DEMO=1. No new secrets or external accounts are required. All delivery remains simulated.
- Agency admins and owners open Intelligence → Automations. The centre needs active automations and conversations entitlements. Agency management also requires a conversations service agreement and current owner delegation. Agency admins can distribute the template and settings to multiple eligible centres in one transaction. Editing transfers management to the saving role and cancels pending instances of that rule. Owners can customize or pause inherited rules. Staff can insert rendered templates in permitted conversations.
- All 12 workflows default to off. The first recorded opt-in on an uncontacted New lead schedules eligible welcome, qualification, follow-up, tour invitation and reactivation messages relative to consent. No backfill runs when a workflow is enabled. The reactivation default is 30 days. Existing leads with prior recorded contact are excluded. The remaining triggers cover tour confirmation, reminder, missed visit, post-tour follow-up, pending enrollment, enrollment welcome and waitlist entry. Reminder timing is relative to the booked start and an already-passed reminder is omitted.
- Fifteen templates are available in Conversations. Initial inquiry response, open spaces and review requests are manual. Validate variables against the supported list and resolve them from the centre, parent and tour at send time. Configure booking URL, address, phone and centre-local messaging hours under Messaging hours. Missing fields prevent delivery. Automated SMS includes an opt-out instruction.
- PostgreSQL creates scheduled messages in the triggering transaction. Jobs retain message content and channel, a unique event key, due time, outcome and attempt count. The worker locks the centre and job, rechecks the editor, authorization, current consent, limits and exit conditions, then commits the simulated message with the execution result. Quiet hours defer to opening. Rate limits and unexpected failures have bounded retries. The Scheduled & history tab shows up to 200 jobs and permits cancellation.
- Replies cancel outreach while transactional tour confirmations, reminders and enrollment welcomes remain eligible. STOP, withdrawal of applicable consent, archiving or takeover cancels affected pending work. Lead closure cancels pending follow-ups. Tour changes replace outdated jobs. New events are required after an automation is paused or replaced.

### Verification and limitations

- Passed 13 API tests, 10 Chrome workflows, Ruff, mypy, ESLint, TypeScript and Next production build. Tested automated SMS and email, duplicate prevention, quiet hours, agency permission revocation, enrollment exits, template validation, plan gating and reply cancellation. Browser testing used an isolated PostgreSQL database with the real background worker and simulated provider.
- Each lead-stage rule runs once per lead and each tour rule once per unique appointment and start time. The workflows are predefined. Missed-call responses require a future telephony integration. External forms and imports without recorded consent require consent to be recorded in Conversations. Phase D still needs provider-specific registration, compliance checks, tested live transports and delivery receipts.

## Phase E1 · Enrollment Copilot simulator

- Migration 013 adds centre settings, a review log, row policies and an assisted-message flag. Copilot is a separate plan entitlement. New demo Premium and VIP plans include it. Existing non-demo plans need explicit configuration. The centre also needs Conversations access. Agency users require both a service agreement and owner delegation for conversation management. Only owners and authorized agency admins can change settings.
- Use the existing demo environment and run alembic upgrade head. No API key, model service or new background process is required. Each centre starts in Manual mode. In AI Assistant or AI Assistants select Copilot, enter confirmed public-facing information, check the verification box and save. Verification is a manager attestation. Leave unknown information blank. No live availability lookup or booking tool is used.
- In Conversations, open an active parent thread, select Reply and choose Draft with Copilot. The simulator uses keyword matching, the most recent incoming message, contact counts, CRM details and approved centre answers. It suggests a next step and an editable response. Internal notes and failed sends are excluded. Missing facts require staff confirmation. The simulator cannot understand every question, language or context.
- Approval is a separate staff action. Only the draft creator can approve or dismiss it. The API rechecks permissions, current knowledge revision, lead stage, conversation position and existing messaging safeguards. An approved reply goes through the demo adapter and is labelled in the thread. Opt-out, archive, manual takeover and closed leads block drafting. Autopilot is disabled. Independently configured Phase C workflows continue to operate.
- Usage counts generated, approved and dismissed drafts by creation month in centre time. The default cap is 100 generations per centre per month. No token billing applies. The last 30 activity records link to parent threads. Draft text is retained for review history in PostgreSQL. An unfinished editor is local to the open thread and must be regenerated after navigating away. Use fictional data only until retention, deletion and privacy controls are in place.
- Remaining work includes an evaluated model adapter, robust grounding, updated availability checks, approved backend tools, monitoring, retention and escalation workflows. No AI service, live provider or autonomous delivery was enabled.
- Verification passed on separate PostgreSQL databases with 14 API tests, 11 Chrome tests, Ruff, mypy, TypeScript, ESLint and a production frontend build. Covered consent, cross-agency denial, delegated access, unverified details, invalid modes, usage caps, changes after drafting, duplicate approvals, staff edits, approved-message labels, plan locks and agency reporting. Database transactions now complete before API responses to avoid follow-up reads racing writes. The original demo retained five centres, 30 leads, five messages and 55 tasks after migration.

## Phase E1.5 · Optional OpenAI provider

- Migration 015 keeps the simulator as the default and adds centre provider selection, review metadata, approved text and a tenant-scoped request ledger. See README.md and .env.example for setup. The model and API credential are managed by the server operator. Agency administrators and centre owners select the provider independently for authorized centres. A configured model label indicates server configuration only.
- The OpenAI Agents SDK runs a single turn with structured output, no tools, disabled tracing, store=false, a bounded request and explicit per-request confirmation. The model summarizes recent context, estimates intent and sentiment, identifies missing childcare requirements, recommends an action and chooses reply components. Parent-facing text combines predefined openings and next questions with selected verified answers. Free-form analysis stays in staff review. No booking actions, automated decisions, external parent delivery or autonomous model calls are enabled.
- The API reserves a monthly request before external I/O, releases database locks and rechecks membership, delegation, thread position, lead stage and configuration after completion. A stale response is discarded. Failure does not silently switch providers. The monthly draft limit also caps external attempts, including failures. The ledger records model, status, monthly input, cached and output token counts and optional estimated price per centre. Estimates exclude unreported usage, discounts and provider-specific charges. An interrupted request can remain in Requested until reconciled.
- Protect server credentials and use fictional contacts only in the local demo. Redaction is best effort and public facts are sent as supplied. Review privacy, retention, vendor terms, production authentication, cost controls, prompt safety, multilingual quality and staff escalation before handling real family records. The provider is disabled locally. No live key, paid model request or production deployment was tested.
- Passed 15 API tests and 11 Chrome workflows, Ruff, mypy, TypeScript, ESLint, dependency checks and the production frontend build. Exercised the installed Agents SDK with mocked HTTP responses, including usage estimates, contact minimization, a concurrent configuration change, sanitized failure and approval without delivery. Browser tests exercised the simulator and verified the welcome thread stays selected when lead creation finishes. Native migration preserved five centres, 30 leads, five historical messages and 55 tasks.

## Phase E2 · Simulated Autopilot

- Migration 016 extends centre assistant settings and creates a tenant-scoped decision queue. All existing modes are preserved. Autopilot is off by default and requires explicit confirmation, verified information, demo mode, the simulator and active Conversations, Copilot and Automations features. Agency management requires delegated conversation access. Program capture and tour booking also require the corresponding permissions.
- AI Assistant and AI Assistants include operating hours, delay, response limits, rule score threshold, introduction, escalation terms, approved programs, local tour openings, monthly activity and the last 50 decisions per centre. This responder uses deterministic rules. Scores describe match strength, not calibrated probabilities. No OpenAI calls, external messages, real calendars or live provider credentials are used by this feature.
- A future inbound demo SMS or email can queue one decision. The worker locks the centre, rechecks current manager authority, consent, settings, thread status, recency and sending limits. Thread takeover, consent withdrawal, closure, settings changes and prior replies can cancel work. Ambiguous questions, sensitive terms, low scores and missing facts route to staff with a conversation notification. Staff can release takeover for future messages.
- Qualification recognizes a listed program and a start date in the explicit format `PROGRAM: Preschool; START: 2030-09-01`. It updates compatible CRM fields and moves eligible leads to Qualified. It never enrolls a child or reserves a place. Tour offers use configured local times and 30-minute calendar checks. A matching same-thread, same-channel BOOK code is required before booking. Offers expire after 24 hours or at the start time, can be superseded and are checked for conflicts again. Booking, message and decision commit together. The regular confirmation is suppressed for this booking to avoid duplicate replies.
- Local frontend build prepared and migration 016 applied. No functional, browser, API, worker, model or messaging tests were run for Phase E2 at the user's request. Previous test results apply only to earlier phases. Future verification should cover overlapping bookings, role revocation, handoffs, consent, quiet hours, time zone changes, duplicate events and failure recovery. Leave automatic responses off for real families.

## Phase E3 · Knowledge library

- Migration 017 adds centre-scoped answers, private PDF and UTF-8 text references up to 2 MiB, review history, voice settings and draft gap flags. Owners and delegated agency administrators need Conversations and Copilot access. A different authorized manager must approve each FAQ or reference. Existing verified fields retain their manager confirmation workflow.
- Managers manually extract reusable answers from approved references. Files are never passed to providers. Approving a replacement retires the previous answer. Archiving a reference retires associated FAQs. Publishing or retiring answers invalidates previous draft revisions and cancels queued automatic replies.
- FAQs match the full question after normalizing whitespace, case and trailing question marks, periods and exclamation points. Gaps list unresolved questions among the latest 100 distinct flagged messages. Remove identifying details before submitting an FAQ.
- Greeting tone and optional custom greeting apply to drafts and simulated replies. Freeform style guidance applies only to external staff summaries and recommendations. No model training or automatic PDF extraction. Tests deferred.

## Phase E4 · Parent follow-up priorities

Overview and Parent Leads share a read-only queue. GET /api/v1/lead-priorities accepts centre_id and uses active Copilot memberships within the existing tenant scope. Conversations and Tours signals require those plan features. Existing lead editing permissions apply. No migration, automatic outreach or changes to admissions. Agency acquisition prospects, lost leads and enrolled families are excluded.

The queue uses local centre dates. At-risk records come first, followed by suggested date and descending score. Scheduled follow-ups are preserved. Unanswered inquiries, overdue dates, missed tours and past tours needing outcomes prompt review today. The latest inquiry metric counts leads with an outbound record after the last inbound among open leads with inbound messages. Logged and simulated messages count. Failed sends do not.

Points are capped at 100. Parent response earns 10 plus 15 within three days or 5 within fourteen. Upcoming requested starts earn 20 within thirty days or 10 within ninety. A completed tour earns 25 or an upcoming booking earns 15. Pending enrollment or a recognized recent application inquiry earns 20, otherwise qualified stage earns 10. Follow-up due and unanswered inquiries each earn 10. Hot starts at 80, Warm at 60 and Interested at 30. A lower score means low recorded engagement. Scores guide review order only. Functional testing deferred.

## Phase E5 · AI performance analytics

The Analytics page uses its existing date and centre filters for GET /api/v1/assistant-performance. Activity is grouped by creation date in each centre's time zone. Later decisions can update past periods. The chart includes dates with draft or Autopilot activity. The report contains aggregate counts only. CSV download follows existing Reports access.

Active Copilot and Conversations entitlement is required. Agency users also need delegated conversations in centre settings and the service agreement. Autopilot results require Automations. Tour bookings and qualifications respect the corresponding service permissions. Disabled services are excluded from totals.

Approval is approved drafts divided by approved and dismissed drafts. Edits compare saved approved text against the original suggestion. Gap counts describe flagged drafts. Mean review time uses reviewed drafts only. Simulated handoff rate divides escalations by escalations plus simulated replies. Reply time includes scheduled delays. No enrollment attribution is inferred. External costs sum recorded estimates only and unpriced requests are shown separately. No new migration, model calls or outbound delivery. Functional verification deferred.

## Phase F1 · Advertising and campaign reporting

Migration 018 extends the existing two campaign tables with separate provider mappings, dates and lifetime metrics. Campaigns and Marketing track parent inquiries. Agency Acquisition tracks daycare prospects and won clients. Updates stay local. No publishing, vendor API requests, account verification, spend controls or scheduled synchronization. Credentials are storage-only outside demo mode.

- Choose Meta Ads or Google Ads and supply both numeric IDs without spaces, prefixes or hyphens. Preserve leading zeros. A mapping is unique within one centre or the separate agency acquisition workspace.
- Import ad metrics accepts a normalized UTF-8 CSV with the columns below. Use matching platform labels and one row per mapped campaign. Report lifetime totals in the campaign budget currency. Replacing totals can reduce prior values. Missing mappings and duplicate rows reject the entire transaction. Limit 500 rows and 200 KB. POST /api/v1/campaigns/import accepts centre and content. POST /api/v1/acquisition/campaigns/import accepts content for administrators only.
- Signed lead webhook events may include an optional attribution object. The existing signature covers the entire body. Both receipt and the worker resolve the mapping in the connector's centre. An invalid mapping is rejected at receipt or skipped if unavailable during processing. Existing duplicate contacts retain their original attribution.
- Metrics use explicitly linked leads and recorded enrollments or won prospects. ROI uses manually entered contribution. Dates are planning fields. Budget warnings do not affect provider spending.

Example normalized report with fictional IDs

```csv
platform,account_id,external_id,spend,impressions,clicks
Meta Ads,111111,222222,100.00,4000,85
Google Ads,333333,444444,80.00,2000,64
```

Optional field on a signed parent inquiry

```json
{"attribution":{"platform":"Meta Ads","account_id":"111111","external_id":"222222"}}
```

Frontend build completed and local migration applied. Functional tests deferred.

## Phase F2 · Campaign planning, creative review and approval

Migration 019 adds a centre approval policy, campaign review state, private creative assets and immutable history entries. Agency acquisition remains independent. Open Campaigns as a delegated agency manager or Marketing as the centre owner. Expand a parent campaign and choose Planning, creatives & approvals.

- Create a paused campaign. Enter the platform, dates and a positive lifetime budget. The agency writes the brief, selects team members and saves up to ten variations with landing pages and optional PNG, JPEG or MP4 files up to 8 MiB each. Media uploads are saved before the revision. Files can remain unreferenced if saving fails.
- Start and complete internal review. An authorized agency manager can complete both steps. The default policy sends the brief and budget to the owner. The owner can approve or request changes with a comment. Review history retains previous previews. Existing Campaign notification preferences apply.
- Agency administrators propose policies. Owners confirm, modify or decline them. Budget only reuses an approved amount after new internal review unless the budget changed. Full management requires an owner-confirmed per-campaign limit. Larger budgets require owner approval. Changing policy invalidates clearance for future activations.
- Approval moves the campaign to Ready to launch. Only authorized agency managers may then mark it Active locally. Existing active records are preserved. Material changes require a fresh review. Active campaigns must be paused before editing terms or creative content. Status changes never publish ads or control external spend.
- The frontend build and migration completed. Functional, API, browser and messaging tests remain deferred.

## Phase F3 · Landing page builder and parent inquiry capture

Migration 020 adds one landing page per client campaign. Agency acquisition stays separate. In Campaigns, expand a paused parent campaign and choose Landing page & lead capture. The agency can edit content, choose a palette and configure optional fields. Preview forms are disabled. A stable URL is available before publication so it can be used in the creative. Local demo links only work on the local host.

Saving a page returns the campaign to Draft. The owner can inspect the page in Marketing and in the approval history. Follow the existing review policy, activate the campaign locally, then publish explicitly. Publication requires agency permission to manage campaigns and leads. Owners can unpublish. Pausing, finishing or invalidating approval withdraws the page. Public access also checks current membership and delegations. Dates remain planning fields.

The public route /p/[token] accepts one submission per recorded visit within 24 hours. The server derives the centre and campaign from the page token. Repeat email addresses keep original attribution and contact preferences. The callback request is recorded in lead activity. It does not opt a family into automated SMS or email. The five standard UTM tags are stored with visits. Reports count page loads, submitted visits and newly created leads across revisions. Source labels come from unverified URL parameters. No unique visitor or ad delivery claims are made.

Demo safeguards include a honeypot and per-campaign request limits. Email ownership is unverified. Use fictional details only. Production deployment still needs abuse protection and operational privacy review. Frontend build and local migration completed. No pages published or functional tests run.

## Phase F4 · Meta and Google Ads reporting

Migration 021 stores encrypted platform credentials and dated report snapshots. Agency admins manage centre accounts in Integrations and agency accounts in Agency Acquisition. An admin needs an active Campaigns membership, service agreement and owner delegation to connect or pull for a centre. Disconnect stays available after delegation ends. Disconnection removes the locally stored token and keeps earlier reports. It does not revoke access at the provider.

Each read is initiated and confirmed by an administrator in Provider reports on a mapped campaign. Choose 1–90 inclusive calendar days. The backend releases its transaction during vendor requests, rechecks the requesting user, mapping and credential generation before recording a result, and discards stale results. It imports a single matching aggregate row or records a sanitized error. Missing rows are never interpreted as zero spend. Centre requests create integration activity and failures notify agency admins according to their notification preferences.

Owners can read their centre's latest 30 requests per current mapping in Marketing. Reports show account currency, spend, impressions, clicks, CTR and CPC. Historical periods may overlap. They never add to or replace F1 lifetime totals. There are no external campaign mutations, background sync jobs, embedded OAuth sign-in or vendor lead imports in this phase. The signed lead webhook remains separate.

### Server configuration for a future non-demo deployment

The demo refuses provider tokens and live pulls regardless of environment flags. For a separately secured non-demo API deployment, use a persistent Fernet INTEGRATION_KEY and ADS_REPORTING_ENABLED=1. Keep configuration server-side. Choose supported provider versions for the target accounts.

- Meta uses META_GRAPH_VERSION in vMAJOR.MINOR form. Enter the numeric ad account ID and a previously issued ads_read token in the appropriate workspace. The adapter requests campaign-filtered account insights for the selected period. See the [Meta SDK account insights implementation](https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/adaccount.py).
- Google uses GOOGLE_ADS_VERSION in vMAJOR form, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET and GOOGLE_ADS_DEVELOPER_TOKEN. Enter the numeric customer ID, optional manager ID and an OAuth refresh token issued for that client. See [Google authorization headers](https://developers.google.com/google-ads/api/rest/auth) and [Google Ads Search](https://developers.google.com/google-ads/api/rest/common/search). The adapter exchanges the refresh token server-side and reads campaign metrics using Search.
- Stored legacy Google Ads and Meta Lead Ads credentials are separate from account-bound reporting credentials. No credentials were migrated.

Local migration and frontend build completed. Functional and live provider verification remain deferred.

## Phase G1 · Private parent enrollment portal

Migration 022 adds one application per lead, with an active centre membership and owner or delegated enrollment access required for management. Go to Enrollments → Parent applications, choose an open lead and create an invitation. The private invitation URL is displayed once. Copy it before leaving. Localhost links work on the demo machine only. Use fictional details only.

The /enroll page reads a random token from the URL fragment. Anyone with the link can access that application for seven days. Only the token digest is persisted. Verify the guardian separately before sharing. Replace link invalidates the old invitation and keeps answers. Revoke link stops access while preserving the application. Closing stops access and permits a new invitation that clears prior answers after confirmation. Marking the lead lost closes the application.

Parents can save a draft, submit, view status and feedback, and respond to change requests. Draft answers are private until submission. Application decisions use version checks. Reviewers can request changes or approve. An approved application reserves no space until an authorized user confirms monthly revenue and enrollment. The existing enrollment transaction checks capacity, scheduled tours and the approved program and date. Leads without an open portal application keep their manual enrollment workflow.

This phase includes in-app review notifications and manual invitation sharing. No automatic invitation delivery, guardian identity verification, document collection, signatures or payments. Frontend build and local migration completed. Functional testing remains deferred.

## Phase I · Agency client acquisition and sales pipeline

Migration 023 extends the existing Agency Acquisition workspace. Only agency administrators can manage prospects, assign sales responsibility to another active administrator in their agency and view activity history. Parent leads and agency acquisition prospects remain separate. Existing prospects retain their original stage and campaign.

- Stages include New, Contacted, Discovery, Qualified, Proposal, Negotiation, Won and Lost. The sales view supports search, campaign and administrator filters, stage counts, overdue and missing follow-ups, discovery calls and won opportunities awaiting onboarding.
- Follow-up dates use the viewer’s local calendar. Discovery times display in the viewer’s time zone. Recording calls, meetings and email notes does not send anything or create external calendar events.
- Open and won values are estimates grouped by currency. USD is an editable default. Win rate is won divided by all closed deals. Closing clears outstanding next steps. A lost deal needs a reason.
- A won prospect can link to one existing childcare centre in the same agency and open Client Onboarding. No automatic centre creation, membership change, invitation, checkout or payment processing occurs. Skool remains responsible for payments.
- Local migration and frontend build completed. Functional testing deferred.
