# DeltaPro architecture

## Tiers

```
Browser (pages, components)      src/app/**/page.tsx, src/components/**
        │  HTTPS JSON only (fetch /api/...)
API tier (controllers)           src/app/api/**/route.ts
        │  parse + validate (zod), authorise (role, plan feature), call one service
Application tier (services)      src/services/**, src/integrations/**
        │  business rules, transactions, events, notifications, audit
Data tier                        src/lib/prisma.ts, src/server/db/tenant.ts
        │  tenant-scoped Prisma client
PostgreSQL (Neon)
```

`scripts/check-layers.mjs` runs before every build and fails it if a page or component imports
server code, or if an API route imports the database client directly.

## Multi-tenancy

- Each customer is an `Organization`. Tenant-owned tables carry `organizationId`.
- `route()` in `src/lib/api.ts` reads the organization from the session, checks it is active, and runs
  the handler inside `runWithTenant(orgId)` (`src/server/context.ts`, AsyncLocalStorage).
- The Prisma extension in `src/server/db/tenant.ts` adds `organizationId` to every query's `where` and
  to every create, so a query cannot return another organization's rows. Nested creates are not
  rewritten; services set `organizationId` on them explicitly.
- Cross-tenant work (event dispatcher, cron fan-out, SCIM token lookup, auth adapter) uses `rootPrisma`
  or `runAsSystem()` explicitly, then enters each organization's context for the actual work.
- Emails are unique across organizations: one login belongs to one company. Sign-up creates an
  organization (the person becomes ADMIN) unless an organization has claimed the email domain and
  allows domain join; SSO sign-ins follow the same rule.

## Accounts and sign-in

- **Sign-up** (`services/accounts.ts`) emails a signed, 24-hour link and creates nothing. Opening it and choosing a password creates the account, organization and role.
- **Admin by email:** `AUTH_ADMIN_EMAILS` applies only to a confirmed address (sign-up link, reset link or trusted SSO).
- **SSO** goes through `authorizeSso()`. Google must report `email_verified`. Microsoft counts only with a single-tenant `AUTH_MICROSOFT_ENTRA_ID_ISSUER` or the `xms_edov` claim. A password set before the address was confirmed is removed.
- **Domains:** only an admin with a confirmed address at a domain can claim it or turn on domain join.
- **Sessions** end within about 5 minutes of a password change.
- **Rate limits** (`server/rate-limit.ts`) are counted in Postgres under hashed keys. If the table is unreachable they log an error and let requests through.
- **Connector credentials** need `INTEGRATIONS_ENCRYPTION_KEY`, separate from `AUTH_SECRET`. Move old rows with `npm run db:reencrypt-credentials`.
- **Email:** production needs `RESEND_API_KEY` and `EMAIL_FROM`. Links are never written to production logs.

## Tests

```
npx prisma dev -d -n deltapro-test            # local throwaway Postgres, prints its URL
DATABASE_URL=<url> npx prisma migrate deploy
TEST_DATABASE_URL=<url> npm test
```

`DATABASE_POOL_MAX` caps open connections per server instance (10 if unset).

Without `TEST_DATABASE_URL` the database tests are skipped. They refuse any host but localhost. `npm run db:seed-dev -- <your email>` adds a demo team to a local database.

## Plans

Defined in `src/server/plans.ts`. `route(handler, { feature })` returns 402 with
`{ error, details: { feature, plan } }` when the organization's plan lacks the feature; pages show
`UpgradeNotice` from `src/components/use-api.tsx`. Seat limits are checked whenever someone is
created or reactivated, in the same transaction, so two at once can't share the last seat. Connectors are
gated by `connectorFeature()`: when created, switched on or used by hand (`assertPluginActive`), and when
the dispatcher or a job runs them.

| Feature key | Starter | Growth | Enterprise |
|---|---|---|---|
| core HR, attendance, leave, holidays, rota, projects, documents, email | ✓ | ✓ | ✓ |
| `onboarding`, `payroll`, `expenses`, `assets`, `integrations.basic` | | ✓ | ✓ |
| `performance`, `integrations.advanced`, `audit` | | | ✓ |

