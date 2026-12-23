# Platform architecture review and upgrade plan

Reviewed 22 December 2026 against the working tree. Status on 23 December 2026: phases 0 to 4 are built, and phase 5 has paging and rota versions. The findings below describe the state at review time.

## Recommendation

Keep the modular monolith: one Next.js app, one Postgres database, the outbox for integrations. The tiers, tenant scoping and outbox are sound for this product's size, and splitting into services would add cost without fixing any problem found here. Put the effort into five gaps, in this order: account security, tenant isolation that fails closed, safe delivery (tests, migrations, CI), reliable background jobs, then data and compliance.

## What exists today

```
Browser ── Next.js 15.5 (pages, /api route controllers)
             └─ services/ + integrations/      (enforced by scripts/check-layers.mjs)
                  └─ Prisma 7 + tenant extension ── Neon Postgres (pooled)
                       └─ OutboxEvent → Delivery → 12 connectors
Triggers: after() following a request, plus /api/cron/* called by an external scheduler
```

Worth keeping: layered code with a build check, one `route()` guard for session, role and plan, transactional outbox with `SKIP LOCKED` claims and backoff, AES-256-GCM connector credentials, and a pure, deterministic rota engine and payroll calculator.

## Findings

| # | Severity | Finding | Evidence |
|---|---|---|---|
| 1 | Critical | Sign-up never verifies the email. Someone can register an address they don't own, including one listed in `AUTH_ADMIN_EMAILS` that has no account yet, and get the ADMIN role. If an organization turns on domain join, anyone can type an `@company` address and get in. | `api/auth/register/route.ts`, `services/accounts.ts`, `services/organizations.ts` |
| 2 | Critical | SSO sign-in links to any existing account with the same email. Combined with #1, an attacker can register a victim's address first and keep password access after the victim signs in with Google. | `allowDangerousEmailAccountLinking` in `src/auth.ts` |
| 3 | High | Tenant scoping fails open. With no organization in context, queries on tenant tables run unfiltered. `organizationId` is nullable on every tenant table, and the database has no row-level security behind the application filter. | `server/db/tenant.ts`, 38 nullable columns in the schema |
| 4 | High | No automated tests, no CI, and ESLint is skipped in builds. | 0 test files at review time (account security tests since added), no `.github`, `next.config.ts` |
| 5 | High | Schema changes go straight to the live database with `db push`: no migration history, review step or rollback. | no `prisma/migrations` |
| 6 | High | Nothing in the repo schedules `/api/cron/*`. Unless a scheduler is set up elsewhere, failed deliveries never retry, stale sessions never close and HRIS syncs never run. | no `vercel.json`; `services/jobs.ts` |
| 7 | High | No rate limiting on sign-in, sign-up or password reset. | no limiter in `src` |
| 8 | High | An organization admin can switch to any plan for free. There is no billing. | `updateOrganization` |
| 9 | Medium | Salaries, payslips and expenses are stored as floating point. PAN, UAN and bank account numbers are plain text, masked only on display. | `SalaryStructure`, `Payslip`, `ExpenseClaim` |
| 10 | Medium | Uploaded files (up to 5 MB each) live in Postgres, which grows backups and streams every download through the app. | `Document.content Bytes` |
| 11 | Medium | Connector credentials fall back to a key derived from `AUTH_SECRET`, so rotating that secret makes them unreadable. | `integrations/crypto.ts` |
| 12 | Medium | Most list queries have no limit (about 88 `findMany` calls, 22 `take`). Fine for a small company, slow for a large one. | `src/services`, `src/integrations` |
| 13 | Medium | No error tracking, tracing or structured logs. Failures reach `console.error` only. | `src/lib/api.ts` |
| 14 | Medium | Rota assignments are JSON on the rota row, so two managers editing at once can overwrite each other, and shift history can't be queried or constrained. | `RotaGeneration.assignments` |
| 15 | Deadline | Next.js 15 security releases are reported to end 31 January 2027. | see Sources |

Fixed during this review: approving a swap request used two separate steps, so a double click could apply the swap twice. It now runs in one transaction.

## Target

```
Next.js 16 app (proxy.ts, route controllers, rate limiter)
  └─ services (unchanged boundaries)
       └─ Prisma, tenant context REQUIRED ── Neon: non-owner role + row-level security
            ├─ outbox → job runner with a committed schedule → connectors
            ├─ private object storage for documents
            └─ billing webhooks → organization plan
CI: lint, types, layers, tests, tenant-isolation tests → migration → deploy
Errors, traces and job health → monitoring with alerts
```

## Phases

Each phase ships on its own. Sizes are relative.

### Phase 0: close the account holes (built, see "Accounts and sign-in" in architecture.md)
- Require a verified email before a sign-up gets a role, joins an organization or claims a domain.
- Grant bootstrap ADMIN only after verification or SSO.
- Link SSO only to accounts whose email is verified, and clear an unverified password when linking.
- Rate-limit sign-in, sign-up and reset by IP and account.
- Require `INTEGRATIONS_ENCRYPTION_KEY`, re-encrypting any credentials stored under the fallback key.
- Until this is deployed, set `AUTH_ALLOW_SIGNUP=false` in production.

