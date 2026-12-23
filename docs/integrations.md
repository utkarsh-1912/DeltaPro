# Plugins and connected apps

DeltaPro connects to other software in two directions:

- **Plugins** (`/integrations`, admins): Slack, calendars, HR systems and others. DeltaPro sends them
  events and some send changes back.
- **Connected apps** (`/connected-apps`, everyone): AI assistants that use DeltaPro as the person who
  connected them, through MCP.

## Plugins

A plugin is described by a manifest: what it can see and do and why, which hosts it calls, its settings,
and every field it is sent, event by event. The schema is in `src/integrations/plugins/manifest.ts`. No
code from a manifest ever runs.

- **Built-in plugins** are in `src/integrations/plugins/catalogue.ts`, one per connector.
- **Installing** pins the version and the SHA-256 digest of the manifest the admin was shown, and records
  each thing they agreed to in `PluginInstall.scopes`. Settings and secrets are on the `Integration`.
- **Updates**: when the manifest in the code no longer matches the pinned digest, `reconcileInstalls()`
  applies it if it asks for nothing new. If it does, the plugin goes to `NEEDS_REVIEW` and all its
  connections stop until an admin agrees.
- **Pause** stops everything. Events that happen while paused are not sent later.
- **Remove** ends DeltaPro's access at the provider where it has a way to (Slack, Google, Zoho, when
  connected with sign-in), deletes the settings, secrets, activity log and waiting deliveries, and tells the
  admin what is left to do on the other side.

### Private plugins

An admin can paste a manifest for their own organization. It turns events into `POST`, `PUT` or `PATCH`
requests with a JSON body.

- The host is written out in the action's `url` and must be in `hosts`. It is checked when the manifest is
  added and again right before each call, which goes through `safe-fetch.ts`.
- Placeholders: `{{event.id|type|occurredAt}}`, `{{data.…}}` for the fields listed for that event,
  `{{settings.key}}` and `{{secrets.key}}`. Values are percent-encoded in URLs and JSON-escaped in the body.
  Secrets are allowed only in headers, and event data is not allowed there.
- Only `:read` permissions. To change one, raise its version and paste it again.

The example in **Private plugin → Use an example** is a complete manifest.

## How events are delivered

1. A service (leave, attendance, rota, tasks, people) changes data and writes an `OutboxEvent` in the
   **same database transaction** (`src/integrations/events.ts`).
2. After the response is sent, `scheduleDispatch()` runs the dispatcher. It claims new events with
   `FOR UPDATE SKIP LOCKED`, creates one `Delivery` per enabled, subscribed integration, and runs them.
3. Failed deliveries retry after 30 s, 2 m, 10 m, 1 h and 6 h, then become `DEAD`. `Retry-After` is honoured.
   4xx responses other than 408/429 are not retried. Admins can replay any delivery from the UI.
4. Inbound calls hit `POST /api/hooks/{integrationId}`: signature check → de-duplication (`InboundEvent`)
   → mapped to commands (`src/integrations/commands.ts`) → the same services the UI uses.
   Changes caused by an integration carry its id as `origin` and are not echoed back to it.

Credentials are AES-256-GCM encrypted in `Integration.credentials` and never sent to the browser.

## Connectors

| Connector | Direction | Setup |
|---|---|---|
| Slack | out + in (Approve/Reject buttons) | Connect with OAuth (`SLACK_CLIENT_ID/SECRET`) or paste a bot token. Scopes: `chat:write chat:write.public im:write users:read users:read.email`. Set the app's Interactivity URL to the integration's webhook URL and paste its signing secret. |
| Microsoft Teams | out | Channel → Workflows → "Post to a channel when a webhook request is received"; paste the URL. |
| Email | out | Resend or SendGrid API key and a from address. Also used for the organization's invitations and password resets while it is on. |
| Google Calendar | out | Connect with OAuth (`GOOGLE_OAUTH_CLIENT_ID/SECRET` or the SSO client). Redirect URI: `{APP_URL}/api/oauth/callback`. |
| Outlook / Microsoft 365 | out | Connect with OAuth (`MICROSOFT_OAUTH_*` or the Entra SSO app) with `Calendars.ReadWrite`. Same redirect URI. Without a time zone in the settings, both calendars use the organization's. |
| Other HR systems | in + out | Any HR system: POST `{ event, employee }` with `X-Signature: hex(HMAC-SHA256(body, secret))`. Optional outbound URL for leave and attendance. |
| Zoho People | pull + out | Connect with OAuth (`ZOHO_CLIENT_ID/SECRET`, redirect `{APP_URL}/api/oauth/callback`) or paste a Self Client client ID, secret and refresh token. Pick the data centre. Employees sync every 6 hours; map leave types to Zoho leave type IDs to push approved and cancelled leave; optionally push finished attendance sessions. |
| BambooHR | pull | Subdomain + API key. Synced every 6 hours by the `sync` cron, or with **Sync now**. |
| Jira Cloud | out + in | Site URL, account email, API token, project mapping. Register a Jira webhook (issue updated) at the webhook URL with `?secret=…`. |
| GitHub | in | Repository webhook (pull requests, JSON) with a secret. PRs mentioning `KEY-123` move tasks. |
| Attendance devices | in | Devices or their middleware POST punches with `Authorization: Bearer <token>`. |
| SCIM provisioning | in | Base URL `{APP_URL}/api/scim/v2`, bearer token from the integration. Supports Users list/filter, create, get, PUT, PATCH, DELETE (deactivates). |
| Webhooks | out | Any public https address on port 443. Signed with `X-DeltaPro-Signature: t=…,v1=hex(HMAC-SHA256("t.body"))`. |