## Modules

| Module | Service | API | Page |
|---|---|---|---|
| Home | `home.ts` (one ranked list of what needs the person, with the reason) | `/api/home` | `/dashboard` |
| Organization, plans, sign-up | `organizations.ts`, `accounts.ts` | `/api/organization`, `/api/auth/register` | `/organization`, `/signup` |
| Locations | `locations.ts`, `region.ts` | `/api/locations` | `/organization` |
| Time off | `leave.ts`, `leave-policies.ts`, `holidays.ts` | `/api/leave/*`, `/api/leave-policies`, `/api/holidays` | `/leave`, `/holidays` |
| Directory | `users.ts`, `privacy.ts` | `/api/employees` | `/employees`, `/employees/[id]` |
| Attendance | `attendance.ts`, `attendance-queries.ts` | `/api/attendance/*` | `/attendance` |
| Payroll | `payroll.ts`, `payroll-packs/*` | `/api/payroll/*` | `/payroll`, `/payroll/payslips/[id]` |
| Contractor invoices | `invoices.ts` | `/api/invoices` | `/invoices` |
| Expenses, assets | `expenses.ts`, `assets.ts` | `/api/expenses`, `/api/assets` | `/expenses`, `/assets` |
| Onboarding, documents | `onboarding.ts`, `documents.ts` | `/api/onboarding/*`, `/api/documents` | `/onboarding`, `/documents` |
| Performance | `performance.ts` | `/api/performance/*` | `/performance` |
| Work | `tasks.ts`, `workspace.ts` | `/api/tasks`, `/api/projects`, `/api/docs/*` | `/tasks`, `/projects`, `/docs` |
| Audit log | `audit-log.ts` | `/api/audit` | `/audit` |
| Plugins and AI assistants | `plugins/`, `oauth/`, `mcp/`, `pending-actions.ts`, `src/integrations/` | `/api/integrations`, `/api/oauth/*`, `/api/mcp` | `/integrations`, `/connected-apps`, `/confirm/[id]` |

## Countries, currencies and time

- **Whose rules apply:** the person's own timezone, then their location's country, currency, timezone and working week, then the organization's. `regionForUser()` in `services/region.ts` is the one place that decides this.
- **Formatting** goes through `src/lib/region.ts` on the server and `useRegion()` in the browser. Do not format dates or money by hand.
- **Days are `yyyy-MM-dd` strings** or midnight UTC, and never shift with a timezone. Moments are timestamps shown in the viewer's or the person's timezone.
- **Leave policies** are per organization. One for a country replaces the general one with the same code. Balances are brought in line with the policies when they are read, and once a day by the `leave` job.
- **Payroll packs** (`payroll-packs/`): a pack calculates one country's deductions. `IN` is the only one so far. Every other country uses `generic`, which applies only the deductions you enter. Add a pack only with an official source for each rate and a date for it.
- **Amounts in different currencies are never added together.**

## Scheduling

Scheduling runs entirely on the server:

| Piece | File | Notes |
|---|---|---|
| Engine | `src/services/scheduling/engine.ts` | Pure and deterministic (seeded). Rules: fixed shifts, forward rotation, no back-to-back extreme shifts, streak limits (1 extreme / 2 normal), min-then-max staffing, leave, fairness tie-breaks. Returns coverage warnings. |
| Access | `scheduling/access.ts` | ADMIN/HR manage all teams; a PM manages teams they lead; everyone sees teams they are on. |
| Setup | `scheduling/setup.ts` | Teams (working days, cover days, timezone, limits), members, shifts (with reorder), rota-only time off merged with approved leave requests. |
| Rotas | `scheduling/rotas.ts` | Preview → draft → publish. Edits are tracked as overrides; swaps are logged and can be marked paid back; weekend cover continues from the last published rota; CSV export; "my schedule". |
| Swap requests | `scheduling/swaps.ts` | Requester → colleague accepts → team lead approves → swap applied in one transaction. |
| Insights | `scheduling/insights.ts` | Per-person load (periods, extreme, weekends, support), unevenness score, history matrix, swap log. |

