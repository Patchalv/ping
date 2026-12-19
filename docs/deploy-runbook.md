# Deploy runbook

How staging and prod are set up and deployed. The decisions behind it are in [platform.md](spec/platform.md). Every account is moving to Spark, with Patrick as its administrator and every login in the vault Patrick shares with Doug. This runbook describes the result; [spark-migration-plan.md](spark-migration-plan.md) says what's done.

| | Prod | Staging |
| --- | --- | --- |
| URL | https://ping.sparklanguages.com | https://staging.ping.sparklanguages.com |
| Fly app | `bypatrick-ping` (`fly.prod.toml`) | `bypatrick-ping-staging` (`fly.staging.toml`) |
| Neon | the project's main branch | the `staging` branch |
| GitHub environment | `production` | `staging` |
| Deployed by | `promote.yml`, run by hand | `deploy.yml`, on every merge to `master` |

Prod moves to its new host at cutover ([spark-migration-plan.md](spark-migration-plan.md), Phase 6); until then it answers on https://ping.bypatrick.app. The old hosts are listed in `PING_FORMER_ORIGINS`, so links to them in a body open in place.

The Fly apps move into Spark's Fly account as they are, so they keep their `bypatrick-*` names: Fly apps can't be renamed. If you ever rebuild from scratch and a name is taken, pick another and change `app` in the toml file and the `*.fly.dev` URLs in both workflows.

## How a deploy works

1. A merge to `master` starts **Deploy staging** (`.github/workflows/deploy.yml`). It migrates the staging database as `neondb_owner`, deploys staging, then runs the pooler smoke test inside the staging Machine. Any failure fails the run. It doesn't rerun CI when a merged PR's passing `check` ran on the same tree; otherwise, as after an admin bypass, it runs CI first.
2. **Promote to prod** (`.github/workflows/promote.yml`) is run by hand from the Actions tab or with `gh workflow run promote.yml`. It takes a commit on `master`, or the newest one if you leave it empty. It refuses unless Deploy staging succeeded on that exact commit. Then it migrates the prod database and deploys prod.

There's no Fly `release_command`. Migrations must work with the previous release, because the old code runs against the new schema until the deploy finishes.

The pooler smoke test (`apps/server/src/db/cli/pooler-smoke.ts`) connects as `ping_app` through Neon's pooler, using the Machine's own `DATABASE_URL`. It runs 160 short transactions on 4 connections, each setting its own `app.staff_id`, and fails if any of them sees another's, or sees one outside its own transaction. It also fails if no database backend ever served two of the connections, because then a leak had no chance to show. It writes nothing.

## Secrets: where each one lives