## Events

`leave.requested|approved|rejected|cancelled`, `attendance.clocked_in|clocked_out|auto_logged_out`,
`attendance.regularization_requested|regularization_decided`, `rota.published|updated|deleted`,
`task.created|updated|status_changed|commented`, `user.created|updated|deactivated`.

Envelope:

```json
{ "id": "…", "type": "leave.approved", "version": 1, "occurredAt": "2027-03-15T09:12:44Z",
  "actor": { "userId": "…", "role": "PM" }, "subject": { "type": "LeaveRequest", "id": "…" },
  "origin": null, "data": { "request": { … }, "user": { … }, "approver": { … }, "managers": [ … ] } }
```

`id` is stable across retries; use it as an idempotency key.

## Scheduled jobs

Call with `Authorization: Bearer $CRON_SECRET` from any scheduler:

| Job | Suggested schedule | What it does |
|---|---|---|
| `GET /api/cron/dispatch` | every minute | Fan out new events, retry due deliveries |
| `GET /api/cron/auto-logout` | every 15 minutes | Close sessions open longer than the configured hours |
| `GET /api/cron/sync` | hourly | Run pull syncs that are due |
| `GET /api/cron/cleanup` | daily | Drop finished deliveries and events older than 30 days |
| `GET /api/cron/all` | every minute (simple setups) | auto-logout + dispatch + sync |

## Adding a connector

Implement `Connector` from `src/integrations/types.ts` in `src/integrations/connectors/`, list its
fields, events and optional `handle` / `verify` + `receive` / `pullSync` / `oauth`, and register it in
`src/integrations/registry.ts`. Add a `disconnect` if the provider lets us end our own access. Then describe
it in `src/integrations/plugins/catalogue.ts`: the settings form comes from `fields`, everything else on its
page from the manifest. Raise the manifest's version whenever it changes.

## Connected apps (MCP)

The MCP server is `{APP_URL}/api/mcp`. It follows the
[2026-07-28 specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
with `@modelcontextprotocol/server`, accepts `POST` only and also answers clients of the 2025 versions.

### Signing in

[OAuth 2.1](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) with PKCE:

| Address | What it is |
|---|---|
| `/.well-known/oauth-protected-resource/api/mcp` | Resource metadata (RFC 9728) |
| `/.well-known/oauth-authorization-server` | Server metadata (RFC 8414) |
| `/oauth/authorize` | Consent page |
| `/api/oauth/token`, `/api/oauth/revoke` | Tokens and revocation (RFC 7009) |

- A client is identified by the https address of its
  [Client ID Metadata Document](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration).
  There is no dynamic registration and there are no client secrets.
- `redirect_uri` must match exactly. Only a loopback address may use another port. PKCE `S256` and
  `resource` are required, and `iss` is in the answer.
- Codes last 60 seconds and work once. Access tokens last 10 minutes, refresh tokens 30 days, replaced on
  each use. Using a code or refresh token twice ends the connection it belongs to. Only SHA-256 hashes are stored.

### What an app can do

On every call: the scopes the person gave, **and** their role, **and** the organization's rule for the app
(`ApiClientRule`), **and** the plan. An app is blocked until an admin allows it, up to the permissions they pick.
Access ends when the person is deactivated or changes organization, when they or an admin disconnect the app, or
when an admin blocks it.

Scopes: `profile:read`, `schedule:read`, `leave:read`, `leave:request`, `directory:read`, `attendance:read`,
`tasks:read`, `tasks:write`, `leave:approve` (managers, HR and admins). There is none for pay, bank or tax details,
documents, reviews or administration. The tools are in `src/services/mcp/tools.ts`.

### Changes wait for the person

A tool that changes something creates a `PendingAction` and returns a link. `/confirm/{id}` shows that person, and
nobody else, exactly what will happen. They can confirm once, within 10 minutes. Permissions and the situation are
checked again at that moment. See `src/services/pending-actions.ts`.