API lives under `/api/scheduling/*`. Only published rotas emit `rota.*` events to connectors; drafts stay private to managers.

Screens: `/rota`, `/weekend`, `/support`, `/swaps`, `/matrix` (insights), `/admin` (Workforce setup: people, shifts, time off, teams, roles, attendance policy).

## Design system ("Orbit")

Tokens in `src/app/globals.css`, page kit in `src/components/page.tsx`, shell in `src/components/app-layout.tsx`. Dark by default with a matching light theme; Geist and Geist Mono. `.surface` is an edge-lit panel, `.aurora` the light behind the shell, and `.tint` keeps data colours (`--c`) readable on both themes. The 24-hour dial (`shift-dial.tsx`) is the signature element: use it only for real shift times. Glow and pulses mean "live now" and nothing else. All motion stops under reduced motion.

Module marks are drawn in `src/components/module-icons.tsx` on a 48-unit grid, one gradient family per area. Use `<ModuleIcon name="rota" />` with a text label beside it. The icon tray in the top bar (`module-tray.tsx`) lists every module the person can open, with their pins first. Small action icons stay Lucide.

### Logo

A D whose bowl is the day, split into day and night, with a delta moving into it as "now". `src/components/brand.tsx` draws it in the app; `scripts/brand-icons.mjs` holds the same shapes for the icon files. Change both, then run `npm run brand:icons`. `AskIcon`, in the same file, marks Delta and anything AI does; use it for nothing else.

### Graphics and motion

- `globe.tsx` draws the world on a canvas: daylight and working hours are worked out from the present time, never invented. It pauses off screen, has a pause button, and starts still when reduced motion is set. `land.ts` is the coastline (Natural Earth, public domain).
- `landing-art.tsx` holds one small drawing per module.
- Motion lives in `globals.css`: `.reveal` and `.art` follow the scroll, `.page-enter` brings in a page's blocks in turn, `.logo-busy` is the loading mark. Every one starts from the finished state, so content still shows where the browser lacks the feature, and none runs with reduced motion.
- Animate `transform` and `opacity`. Use `backwards`, not `both`, on anything that can hold a menu or a dialog: a transform left behind traps them.

## Cover, live floor and the assistant

- `scheduling/guard.ts` is pure: rest and hours checks, the shift each person really works on a day (`planFor`), and cover ranking. Limits and their sources are in `docs/feature-plan.md`.
- `scheduling/cover.ts`: absence → ranked stand-ins → offers → the first to accept fills it, in one transaction. Reasons stay between the person and their lead.
- `scheduling/live.ts`: who is on, due, late or away in each team's own timezone. Only a team's manager sees who is late.
- `services/assistant`: `ask()` never writes. A change comes back with a signed, 10-minute token tied to the person, and `confirmAction()` runs it through the normal services with their permissions. The parser needs no AI key. With one, the model only sees the sentence and only picks from a fixed list of requests.

## Isolation, money and personal data

- **Fails closed.** A query on a tenant table with no organization in context throws. `organizationId` is `NOT NULL` with a foreign key everywhere except `User` (an SSO account exists for a moment before it gets one). Ids of people sent by a client go through `assertPeople()`.
- **Second lock in the database.** With `DATABASE_RLS=on`, queries made for an organization run as the `deltapro_app` role, and Postgres row-level security hides every other organization's rows, even from raw SQL that forgot the filter (`server/db/rls.ts`). It is off by default because each query then takes extra round trips. Run the app in the same region as the database and measure before turning it on. `rootPrisma` still uses the owner role, which is not limited.
- **Money** is `DECIMAL(14,2)`; the data tier hands it to the app as a number (`server/db/money.ts`).
- **Tax ids and bank details** are encrypted with a key derived from `INTEGRATIONS_ENCRYPTION_KEY` and shown as the last four characters. Losing that key loses the values, so back it up.
- **Data requests:** Settings → Your data exports everything about a person. An admin can erase a deactivated person from the directory. Statutory records stay.
- **Rota edits** carry a version. A stale edit gets a 409 instead of overwriting someone's change.
- **Plans** can be lowered by an admin. Raising one by hand needs an address in `PLATFORM_ADMIN_EMAILS`. With billing on, a paid subscription sets it.

