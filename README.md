# CareScale

See [CareScale V2 implementation and release notes](docs/redesign.md) for the current public routes, onboarding flags and migration requirements.

**Helping childcare businesses grow.**

CareScale combines childcare CRM, campaigns, enrolment, communications and AI-assisted follow-up for independent childcare businesses and agencies. See the [Phase 1 inspection, decisions and limitations](docs/carescale.md).

[Architecture](docs/architecture.md) · [Roadmap](docs/roadmap.md) · [Progress and limitations](docs/progress.md)

## Local demonstration

Use fictional data only. Demo mode grants unrestricted identity switching. Keep both services on loopback. The included Compose configuration is for local demos only.

For Docker Compose, set `POSTGRES_PASSWORD` in the ignored root `.env` file. Generate a value with `openssl rand -hex 24` for a new database or use the existing password for an existing volume. Run `docker compose up --build` on a machine with Docker or use the native setup below. Open [the dashboard](http://127.0.0.1:3100) and [API documentation](http://127.0.0.1:8100/docs).

After seeding the current schema, open [owner access](http://127.0.0.1:3100/owner) and choose **Explore independent owner demo** for a fictional standalone business. Use Settings to add locations and Switch Workspace to move between them.

Owners can go directly to [Owner sign in](http://localhost:3100/owner). Use the centre-specific demo code shown under Owner code on the agency centre page. Signing out clears the tab session. Demo codes and role switching are for local fictional data only. Live accounts use Clerk.
1. Enter as agency admin. Add a centre with an enrollment count within capacity. The default plan assigns eleven tasks. Manage templates to customize the checklist.
2. Open as owner. Expand a priority and submit a written response. Never enter credentials or personal information.
3. Return to agency. Expand the submission, add feedback and approve or request changes. Click the centre name to check progress and switch to its owner again.
4. Use Assign plan to apply a saved checklist across centres. Repeated titles within the same template and centre are skipped. Editing the tier changes its label only.

## Native setup

Use Python 3.12, Node 20.20+ and PostgreSQL 15+. On a fresh, isolated local cluster with an administrative login, create the database and role once.

```sh
createdb levels
psql levels -f infrastructure/init.sql
```

For the existing private cluster on this Mac, skip creation and run these commands from the project root before starting the API.

```sh
export PGHOST="$PWD/.pgsock" PGPORT=55436
pg_ctl -D .pgdata status || pg_ctl -D .pgdata -o "-k $PGHOST -h '' -p 55436" -l .pglog start
```

Start the API from the project root.

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.lock
export DEMO=1 DATABASE_URL=postgresql+psycopg:///levels
alembic upgrade head
python -m app.seed
uvicorn app.main:app --port 8100
```

Start Next in another terminal.

```sh
cd frontend
npm ci
NEXT_PUBLIC_DEMO=1 npm run build
NEXT_PUBLIC_DEMO=1 npm start -- -H 127.0.0.1 -p 3100
```

## Checks

In the activated backend environment run `pytest -q`, `ruff check app alembic test_api.py` and `mypy app --check-untyped-defs`. Use a disposable seeded database. From frontend run `npx eslint app proxy.ts demo.spec.ts`, `npx tsc --noEmit` and `npx playwright test demo.spec.ts`. The browser test needs Chrome and running servers and creates a centre each run.

## Independent business provisioning

Run `alembic upgrade head` before starting the API and worker. A trusted operator can provision a new business with an unused, verified Clerk subject in the backend environment.

```sh
python -m app.provision --business "Example Nursery" --owner "Example Owner" --subject "$OWNER_CLERK_SUBJECT" --capacity 40 --zone America/New_York
```

Each location starts with its own centre records. Enter its address, local operating hours, currency, language and contact details in Settings. Location hours use one interval per open day. Agency administrators can share their name and representative ID from Settings. Owners verify both values, confirm access and select delegated services. The representative opens the location in Switch Workspace. Review the [scope of agency access](docs/carescale.md) before granting access.

Set `NEXT_PUBLIC_DEMO_BOOKING_URL` to a trusted scheduling URL before the frontend build. The site displays an availability notice if it is unset. Keep demo mode local. Continue using the original database and PostgreSQL role names when upgrading existing installations.

## Clerk staging prerequisites

Use a fresh database without demo users. Provision the first agency and admin subject in users manually. Disable both demo flags before build and runtime. Supply environment variables from .env.example to the corresponding processes. Configure a trusted Clerk verified_email string claim derived only from a verified address for invitation redemption. Invitations are private one-use codes shared manually and expire after seven days. Verify issuer, origin and email claims with a staging tenant before relying on this path. Use a separate migration owner and restricted runtime login allowed to assume levels_api. Never deploy the demo containers with real data.

## Dashboard and notifications

Start a third terminal in backend with the same local database environment and activated virtual environment. Run `python -m app.dispatch` to check overdue tasks every minute. Compose includes this worker. It requires a trusted database connection with access across workspaces. Keep it separate from API credentials in deployment.

Open the agency and owner pages in separate tabs. New task submissions appear in the agency bell. Open a notification to review evidence. Decisions return to the owner inbox. The bell includes status and category filters and read controls. Use Ctrl+K or Command+K for search. The avatar opens account settings, appearance and sign-out.

Agency Settings accepts community and membership URLs on skool.com. Memberships → Plans controls report access by tier. No external URLs are inferred from an agency name. Premium and VIP include reports in the demonstration data.

Outside demo mode, configure SMTP_HOST, SMTP_PORT (implicit TLS, default 465), SMTP_FROM, SMTP_USER, SMTP_PASSWORD and WEB_ORIGIN on the worker and API, then opt in from a verified account. No email is sent in demo mode. Delivery retries stop after five failures. Monitor notifications with mail_pending and attempts. SMTP delivery is unverified and may repeat if interrupted after sending.

The notification stream uses authenticated fetch with SSE, reconnecting every 30 seconds. Changes are checked every two seconds, with a 15-second dashboard refresh as fallback. Each connection releases the database connection between checks. Current history is unpaginated.

## Phase 3 walkthrough

Open Parent Leads in the agency dashboard. Switch between All authorized centres, Acorn House (delegated) and Bright Beginnings (view only). Use Agency Acquisition for daycare prospects and the agency’s own campaigns. Owners can adjust delegation and their centre time zone in Settings.

Create a parent inquiry for Acorn House, then open it in the owner pipeline. Record a conversation or book a tour. Close any scheduled tour before enrolling. Choose Enroll, enter program, start date and expected monthly revenue, and confirm. Check the agency enrollment register, Analytics and capacity. Only use fictional data in demo mode.

CSV import accepts one centre per batch, up to 250 rows and 200 KB. Required columns are name,email,source. Optional columns are phone,age_range,schedule,desired,follow_up. Export contacts appears when a single centre is selected. Exports contain the filtered contact fields, excluding history and enrollment information.

## Phase 4 walkthrough

1. Enter the agency dashboard and open Memberships → Plans. Create a plan and select the additional features. Core dashboard, task, parent inquiry and enrollment access is included while operational access is active.
2. In Clients, expand a centre and choose a plan. Set billing period, state and any end date, grace period or export window. Use feature overrides for one centre only. The browser displays local time and the API accepts timestamps with offsets.
3. Select the services included in the agency agreement. An owner must independently allow each service in Settings. Agency management also requires the corresponding feature. Internal agency oversight remains available.
4. Review Skool manually before checking the reconciliation box. Supply the external member identifier. This records the review without contacting Skool or collecting payment.
5. Open the owner account in another tab. Verify Reports and Membership. Suspension immediately denies operations. Reactivate by selecting active and clearing or extending a past end date. History lists recent changes.

Migration 006 preserves existing tier access. New demo databases start with conversation history on Standard, plus tours, campaigns, bulk tools and reports on Premium and VIP. These are editable examples. In a newly provisioned agency create a plan before adding its first centre.

## Phase 4.5 walkthrough

1. In Team Management, choose Invite member. Select a centre, enter a fictional email and choose a role. Owners can invite staff in My Team. Share codes privately. Pending invitations expire after seven days.
2. In another browser tab open [Owner and team sign-in](http://localhost:3100/owner). Expand Accept a demo invitation and enter a display name, invited email and invitation code. Save the new personal code and enter it in the sign-in field. Demo mode does not verify mailbox ownership. Outside demo mode use Clerk and redeem the invitation after signing in.
3. Open Growth Action Plans → New task. Assign the new teammate, choose a deadline and optionally set a recurrence. Select Include in onboarding to count the assignment toward onboarding progress.
4. In My Tasks, submit a written response or upload evidence. Open the agency review queue, download the attachment and approve or request changes. Files remain available in Documents. Supported uploads are PDF, PNG, JPEG and MP4 up to 16 MiB. Use only trusted fictional files.
5. Add campaign budgets and attributed contribution before advertising costs. ROI is 100 × (contribution − spend) / spend. The UI omits ROI when contribution is missing or spend is zero. No projected enrollment revenue is substituted.
6. Open Analytics to filter the inquiry chart by date. The chart counts inquiries received in the selected period and their conversions through today. The summary cards retain their all-time or current-month scope. Eligible users can download the chart data or the task report as CSV.
7. In agency Settings, configure the signed-in workspace name, accent and a PNG logo up to 100 KiB. The public login remains neutral.

Run migrations before restarting the API. The backend refuses demo authentication when APP_ENV=production or CLERK_ISSUER is configured. Local tests create records and must point at a disposable database.

## Local integrations and automations

Run migration 009 and keep the API and `python -m app.dispatch` running against the same database. The demo uses an automatically generated Fernet key in `backend/.env.demo-vault` or a shared private Compose volume. Outside demo mode both processes need the same `INTEGRATION_KEY` supplied by a secret manager. Losing the key prevents decryption of existing credentials and pending payloads. Use fictional data locally.

In the agency dashboard, open Automations and choose Acorn House. Enable New parent inquiry and save. Add a parent under Parent Leads for that centre. Check Run history and the owner’s My Tasks. Rules start off and apply to future events. The uncontacted timer defaults to 24 hours. Timing changes affect new events. Monthly checks alert once per centre per month as soon as enrollment starts fall below the goal. Errors retry automatically with exponential backoff for up to five attempts. Failed runs support manual retry.

Under Integrations, create a Lead webhook and save its one-time signing key privately. Send a POST to the displayed URL with UTF-8 JSON containing `name`, `email` and optional `source`. The connector determines the centre. Include these headers.

- `X-CareScale-Timestamp` is the decimal Unix time in seconds within five minutes of the server.
- `X-CareScale-Event` is a canonical lowercase UUID. Reuse it on retries.
- `X-CareScale-Signature` is the lowercase hex HMAC-SHA256 using the displayed key as UTF-8 bytes. Sign the timestamp, a period, the event UUID, another period and the exact raw request bytes.

HTTP 202 acknowledges receipt. Check Automations for the final import result. Duplicate event IDs and existing parent emails are ignored within the centre. Rotation or disconnection invalidates queued deliveries from the previous key. Vendor synchronization is unavailable. Non-demo vendor credential storage does not verify tokens or contact providers.

## Parent communication demo

Open Conversations, select Acorn House and use Add demo parent. Choose Simulate parent for an incoming message. Record fictional channel consent in Parent details before replying. The simulator never contacts parents. See [setup, webhook format and limitations](docs/progress.md#parent-communication--phases-a-and-b).

## Communication workflows

On the owner dashboard, open Intelligence → Automations. Enable New parent welcome and save. In Conversations, select Include fictional SMS consent and Add demo parent. Open the new thread to see the simulated message. Use Scheduled & history to inspect pending and cancelled messages. Run the dispatch worker alongside the API. See [Phase C setup and limits](docs/progress.md#parent-communication--phase-c).

## Enrollment Copilot simulator

Open AI Assistant as an owner or AI Assistants as an authorized agency user. Set the centre to Copilot, confirm its public information and save. In Conversations, open an active thread and use Draft with Copilot under Reply. Only explicit staff approval sends a simulated reply. See [setup and limitations](docs/progress.md#phase-e1--enrollment-copilot-simulator).

Use hash-delimited placeholders in communication templates, for example `Hi #parent_first_name#, welcome to #daycare_name#!` See the editor for all eight supported variables. Migration 014 converts saved rules and pending messages.

## Optional OpenAI Copilot

Use fictional data on the local demo. External generation is disabled by default. No additional key is needed for the simulator.

1. Install the updated backend dependencies from requirements.lock, then run `alembic upgrade head`. The API uses the [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/agents/) and structured model output.
2. Provide the API server with `OPENAI_API_KEY`, `COPILOT_OPENAI_ENABLED=1` and `COPILOT_OPENAI_MODEL` set to an available Responses model supporting structured outputs. See the [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart). Keep secrets server-side, outside source control. For native startup export the variables before starting the API. Compose passes them only to the API container. Do not expose the demo server publicly.
3. Optionally supply `COPILOT_INPUT_USD_PER_MILLION`, `COPILOT_CACHED_USD_PER_MILLION` and `COPILOT_OUTPUT_USD_PER_MILLION` as decimal USD rates for the selected model. Restart the API. Unknown rates leave requests unpriced. Estimates use reported tokens and are not billing receipts.
4. Select the centre under AI Assistants or AI Assistant. Select OpenAI and Copilot, review public-facing facts, confirm verification and save. Only authorized managers can change the provider. Staff must confirm each external request in Conversations. Requests may incur OpenAI charges. Confirm your authorization to share the information before continuing.
5. Review the result and edit the suggested reply. Demo approval simulates delivery. Outside demo mode, approval saves unsent text under Recent draft activity. No live parent messaging or autonomous tools are enabled. To disable external generation, set the centre to Manual or disable the server flag and restart the API.

The API sends up to 12 recent non-internal messages, capped at 800 characters each, selected enrollment preferences, lead stage and verified public facts. Basic contact redaction cannot guarantee anonymization. Do not use real family information in the demo. For limits and test coverage see docs/progress.md.

## Phase E2 · Demo Autopilot

Migration 016 and the dispatch worker support an optional local rule-based responder. The operating mode appears in AI Assistant for owners and AI Assistants for agencies. It starts disabled and only operates in demo mode with the simulator. It can modify fictional CRM and tour records after explicit activation. See docs/progress.md for limits and deferred verification.
