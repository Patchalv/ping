# Platform and operations

Stack, hosting, email, deploys, backups, monitoring and security. Every account is Patrick's during the proof of concept.

## Stack

Recorded in [ADR 0001](../adr/0001-portable-low-cost-eu-stack.md):

- **Database:** Postgres on Neon, Frankfurt (`aws-eu-central-1`). Free plan for the proof of concept, Launch plan from go-live.
- **App:** one TypeScript Node container built on Hono. It serves the API, the live-update stream and the static Vite + React SPA.
- **Auth:** Better Auth, with its data in Ping's own Postgres. No admin plugin.
- **Data access:** Drizzle, with SQL migrations.
- **Rich text:** TipTap in the browser, ProseMirror JSON in the database.
- **Live updates:** Server-Sent Events, fanned out in memory by the single app instance.
- **Attachments:** Cloudflare R2, in EU-jurisdiction buckets, used only through a thin S3-client module in the server. Moving elsewhere is a config change plus an object copy.
- **Email:** any SMTP provider through config, starting with Brevo.
- **Repo:** a pnpm TypeScript monorepo:
  - `apps/web`: the Vite + React SPA;
  - `apps/server`: the Hono app;
  - `packages/shared`: zod schemas and types. The front end calls the server through Hono's typed client.

### Consequences to respect

- **Run exactly one app instance.** Live updates, the per-email password-reset limit and the IP limiter on Ping's own routes (`lib/rate-limit.ts`) are in memory, so a second instance would silently miss users. Better Auth's rate limiter keeps its counts in the database (`rate_limit`), so a deploy or restart doesn't reset them.
- **Keep the stream alive.** A heartbeat every 20–30 seconds, and clients resume with `Last-Event-ID`.
- **Let Neon sleep.** No permanent `LISTEN` connection, a health check that never touches the database, and no timer that queries it more often than every few hours. Neon's Free plan suspends a compute after 5 minutes with no queries, so the always-on prod Machine must leave gaps longer than that (#134).
- **Leaving any vendor is mechanical:** a `pg_dump` and restore, an object copy, and redeploying the same Docker image.