## Billing

Paddle sells the plans as merchant of record, so it handles cards, invoices and sales tax. Off until all five `PADDLE_*` variables are set.

- `services/paddle.ts` talks to Paddle; `services/billing.ts` copies what it says onto the organization.
- **A payment counts only for a checkout our server started** (`BillingCheckout`). Custom data on a payment is never trusted, because anyone can open a Paddle checkout with the browser token.
- The webhook is only a hint. After checking the signature, the app asks Paddle for the current state, so order, repeats and delays don't matter. A daily job repairs missed ones.
- A plan set by hand is never changed by billing. If such an organization pays anyway, an alert goes to the operator.
- Changing a price id is safe for existing subscribers: they keep their plan, and cancelling still works. They can't change seats in the app until they are moved to the new price.

Setting it up, in the sandbox first:

1. Create Growth and Enterprise products, each with a price billed monthly. Raise each price's maximum quantity, which is 100 by default: 200 for Growth and a high number for Enterprise.
2. Set the default payment link to `<APP_URL>/organization`. For live, get the site approved in Paddle.
3. Create an API key that can read prices, read and write transactions and subscriptions, and create customer portal sessions. Create a client-side token.
4. Add a notification destination at `<APP_URL>/api/billing/webhook` with every `subscription.*` event, and copy its secret.
5. Set the variables, then try a purchase, a seat change and a cancellation.

## Long lists

`src/lib/paging.ts` pages by the last row's values, so rows added meanwhile are neither skipped nor repeated. Lists return 50 rows (500 at most) and a `nextCursor`. Filters and totals run on the server and cover every row. On screen, use `usePaged` and `ShowMore` from `components/paged.tsx`.

## Files

- Documents and receipts can be up to 4 MB, because Vercel refuses larger requests. They live in Postgres until the `STORAGE_*` settings name a private S3-compatible bucket; new ones then go there. `npm run files:move` moves the old ones and can be stopped and run again.
- The bucket must be private. The app checks permission, then redirects to a link that works for a minute.
- `FileRemoval` lists files to delete. A key goes on the list before its upload and comes off in the transaction that saves the document, so a crash can't leave a file nobody owns. The `cleanup` job empties the list and retries what fails.
- Don't turn the bucket off once it holds files: they can't be opened without it.

## Push notifications

- Off until the `VAPID_*` keys are set. Each person turns them on per device in Settings, and signing out turns that device off.
- `notify()` sends after the response, once the change is saved. Notifications made by background jobs and scripts appear only in the app.
- The service worker (`public/sw.js`) only shows notifications. It caches no pages.
- Changing the keys means everyone has to turn notifications on again.

## Offices and holidays

- Office clock-ins are checked against the office of the person's location, or the main office in the attendance settings if theirs has none.
- Adding or deleting a holiday counts open and approved leave on that date again, corrects the balance and tells the person. Leave that has ended doesn't change.

## Background jobs and monitoring

- `vercel.json` runs the jobs daily, the most Vercel's Hobby plan allows. `.github/workflows/jobs.yml` runs them every 30 minutes once the `APP_URL` and `CRON_SECRET` repository secrets are set.
- `/api/health` answers 503 when the database is down or a job is failing or overdue. Point an uptime monitor at it.
- `ALERT_WEBHOOK_URL` (a Slack incoming webhook) gets a message when a job starts failing or a delivery gives up.
- Logs are one JSON object per line. API errors show people a reference that finds the log line.

## Changing the schema

1. Edit `prisma/schema.prisma`, then `npx prisma migrate dev --name what_changed` against a local database.
2. Commit the migration. CI applies every migration to an empty database and checks the result equals the schema.
3. A new table with `organizationId` also needs adding to `TENANT_MODELS`, a grant to `deltapro_app` and the `tenant` policy (copy them from `20261224010000_row_level_security`).
4. Run `npx prisma migrate deploy` against production before deploying code that needs it. Never use `db push` there.

A database made with `db push` needs `npx prisma migrate resolve --applied 0_init` once, before the first `migrate deploy`.
