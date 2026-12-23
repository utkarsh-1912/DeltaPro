# DeltaPro

HR, payroll and shift scheduling for teams in any country. Built with Next.js 16, Auth.js, Prisma and PostgreSQL.

## What it does

- **Global by default:** locations with their own country, legal entity, currency, timezone and working week. Dates and money follow the organization's locale.
- **Shift scheduling:** a server-side rota engine with previews, drafts, swaps, ranked cover and a live floor. Each team sets its working days and its hours and rest limits.
- **Time off:** leave policies with rules per country, carry-over, local holidays and a team calendar.
- **Attendance:** clock-in with an optional office check, a weekly timesheet in the person's timezone, and approved corrections.
- **Pay:** payroll runs per country and currency, contractor invoices, expenses and assets. India's deductions are calculated. For other countries you enter your own and export. DeltaPro records payments; it does not send money.
- **People and work:** directory with working-hours overlap, onboarding, documents, performance, projects, tasks and knowledge.
- **Plugins:** a directory of connectors that shows what each can read and where data goes, and an MCP server so AI assistants can work with DeltaPro as the signed-in person. See [docs/integrations.md](docs/integrations.md).
- **Audit log:** who changed what, with CSV export.

## Getting started

1. `npm install`
2. Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `AUTH_SECRET`, `INTEGRATIONS_ENCRYPTION_KEY` and `AUTH_ADMIN_EMAILS`.
3. `npx prisma migrate deploy`
4. `npm run dev`, then open http://localhost:9002 and sign up with an address from `AUTH_ADMIN_EMAILS`. In development the confirmation link is printed in the server log.

A database first created with `npx prisma db push` needs `npx prisma migrate resolve --applied 0_init` once before step 3.

## Checks

`npm run lint`, `npm run typecheck`, `npm run check:layers` and `npm test`. The database tests need a local Postgres; [docs/architecture.md](docs/architecture.md) shows how.

## Documentation

- [Architecture](docs/architecture.md)
- [Plugins, events and AI assistants](docs/integrations.md)
- [Competitor research](docs/competitive-research.md) and [feature plan](docs/feature-plan.md)