**Done when** an unverified address can't get a session, a role or an organization, proven by tests.

### Phase 1: safe delivery (medium)
- Baseline Prisma Migrate from the current schema; stop using `db push` on shared databases. Use Neon's direct URL for migrations and the pooled URL at runtime.
- Add tests, starting where mistakes cost most: rota engine, payroll calculation, leave balances, role checks, and organization A never reading organization B.
- Add CI for lint, types, layers, tests and build. Test migrations on a Neon branch per pull request.
- Upgrade to Next.js 16, including `middleware.ts` → `proxy.ts`. This has the 31 January date, so do it as soon as the first tests exist.

**Done when** no change reaches production without passing CI, and the app runs on a supported Next.js.

### Phase 2: tenant isolation that fails closed (medium to large)
- Throw when a tenant table is queried with no organization and no explicit `runAsSystem`.
- Backfill, then make `organizationId` required with a foreign key.
- Add row-level security with a non-owner database role and a transaction-scoped tenant setting. Start with payroll, documents and employee tables.

**Decide with a spike first:** row-level security through a pooler needs each request's queries inside a transaction, and this can clash with existing `$transaction` calls. Measure latency before rolling it out everywhere. The first two items stand on their own if the spike fails.

**Done when** isolation tests pass with the application filter deliberately turned off for the protected tables.

### Phase 3: reliable jobs and visibility (medium)
- Commit the job schedule to the repo and alert when a job hasn't run.
- Keep the outbox as the source of truth. Process organizations in batches so one slow sync can't block the rest.
- Add error tracking, request IDs, structured logs without personal data, and alerts on dead deliveries.

**Done when** a failed delivery retries unattended and a stopped job raises an alert.

### Phase 4: data, billing and compliance (large)
- Move money to `Decimal` or integer paise, reconciling old and new payslip totals.
- Encrypt PAN, UAN and bank details in the application, with audited access.
- Move documents to private object storage with short-lived links.
- Connect a payment provider and change plans only from verified billing events.
- Add export, erasure and retention rules for employee data, plus a breach process. India's DPDP obligations apply from around 13 May 2027. How they treat employee data needs legal advice.

### Phase 5: scale when it's needed (triggered, not scheduled)
- Paginate lists. Do the directory, attendance and audit log first.
- Move rota assignments into their own table with a version check on edit.
- Add read replicas, caching or a separate worker only when Phase 3 measurements show the need.

## Decisions needed

| Decision | Recommendation | Why |
|---|---|---|
| Hosting | Vercel Pro | Build logs show you already deploy there. Pro allows per-minute cron; Hobby doesn't. |
| Job runner | Existing outbox plus Vercel Cron | Vercel's docs label Queues as beta, and the outbox already handles retries. Revisit when jobs need many steps or long waits. |
| Tenancy model | Shared tables with row-level security | One schema to operate. Consider a separate database only for a customer that contractually needs it. |
| Billing provider | Paddle (chosen) | Merchant of record: it handles sales tax in customers' countries. |

## Still open

| Item | Why |
|---|---|
| Turn on row-level security | Built and tested (`DATABASE_RLS=on`), but off. Measure the added time per query against Neon first. |
| Billing, file storage and push in production | Built. Each needs an account or keys, and has only been tested against stand-ins. |
| Lists that still load everything | Review cycles, checklists, payroll runs, swaps and covers, rota history, projects and documents. They grow slowly; page them when one gets long. |
| Rota assignments in their own table | Edits are already protected by a version. Worth it when shift history has to be queried. |
| Payroll rules outside India | Need official rates and a specialist for each country. |
| Legal review | Terms, privacy, retention and erasure need a lawyer. |

## Not verified

- Whether an external scheduler already calls `/api/cron/*`.
- Production environment variables and Neon backup settings.
- Next.js end-of-support date: third-party sources conflict (21 October 2026 or 31 January 2027). Confirm on the official support page.

## Sources

- Next.js: [support policy](https://nextjs.org/support-policy), [Pantheon on Next.js 15 end of life](https://docs.pantheon.io/nextjs/nextjs-15-EOL), [version 16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)
- Row-level security: [Neon guide](https://neon.com/guides/test-rls-on-neon-branches), [Neon driver configuration](https://neon.com/docs/serverless/serverless-driver-configuration), [Prisma with RLS](https://atlasgo.io/guides/orms/prisma/row-level-security)
- Migrations: [Prisma baselining](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/baselining), [Prisma with Neon](https://www.prisma.io/docs/orm/overview/databases/neon)
- Jobs: [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Vercel Queues](https://vercel.com/docs/queues), [background workers on Vercel](https://vercel.com/kb/guide/background-workers-on-vercel)
- DPDP: [Taxmann timeline](https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/), [Legal500 overview](https://www.legal500.com/intelligence/india/privacy/a-closer-look-at-the-dpdp-rules-2025)