Sources: [Which stack and EU hosting can run Ping for close to €0?](https://github.com/Patchalv/ping/issues/2), [Which EU host should run Ping's Node app?](https://github.com/Patchalv/ping/issues/10), [Choose Ping's stack and hosting](https://github.com/Patchalv/ping/issues/3)

## Environments and domains

Patrick owns `bypatrick.app`, with DNS on Cloudflare. (The `bypatrick.com` mentioned in early tickets isn't his.)

| | Prod | Staging |
| --- | --- | --- |
| Host | `ping.bypatrick.app` | `staging.ping.bypatrick.app` |
| Fly app | `fra`, one `shared-cpu-1x` Machine, 256 MB, autostop off, HA off | its own app, 256 MB, autostop on |
| Database | Neon main branch | a `staging` Neon branch, reseeded with fake data, never branched from prod |
| Storage | its own R2 EU bucket | its own R2 EU bucket |
| Backups, uptime monitor, heartbeats | yes | no |
| In the UI | as is | a "Staging" badge beside the Ping wordmark (top bar and auth pages) and the title "Ping (Staging)", both from `PING_ENVIRONMENT=staging` at runtime |

- Both are Fly custom domains with DNS-only (unproxied) Cloudflare records, so Fly handles TLS and the live-update stream isn't buffered.
- Both use Fly's shared IPv4 plus IPv6, never a dedicated IPv4.
- Prod runs in 256 MB to stay under Fly's $5 waiver (see [Cost](#cost)). The slice [Staging and prod deploy pipeline](https://github.com/Patchalv/ping/issues/30) measures memory on staging. Moving prod to 512 MB is a cost Spark is asked to cover first.

## Email

- Mail goes out from the deployment's `EMAIL_FROM` (today `Ping <no-reply@ping.bypatrick.app>`), with no Reply-To, through Brevo SMTP. The root domain's mail setup (Cloudflare Email Routing) is untouched.
- DNS on `ping.bypatrick.app`:
  - Brevo domain authentication: the DKIM CNAMEs and the Brevo code TXT;
  - SPF: `v=spf1 include:spf.brevo.com ~all`;
  - DMARC: `p=none`, with `rua` sent to Cloudflare DMARC Management.
- **Staging** uses the same Brevo account and sender, starts subjects with `[Staging]`, and links to the staging host. It only sends to addresses `EMAIL_ALLOWLIST` allows (exact addresses, `@domain` entries, or `*` for everyone; empty means nobody). Anything else is logged and not sent, and the invite shows "Email not sent".
- **One-time passwords** (`SIGN_IN_CODES=on`, off by default; [ADR 0010](../adr/0010-email-one-time-passwords.md)): the email carries an `OTP-Token: "<otp>"; origin="<app URL>"` header (IETF `draft-goto-otp-token`). The flag lives in each `fly.*.toml` `[env]` (on in staging and prod), never in `fly secrets`, which would override it. Switching is a one-line change and a deploy, so the flag is also the kill switch; in a hurry, `fly secrets set SIGN_IN_CODES=off` wins at once, and `fly secrets unset` hands control back to the file. Rotating `BETTER_AUTH_SECRET` must keep the old secret, or every Trusted device stops working.
- **Locally**, `EMAIL_OUTBOX_DIR` also writes each email to a folder as JSON, for the end-to-end tests. It is refused outside `PING_ENVIRONMENT=local`.
- **Deliverability check for the POC:** at least 9/10 on mail-tester.com, and a test invite that lands in a Gmail inbox.

Source: [How do the first Admins get in, and how do invite and reset emails arrive?](https://github.com/Patchalv/ping/issues/15#issuecomment-6863586131)

## Object storage

- R2 buckets are created with jurisdiction `eu`, which can't be changed later. You need one each for prod and staging.
- S3 endpoint: `https://<account_id>.eu.r2.cloudflarestorage.com`, region `auto`.
- Every `wrangler r2` command on an EU bucket needs `--jurisdiction eu`. Without it you get a misleading "bucket not found".
- Each environment gets a token scoped to its own bucket.
- Object keys are random UUIDs; original filenames live only in Postgres.
- Downloads are signed GET links that expire in under 5 minutes, handed out only after the server's permission check.

Source: [Set up and verify an EU Cloudflare R2 bucket for Attachments](https://github.com/Patchalv/ping/issues/14#issuecomment-6863228101)

## Deploys

- **One GitHub Actions workflow** runs on every merge to `master`: migrations against staging, then a staging deploy, then the staging pooler smoke test ([testing.md](testing.md#pooler-behaviour)). The test suites run once, on the PR; the `master` ruleset requires PRs to be up to date, so that run covers the merged tree. A push no passing PR run covers runs the suites first.
- **Promote** is a manual run on the same commit. It migrates and deploys prod, and is blocked if the staging smoke test failed.
- There's no Fly `release_command`.
- **Migrations** run from Actions as `neondb_owner`. They must stay backward-compatible with the previous release (expand first, contract in a later PR), because the old code briefly runs against the new schema.
- **First Admin:** after the first prod deploy, Patrick runs `bootstrap-admin` through `fly console`, on a temporary Machine.

## Secrets

- **GitHub** holds only the Fly deploy token and the `neondb_owner` database URLs.
- **`fly secrets`** holds every runtime secret, so the running app never has the owner credential:
  - the `ping_app` and `ping_system` database URLs;
  - the Better Auth secret;
  - Brevo SMTP credentials;
  - R2 keys;
  - the Sentry DSN.
- **The `ping_reader` URL** (`READER_DATABASE_URL`) is never in `fly secrets`. It lives only in Patrick's `.env.local`, for `pnpm thread:read`.
- **Locally**, secrets go in a gitignored `.env.local`. `.gitignore` covers `.env` and `.env.*`, except `.env.example`.

## Backups (prod only)

Prod's database is backed up by Neon itself: scheduled snapshots and instant point-in-time restore. Ping runs no backup job of its own. Recorded in [ADR 0009](../adr/0009-backups-use-neon-snapshots.md).

- **Daily snapshots:** a Neon backup schedule on the `production` branch takes a snapshot every day at 02:00 UTC and keeps each one 30 days. Anything deleted in Ping is therefore gone from database backups within 30 days. Backup schedules need a paid plan, so they start when prod moves to Launch at go-live. Until then, the pilot included, prod has only the free plan's 6-hour history window. The pilot holds no child data and no real staff issues, so losing some of it would cost little.
- **Instant restore:** the project keeps a 7-day history window, Launch's maximum, so a recent mistake on `production` can be undone to the minute. A branch restored from a snapshot can't use instant restore, so the runbook prefers instant restore when it reaches far enough.
- **Restoring** follows the [backup runbook](../backup-runbook.md). A multi-step restore puts a snapshot on a new branch to check before it replaces `production`; a one-step restore replaces it at once. Both keep the replaced branch.
- **Monthly restore check:** on the first of each month, alongside the Fly usage check, Patrick restores the latest snapshot to a new branch, compares its row counts with prod and deletes the branch. A restored snapshot is a root branch, and Launch allows 5.
- **Restore drill:** one full drill before go-live, written up in the runbook.
- **Not covered yet, to decide before go-live:**
  - **A copy outside Neon.** Snapshots live in the same Neon project as prod, so they don't survive losing the Neon account or deleting the project. A nightly encrypted `pg_dump` to an R2 EU bucket would cover that, at the cost of running a scheduled job.
  - **Attachments.** They live in R2, which Neon's snapshots don't cover, and R2 doesn't implement S3 bucket versioning. Until this is decided, Attachments rely on R2's own durability, and a file deleted in Ping can't be brought back.

## Monitoring

- **Uptime:** Better Stack (free) checks `/healthz` every 3 minutes. The endpoint never touches the database.
- **Heartbeats** (Better Stack) for:
  - the file-deletion sweeper, the pending-upload sweeper and the `audit_event` retention sweeper;
  - a nightly quota check, which fails when R2 storage, Neon storage or Neon compute hours (read through the Neon API) pass 80% of the free tier, when either sweeper's backlog passes a threshold, or, once the backup schedule is on, when prod's latest scheduled snapshot is more than 26 hours old.
- **Errors:** Sentry free, EU region, with `sendDefaultPii: false` and request bodies scrubbed. Prod and staging are separate Sentry environments.
- **Alerts** reach Patrick by email and through Better Stack's mobile push.

## Cost

Ping stays free, or close to it, until Spark agrees to pay for something.

- **Fly:** about $3 a month, under Fly's $5 waiver for personal orgs. Prod at 256 MB in Frankfurt is about $2.53 (Fly's $2.19 base price times its 1.154 Frankfurt multiplier, checked 2026-11-14). Staging adds under $0.50. At 512 MB, prod alone would be about $4.26 and the total would pass $5.
- **The waiver** is in Fly's pricing docs but isn't a promise. A bill of $5 or more is paid in full, and Fly has no spend cap.
- **Runbook:** look at Fly usage on the first of each month. If the projection reaches $4.50, the first lever is turning staging off.
- **Neon:** free during the proof of concept. The free plan gives 100 CU-hours a month, about 400 active hours at the smallest size, and Ping's working-day use needs about 220. Running out suspends the database until the next month. From go-live Ping moves to the Launch plan, which has no minimum fee and should cost about $6 a month, plus cents for snapshot and history storage at Ping's size. Spark covers that.
- **R2, Brevo, Better Stack, Sentry:** free plans, watched by the quota check where they have limits.
- **Hard cap:** €50 a month across everything.

## Baseline security

- **Transport:** Fly `force_https` and Fly-managed TLS.
- **Headers:** Hono `secureHeaders` with a strict same-origin CSP. Sentry is the only third-party origin, since Attachments are served through the server.
- **Auth:** Better Auth's rate limiter on its own routes (sign-in, password reset, and per IP 60 One-time password sends and 150 guesses each 10 minutes, room for a whole office behind one IP), with its counts in the `rate_limit` table; Ping's in-memory IP limiter on invite accept and other routes of its own; and the per-email reset limit. Passwords are at least 12 characters and checked against known breaches. Cookies are `Secure` and `SameSite=Lax`.
- **Dependencies:** Renovate weekly with grouped updates, and `pnpm audit` in CI.
- **Logs** never contain message bodies or email addresses.
- **Audit log:** see [product.md](product.md#audit-log).

## GDPR

- The proof of concept runs on fake data only.
- Each vendor's DPA is accepted when its account is set up: Neon, Fly, Cloudflare (done), Brevo, Sentry and Better Stack.
- Real Spark data comes in only after the [go-live checklist](go-live.md) is complete.

Source: [How is Ping deployed, backed up and monitored?](https://github.com/Patchalv/ping/issues/12#issuecomment-6862919205)