| Secret | Where | Used by |
| --- | --- | --- |
| `FLY_API_TOKEN` | GitHub environments `staging` and `production`, a deploy token for that app | the deploy and smoke-test steps |
| `MIGRATION_DATABASE_URL` | GitHub environments `staging` and `production`, `neondb_owner` on that branch's **direct** host | the migration step |
| `SENTRY_AUTH_TOKEN` | GitHub environments `staging` and `production`, the same Sentry organisation token. A variable, `SENTRY_ORG`, sits beside it in each | the image build, which uploads source maps ([Sentry source maps](#sentry-source-maps)) |
| `DATABASE_URL` | `fly secrets`, both apps: `ping_app` on the **pooled** host | the app |
| `SYSTEM_DATABASE_URL` | `fly secrets`, both apps: `ping_system` on the **pooled** host | the app |
| `BETTER_AUTH_SECRET` | `fly secrets`, both apps, a different random value each | the app |
| `SENTRY_DSN` | `fly secrets`, both apps, the same DSN | the app and the SPA |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | `fly secrets`, both apps, the same Brevo SMTP key | invite emails |
| `EMAIL_FROM` | `fly secrets`, both apps: the sender, such as `Ping <no-reply@ping.sparklanguages.com>`. The app won't start without it | every email |
| `EMAIL_ALLOWLIST` | `fly secrets`, staging only: who staging may email, comma-separated: exact addresses, `@domain`, or `*` for everyone | invite emails on staging |
| `HEARTBEAT_PENDING_UPLOAD_SWEEP_URL`, `HEARTBEAT_FILE_SWEEP_URL`, `HEARTBEAT_AUDIT_RETENTION_SWEEP_URL`, `HEARTBEAT_QUOTA_CHECK_URL` | `fly secrets`, prod only: one Better Stack heartbeat URL each. Staging refuses to start with any of them | [monitoring](#monitoring-better-stack) |
| `NEON_API_KEY`, `NEON_PROJECT_ID` | `fly secrets`, prod only (ignored elsewhere): a Neon API key, and the Neon **project** ID, such as `icy-brook-62019204` (not a `br-…` branch ID; staging is a branch of the same project) | the quota check |

`NODE_ENV`, `PORT`, `BETTER_AUTH_URL`, `SENTRY_ENVIRONMENT`, `PING_ENVIRONMENT`, `SIGN_IN_CODES`, `PING_FORMER_ORIGINS` and `NEON_BACKUP_SCHEDULE` aren't secret and are in the toml files. R2 credentials arrive with their own slice ([#50](https://github.com/sparklanguages/ping/issues/50)).

On staging, an invite to an address `EMAIL_ALLOWLIST` doesn't allow is logged, not sent, and shown as "Email not sent, Resend" (bootstrap-admin prints the link instead).

Until the SMTP secrets are set, the app still starts, and every invite shows "Email not sent, Resend" (reported to Sentry). Set them on each app, then send a test invite on staging to an allowlisted address:

```bash
fly secrets set --app bypatrick-ping-staging SMTP_HOST=smtp-relay.brevo.com SMTP_PORT=587 SMTP_USER='<Brevo SMTP login>' SMTP_PASSWORD='<Brevo SMTP key>' EMAIL_ALLOWLIST='<you@example.com>'
```

```bash
fly secrets set --app bypatrick-ping SMTP_HOST=smtp-relay.brevo.com SMTP_PORT=587 SMTP_USER='<Brevo SMTP login>' SMTP_PASSWORD='<Brevo SMTP key>'
```

The running app never holds the `neondb_owner` credential, and GitHub never holds the app's.

## First-time setup (before the first deploy)

Do these in order. Steps marked **DPA** include accepting that vendor's data processing agreement in Spark's name. Every account is created with the Spark mailbox, and its login goes in the shared vault. Where a vendor allows it, add Patrick's own address as a second recipient for alerts and billing emails.

The Neon project and both Fly apps move into Spark's accounts as they are, so these steps are only for rebuilding them from scratch.

### 1. Neon

1. In Spark's Neon organisation, on the **Launch** plan, create a project in **AWS Europe Central 1 (Frankfurt)**, `aws-eu-central-1`, on Postgres 18. **DPA.**
2. Create a branch named `staging` from the main branch **now, while main is still empty**. Staging must never hold a copy of prod's data.
3. For each branch, copy two connection strings for `neondb_owner` from the Connect dialog: the **direct** one (host without `-pooler`) and the **pooled** one (host with `-pooler`). Keep `?sslmode=require` on both.
4. Run the first migration on each branch from your laptop. It creates the `ping_app` and `ping_system` roles, which have no password yet:

   ```bash
   NODE_ENV=production MIGRATION_DATABASE_URL='<owner direct URL for this branch>' pnpm db:migrate
   ```

5. Give both roles a password on each branch, a different one per role and branch. Generate each with `openssl rand -hex 32` and save it in the vault (hex needs no escaping in a URL), then:

   ```bash
   psql '<owner direct URL for this branch>' -c "alter role ping_app password '<ping_app password>'" -c "alter role ping_system password '<ping_system password>'"
   ```
6. Build the app's two URLs for each branch from the **pooled** owner URL, swapping in the role and its password: `postgres://ping_app:<password>@<pooled host>/neondb?sslmode=require`, and the same for `ping_system`.

### 2. Sentry

1. Create an organisation in the **EU (Frankfurt) region**, so its DSN host ends in `.ingest.de.sentry.io`. The server refuses any other DSN. **DPA.**
2. Create one project, platform Node.js, called `ping`. Staging and prod share its DSN and report as the environments `staging` and `production`.
3. In the project's security and privacy settings, keep **Data Scrubber** and **Use Default Scrubbers** on, and turn on **Prevent Storing of IP Addresses**.

4. Create the organisation token for source maps ([Sentry source maps](#sentry-source-maps)).

The app also scrubs before sending: no request bodies, cookies, headers, query strings or email addresses, and failed queries lose their parameters.

### 3. Fly

1. Sign in to Spark's Fly account, on the Free plan. Spark signs Fly's DPA at fly.io/compliance; it doesn't come with Fly's standard terms. **DPA.**
2. Create both apps in that login's personal organisation:

   ```bash
   fly apps create bypatrick-ping
   ```

   ```bash
   fly apps create bypatrick-ping-staging
   ```

3. Give each app a shared IPv4 and an IPv6. Never a dedicated IPv4, which costs money:

   ```bash
   fly ips allocate-v4 --shared --app bypatrick-ping
   ```

   ```bash
   fly ips allocate-v6 --app bypatrick-ping
   ```

   Then the same two for `bypatrick-ping-staging`. `fly ips list --app <app>` must show `shared` for v4.
4. Set the runtime secrets on each app with its own branch's URLs. `--stage` stores them without starting a Machine:

   ```bash
   fly secrets set --stage --app bypatrick-ping-staging DATABASE_URL='<staging ping_app pooled URL>' SYSTEM_DATABASE_URL='<staging ping_system pooled URL>' BETTER_AUTH_SECRET="$(openssl rand -base64 48)" SENTRY_DSN='<Sentry DSN>' EMAIL_FROM='Ping <no-reply@ping.sparklanguages.com>'
   ```

   Then the same for `bypatrick-ping` with the main branch's URLs and a new secret.
5. Create a deploy token for each app. Each token works for its own app only. The smoke test also uses it for `fly ssh console`, which nobody has checked yet: see [If the smoke step can't reach the Machine](#if-the-smoke-step-cant-reach-the-machine).

   ```bash
   fly tokens create deploy --app bypatrick-ping-staging --expiry 8760h
   ```

   ```bash
   fly tokens create deploy --app bypatrick-ping --expiry 8760h
   ```

   They expire in a year. Put a reminder in your calendar.

### 4. Domains (Fly and WordPress.com)

1. Ask Fly for a certificate for each hostname:

   ```bash
   fly certs add ping.sparklanguages.com --app bypatrick-ping
   ```

   ```bash
   fly certs add staging.ping.sparklanguages.com --app bypatrick-ping-staging
   ```

2. The DNS for `sparklanguages.com` is managed at WordPress.com, in the same account that holds the records for Spark's website and email. Each sign-in needs a code from Doug. Export the DNS settings before the first edit, then only add records: change and delete nothing. For each hostname, add an `A` record to the app's shared IPv4 and an `AAAA` record to its IPv6. Add Brevo's records in the same sitting ([platform.md › Email](spec/platform.md#email)).
3. `fly certs show <hostname> --app <app>` should report the certificate as issued within a few minutes.

### 5. GitHub

1. Create two environments in the repo settings: `staging` and `production`. In each, set **Deployment branches and tags** to **Selected branches** with only `master`. Without that, a copy of `promote.yml` edited on another branch could skip the staging check and still reach the prod secrets.
2. Add each environment's two secrets:

   ```bash
   gh secret set FLY_API_TOKEN --env staging
   ```

   ```bash
   gh secret set MIGRATION_DATABASE_URL --env staging
   ```

   ```bash
   gh secret set FLY_API_TOKEN --env production
   ```

   ```bash
   gh secret set MIGRATION_DATABASE_URL --env production
   ```

   Each one prompts for the value. `MIGRATION_DATABASE_URL` is the `neondb_owner` **direct** URL for that environment's branch.

## After the first merge

1. Watch **Deploy staging** in the Actions tab. All of CI, the migration, the deploy and the pooler smoke test must pass. The smoke step prints `POOLER SMOKE PASSED`.

   If it prints `Pooler smoke: inconclusive`, nothing leaked, but Neon's pooler gave each connection its own backend, so the test proved nothing. Re-run the job. If it stays inconclusive, raise the rounds (`checkPoolerIsolation(url, { rounds })` in `src/db/cli/pooler-smoke.ts`) rather than accept it. `failed` with `leak:` lines means `app.staff_id` crossed between requests: don't promote, and treat it as a security incident.
2. Open https://staging.ping.sparklanguages.com/healthz.
3. Run promote:

   ```bash
   gh workflow run promote.yml
   ```

4. Open https://ping.sparklanguages.com/healthz.
5. Check that prod has exactly one Machine, and staging at most one:

   ```bash
   fly scale show --app bypatrick-ping
   ```

## First Admin (`bootstrap-admin`)

After the first prod deploy that includes [Invites, bootstrap-admin and email](https://github.com/sparklanguages/ping/issues/32), Patrick creates the first Admin from a temporary Machine that `fly console` starts from the app's image, so the command uses the app's own secrets and `[env]`:

```bash
fly console --app bypatrick-ping --vm-size shared-cpu-1x --vm-memory 512 --command "sh -c 'cd /app/apps/server && node dist/db/cli/bootstrap-admin.js --email <your email> --name \"<your name>\"'"
```

For staging, use `--app bypatrick-ping-staging`. The temporary Machine is removed when the command ends.

Don't use `fly ssh console` for this. It runs the command inside the app's own 256 MB Machine, where Ping already uses most of the memory and a second Node process can push it over. On staging on 2026-11-21 a second `node --import tsx` left the Machine out of memory: the site stopped answering, database logins timed out, and the command hung. Stopping `fly ssh console` on your side doesn't stop the command on the Machine, so it can go on to issue a second link and void the first. `fly ssh console` also fails with "no started VMs" while the Machine is stopped for being idle.

It invites an Admin and sends the normal invite email; it never sets a password. It refuses if any Admin exists, active or Invited, except that running it again for the same, still Invited, email issues a fresh link. If the email can't be sent, it prints the invite link to your terminal instead (nobody can sign in to Resend yet). Open the link, set a password, then invite the other Admins from **Staff members** in the avatar menu.

## Memory

Prod runs in 256 MB to stay inside the Fly Free plan's $5 monthly allowance ([platform.md › Cost](spec/platform.md#cost)). Moving it to 512 MB is a cost Spark has to agree to first.

Both apps set `swap_size_mb = 512`, and the image runs the prebuilt bundle in `apps/server/dist` (`scripts/build-server.ts`), not TypeScript through tsx. On 2026-11-24, before either change, staging's Machine sat at 117 MB RSS for Node plus tsx's esbuild process, with about 60 MB free and no swap. Right after a deploy, the pooler smoke test's second `node --import tsx` over `fly ssh console` stalled it for about three minutes: even `/healthz` failed, and Fly's proxy answered visitors with "could not find a good candidate". Boot through tsx also took about 10 seconds on top of the Machine's own start.

| Date | Where | Load | Peak |
| --- | --- | --- | --- |
| 2026-11-14 | Local Docker, `--memory=256m`, Sentry on (proxy, not staging) | idle | 86 MiB |
| 2026-11-14 | Local Docker, `--memory=256m`, Sentry on (proxy, not staging) | 20 signed-in sessions for 35 s, about 12,000 requests a second | 135 MiB |
| _to do_ | Staging | several signed-in sessions with open live-update streams | _to do_ |

There are no live-update streams yet, and staging has no Staff member to sign in until `bootstrap-admin` exists. Measure staging once both arrive, and again whenever something large lands:

```bash
SESSIONS=12 SECONDS=120 node scripts/memory-load.ts https://staging.ping.sparklanguages.com '<password>' '<email>' ['<email>' ...]
```

Read the peak from the Memory graph on the app's Fly dashboard (Metrics) while it runs, and add a row above.

## If the smoke step can't reach the Machine

Two things the smoke step depends on can only be checked on the first staging run, because no Machine exists before it:

- that an app-scoped deploy token may open `fly ssh console`;
- that a `fly ssh console --command` session sees the Machine's secrets and `[env]`. Without them `readConfig` stops with "DATABASE_URL must be set".

If either fails, run the check from Actions instead, which platform.md allows because it uses an owner URL:

1. Add a third secret to the `staging` environment, `SMOKE_DATABASE_URL`: `neondb_owner` on the staging branch's **pooled** host. `set_config(..., true)` staying inside a transaction is a pooler property, not a role property, and the check writes nothing.
2. In `deploy.yml`, replace the `flyctl ssh console` line with `DATABASE_URL="$SMOKE_DATABASE_URL" pnpm --filter @ping/server exec tsx src/db/cli/pooler-smoke.ts | tee smoke.log`, with `SMOKE_DATABASE_URL: ${{ secrets.SMOKE_DATABASE_URL }}` and `NODE_ENV: production` plus placeholder `SYSTEM_DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` and `EMAIL_FROM` values in the step's `env`.

## Monitoring (Better Stack)

Prod only ([platform.md › Monitoring](spec/platform.md#monitoring)). Staging sends no heartbeats.

**Set up once,** in Better Stack's free plan, with the Spark mailbox and Patrick's own address as a second recipient. **DPA.**

1. An uptime monitor on `https://<prod host>/healthz` every 3 minutes. The endpoint never touches the database.
2. Four heartbeats, each expecting a ping every 24 hours with a few hours' grace: the pending-upload sweeper, the file-deletion sweeper, the `audit_event` retention sweeper and the quota check. The server runs all four once at start and then every 24 hours, so the time of day moves with each deploy; a fixed nightly time would mean a second wake-up for Neon.
3. Email alerts on all five. Better Stack's free plan offers no other alert channel.
4. A **project-scoped** Neon API key for the quota check (the organisation's Settings › API keys › Create new › Project-scoped, for Ping's project). Never a personal key: it would reach the whole account from a Fly secret.
5. Set the secrets on prod, then check each heartbeat turns green after the restart:

   ```bash
   fly secrets set --app bypatrick-ping HEARTBEAT_PENDING_UPLOAD_SWEEP_URL='<url>' HEARTBEAT_FILE_SWEEP_URL='<url>' HEARTBEAT_AUDIT_RETENTION_SWEEP_URL='<url>' HEARTBEAT_QUOTA_CHECK_URL='<url>' NEON_API_KEY='<key>' NEON_PROJECT_ID='<project id, icy-brook-…, not br-…>'
   ```

**What each heartbeat means:**

- A sweeper's heartbeat goes red when its run fails (the error is in Sentry, as `DAILY_JOB <job>`) or when the Machine didn't run it.
- The quota check reports a failure straight away, with the reasons as the failure's output, when R2 storage, Neon storage or Neon compute passes 80% of its free tier, when more than 200 files wait for the file-deletion sweeper or more than 200 pending Attachments are overdue, when any queued file has failed to delete 5 times, or when it can't take a reading (a missing Neon key counts). With `NEON_BACKUP_SCHEDULE=on` it also fails when prod's latest scheduled snapshot is more than 26 hours old.
- **At go-live,** once the Neon backup schedule is on, set `NEON_BACKUP_SCHEDULE = "on"` in `fly.prod.toml`.

## Never run `pnpm db:seed` against Neon

`db:seed` loads fake Staff members and resets the `ping_app`, `ping_system` and `ping_reader` passwords to the local ones in `.env.example`, which are public. Run it only against the local Docker stack.

## The Thread reader credential

`pnpm thread:read` reads one Thread from prod through the read-only `ping_reader` role, acting as you. The `ping_reader` role exists once a Promote to prod has shipped a commit that includes migration `0020_reader_role`; no manual migration is needed. Like `ping_app` it has no password until you set one.

1. Generate a password with `openssl rand -hex 32` and save it in the vault. Then, as the owner on the **prod** branch:

   ```bash
   psql '<owner direct URL for prod>' -c "alter role ping_reader password '<ping_reader password>'"
   ```

2. Build the URL as for `ping_app`: the **pooled** owner URL with the role and password swapped in, `postgres://ping_reader:<password>@<pooled host>/neondb?sslmode=require`.
3. Put `READER_DATABASE_URL` (that URL) and `READER_STAFF_ID` (your `staff_member.id`) in `.env.local`. Never in `fly secrets` or GitHub: the running app has no use for them.

To rotate, run `alter role` again with a new password and update `.env.local`. The old password stops working at once.

Accepted risk: `ping_reader` takes its identity from `app.staff_id`, so anyone holding the URL can read as any Staff member. `.worktreeinclude` copies `.env.local`, and so the URL, into every worktree, where any Claude session has a shell. To tighten this later, limit the reader to an allowlist of Channels.

## Sentry source maps

Every deploy uploads the SPA's and the server's source maps to Sentry from the image build, so stack traces show Ping's source, and every event carries the deployed commit as its release ([ADR 0011](adr/0011-sentry-source-maps-upload-in-the-image-build.md)). The maps are deleted before the image is finished, and the server answers 404 for any `.map` path.

**Where the token lives.** `SENTRY_AUTH_TOKEN` is a Sentry **organisation token**, which can only upload source maps and manage releases. It's stored as a secret in the `staging` and `production` GitHub environments, and the image build is the only thing that uses it: not the app, so not `fly secrets`. Only `master` can deploy from those environments (§5 GitHub). Each environment also has a variable, `SENTRY_ORG`, the organisation's slug. Until the secret is set, deploys work and skip the upload, and the deploy log says "source maps aren't uploaded".

**Create it, or rotate it** (the same steps; rotate if it may have leaked):

1. In Sentry, under **Settings › Developer Settings › Organization Tokens**, create a token called `ping-deploys`. Sentry shows it once.
2. Set it in both environments, pasting it at each prompt:

   ```bash
   gh secret set SENTRY_AUTH_TOKEN --env staging
   ```

   ```bash
   gh secret set SENTRY_AUTH_TOKEN --env production
   ```

3. The first time only, set the organisation slug (the part after `sentry.io/organizations/` in Sentry's URLs):

   ```bash
   gh variable set SENTRY_ORG --env staging --body '<org slug>'
   ```

   ```bash
   gh variable set SENTRY_ORG --env production --body '<org slug>'
   ```

4. Merge anything to `master`. Its "Deploy staging" run's "Deploy to Fly" step should list the debug IDs and the uploaded files. Don't rerun an older run instead: Fly tags the image with the commit, and a rerun of the same commit pushes a new image under the same tag but leaves the Machine on the one it already had, so the deployed files have no debug IDs and the uploaded maps match nothing.
5. When rotating, revoke the old token in the same Sentry page.

**Check it on staging** after the first deploy with the token:

- **SPA:** on staging's sign-in page, run this in the browser console. It calls the form's submit handler without an event, so the error is thrown inside Ping's own code (`components/form.tsx`), not in the console's:

  ```js
  const form = document.querySelector('form');
  form[Object.keys(form).find((key) => key.startsWith('__reactProps'))].onSubmit(null);
  ```

- **Server:** run `bootstrap-admin` with an address it refuses. It reports the error to Sentry before it touches the database, on a temporary Machine that stops afterwards:

  ```bash
  fly console --app bypatrick-ping-staging --vm-size shared-cpu-1x --vm-memory 512 --command "sh -c 'cd /app/apps/server && node dist/db/cli/bootstrap-admin.js --email not-an-email --name Check'"
  ```

- Open both events in Sentry. Each shows the commit as its release, and its stack shows file names from `apps/web/src` or `apps/server/src`, not `assets/index-….js` or `dist/db/cli/bootstrap-admin.js`.
- The map of the SPA's real bundle answers 404. This prints `404`:

  ```bash
  site=https://staging.ping.sparklanguages.com; curl -s -o /dev/null -w '%{http_code}\n' "$site$(curl -s "$site/" | grep -o '/assets/index-[^"]*\.js' | head -1).map"
  ```

If an upload fails, the deploy fails at the image build, before anything changes on Fly. A `401` means the token is wrong or revoked: rotate it.

## Monthly

On the first of each month:

- **Fly usage.** Sign in to Spark's Fly login and open the organisation's **Billing** page. Compare the month-to-date amount and the projection with the $5 Free plan allowance (expected: about $3, prod about $2.53 and staging under $0.50). If the projection reaches $4.50, turn staging off first (`fly scale count 0 --app bypatrick-ping-staging`): going over $5 bills the whole month, and Fly has no spend cap ([platform.md › Cost](spec/platform.md#cost)). Also check that only two Machines exist (`fly machines list` on each app).
- Look at the Neon bill. Expected is about $6–7; a month near $19 means the database stayed awake around the clock.
- Do the monthly restore check in [backup-runbook.md](backup-runbook.md#monthly-restore-check).
