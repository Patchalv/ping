# Moving Ping to Spark-owned accounts

**Status:** Doug approved the plan on 2026-12-14, and setting up has started (2026-12-16).

Phase 0 decisions:
- **Decided:**
  - **Go-ahead and authority to sign:** Doug approved the plan, including Patrick accepting each provider's terms and data protection agreement (DPA) for Spark (2026-12-14, Thread "Moving Ping to Spark's accounts: three costs to confirm"). This settles decision 7.
  - **Neon:** the Launch plan, about $7 a month (same Thread).
  - **The account mailbox:** an existing Spark mailbox (its address is in the vault). Doug gives Patrick a verification code at the first sign-in (2026-12-14, Thread "An email address for Ping's accounts"). Decision 1.
  - **The domain:** `ping.sparklanguages.com`, and `staging.ping.sparklanguages.com` for staging (2026-12-14, Thread "Ping's web address once it moves to Spark's accounts"). Decision 3.
  - **Keep the prod data** (decision 5).
  - **The repo goes private** in a Spark organisation, with Patrick's `Patchalv` user as an owner (decision 4).
  - **GitHub Team,** $4 a month (2026-12-16). The organisation starts on Free and moves to Team in Phase 4, right before the repo goes private. Paying earlier buys nothing, because the repo stays public until then, and public repos get every protection free.
  - **Fly:** the Free plan, on a new Fly login registered to the Spark mailbox and shared with Doug through the vault (2026-12-16). Decision 6.
  - **Sign-in codes by email for every Staff member (#129), done before the move** (2026-12-14, Thread "Security Access"; Phase 3).
- **To confirm:** whether Doug's code is needed at every sign-in to the Spark mailbox, or only the first. Patrick asked on 2026-12-15, and there's no answer yet.

Doug wants Ping on Spark's accounts before it rolls out widely. Today every account Ping runs on belongs to Patrick personally. This plan moves each one to an account that Spark owns, pays for and can reach without Patrick, with Patrick as its administrator.

The spec lists "handing accounts and infrastructure over to Spark" as out of scope (`docs/spec/README.md`). This plan brings it into scope, so that line changes in Phase 3.

## Where everything lives today

| What | Where it is now | Tied to Patrick by |
| --- | --- | --- |
| Code, issues, PRs, CI | GitHub `Patchalv/ping`, **public**, on Patrick's user account. Environments `staging` and `production`, `master` ruleset. | Repo owner. Its URL appears in CLAUDE.md, `.github/rulesets/README.md`, two code comments (`Patchalv/ping#118`) and Claude's memory. |
| Planning board | GitHub Project 5 "Ping Kanban", including the "Client requests" view | A user-owned project. It does not move when the repo moves. |
| GitHub apps | Renovate (dependency PRs), the Claude GitHub app (Auto-fix and reviews) | Installed on Patrick's account |
| Database | Neon project `ping` (`icy-brook-62019204`), Frankfurt, Postgres 18, free plan. Main branch is prod, `staging` branch is staging. | Patrick's personal Neon org, next to 5 unrelated projects |
| App hosting | Fly apps `bypatrick-ping` and `bypatrick-ping-staging`, `fra` | Patrick's personal Fly org and card. The names are in both `fly.*.toml` files and both workflows (`*.fly.dev` health checks). Fly apps can't be renamed. |
| Domain and DNS | `ping.bypatrick.app` and `staging.ping.bypatrick.app`, DNS on Cloudflare | Patrick owns `bypatrick.app`. The host is in both toml files, both workflows, the `ping-thread` skill, tests, and Thread links already stored in rich text. |
| Email | Brevo SMTP, sender `Ping <no-reply@ping.bypatrick.app>`, DKIM, SPF and DMARC on `ping.bypatrick.app` | Patrick's Brevo account. The sender is hardcoded in `apps/server/src/lib/email.ts:14`. |
| Attachments | Cloudflare R2, EU-jurisdiction buckets | Patrick's Cloudflare account, sharing its free allowance with his other R2 use. The test token for `ping-r2-eu-check` is still live. |
| Errors | Sentry, EU region, project `ping` | Patrick's Sentry org |
| Uptime and heartbeats | Better Stack, planned in #53, not set up yet | Nothing yet |
| Backups | Planned in #52, not built yet | Nothing yet |
| Secrets | Fly secrets, GitHub environment secrets, Patrick's password manager, `READER_DATABASE_URL` in `.env.local` | Patrick holds every one, and only Patrick |

Two things follow from this:

- **#52 (backups) and #53 (monitoring) should wait until after the move.** Built now, they would create buckets, tokens and Better Stack checks in Patrick's accounts that then have to move too.
- **Nothing needs moving that can't be rebuilt.** The stack was designed to be portable (ADR 0001): a database dump or transfer, an object copy, and the same Docker image. The only things with history are the repo, the database and the Attachments.

## Phase 0: decisions (with Doug where noted)

Each of these changes the shape of the plan. My recommendation comes first.

0. **Send Doug the costs doc and record his decisions.**
   - [x] Send Doug the costs doc as a PDF. Patrick sent it on 2026-12-12. The doc is [Ping's third-party services and costs](https://claude.ai/artifact/ADvmeKn4t9riz7i7wTkqUR), a Claude Doc with prices checked on 2026-12-12. For each outside service it says, in plain language, what the service does, what the price options are and which it recommends. It ends with a summary, the totals and the decisions Doug needs to make.
   - [x] Record Doug's decisions. They're recorded in the status block at the top, on 2026-12-16.

   The doc recommends, for a total of about $11 a month (€10). The cheapest set-up that still works costs $0.
   - **GitHub Team**, $4 a month, with a private repo. Free is also listed as acceptable, but slightly less secure (decision 4).
   - **Neon Launch**, about $7 a month. Free is listed as the cheaper option.
   - **Fly.io's Free plan**, on a new Fly login registered to the Spark mailbox (decision 6).
   - **Cloudflare** R2 and DNS on free plans. The address is a `ping.` subdomain of Spark's domain, with a new domain as the fallback (decision 3).
   - **Free plans for Sentry, Brevo, Better Stack and Renovate.** Brevo's free plan sends up to 300 emails a day.
   - **The account mailbox:** a Spark address that reaches Patrick and Doug, with a new Gmail as the fallback (decision 1).
   - **The password manager:** Spark's existing one, or Bitwarden Free, which allows sharing between two people (decision 2).
   - **Claude is left out on purpose.** It's how Spark pays Patrick, not a cost of running Ping.

   Research behind the doc, done on 2026-12-12, is in Patrick's local Claude notes, not in the repo: `database-alternatives.md`, `hosting-alternatives.md`, `combined-platforms.md` and `neon-awake-investigation.md`. The verdict is to keep Neon and Fly. No single vendor that does both beats the split.

1. **Which identity owns the accounts.** Recommended: a Spark role mailbox, for example `ping-admin@<spark domain>`, that Doug can also open. Every vendor account is created with that address. Patrick's own Spark address is added as an admin user wherever the vendor supports teams. Patrick's Gmail is never the owner. This is what makes the accounts Spark's, and it ticks the go-live item "a second person at Spark can reach every account if Patrick is unavailable".

   **Decided (2026-12-14): an existing Spark mailbox** (its address is in the vault), rather than a new one just for Ping. Doug passes Patrick a verification code at the first sign-in. Whether a code is needed every time is still open. Vendor alerts (failed deploys, errors, uptime) land in that shared inbox rather than on Patrick's phone. So set each vendor's alert emails or notifications to also reach Patrick's own address or app, where the vendor allows it.

   A new Gmail address such as `spark-ping@gmail.com` works too, but nobody at Spark can reset it. If its password or 2FA device is lost, Google's own recovery is the only way back. It's fine if its password, 2FA seed and recovery codes sit in the vault Doug shares, and if a recovery phone or recovery email Spark controls is set on it.
2. **Where the credentials live.** Recommended: a vault in Spark's password manager (or a new one Spark pays for), shared with Doug. It holds every account login, every 2FA seed and recovery code, and every secret this plan creates.
3. **The domain.** Options:
   - a subdomain of Spark's existing domain, for example `ping.<spark domain>` and `staging.ping.<spark domain>`. Recommended if whoever runs Spark's DNS can add records quickly. Sending mail from the `ping.` subdomain keeps Brevo away from Spark's own mail setup on the root domain;
   - a new domain that Spark registers and points at a Spark Cloudflare account. Good if Spark's DNS is slow or run by an outside IT provider.

   **Decided (2026-12-14): `ping.sparklanguages.com`, with `staging.ping.sparklanguages.com` for staging.** The DNS for `sparklanguages.com` is managed at WordPress.com, where `fotos.sparklanguages.com` was set up. Patrick can't be added as a user there, so each sign-in needs a verification code from Doug. That shapes the work:
   - **Add every record in one sitting, well before cutover.** The new hostnames aren't used yet, so the prod records can point at the new Fly app early. Cutover then needs no DNS change, and Doug's code isn't needed on the day. The records are:
     - A and AAAA records for both hostnames;
     - Brevo's DKIM CNAMEs and code TXT;
     - SPF and DMARC on `ping.sparklanguages.com`.
   - **Message Doug before each sign-in,** so he's ready to pass the code. The only planned later visit is moving DMARC to `p=quarantine` a few weeks after go-live.
   - **Check before relying on it** that WordPress.com's DNS editor accepts every record type and name needed (A, AAAA, CNAME and TXT on `ping.` and `staging.ping.`).
   - **None of the records touch** the website or Spark's current email.
   - **Cloudflare is now for R2 only.** DMARC reports (`rua`) go to a mailbox, not Cloudflare DMARC Management.
4. **Repo visibility and the GitHub plan.** The repo is public today. GitHub's docs (read 2026-12-12) say that for a **private** repo on the Free plan:
   - environment secrets are "only available in public repositories";
   - deployment branches ("Selected branches") need Pro or Team;
   - rulesets need Team;
   - Actions gets 2,000 minutes a month. Ping used about 1,900 wall-clock minutes from 2026-11-12 to 2026-12-12 (CI 1,450, Deploy staging 430). That's right at the limit, and parallel jobs bill each job separately.

   The repo goes **private**. Public is ruled out, because issues and PRs hold Doug's requests and Spark's internal structure, along with `OBS_REVERSE_ENGINEERING.md` and the security design. In both options the repo lives in a **Spark GitHub organisation**, with Patrick's own GitHub user (`Patchalv`) as an owner. Patrick keeps one `gh` login. The org's billing email is the Spark mailbox. A second, break-glass owner on the Spark mailbox has its login in the vault. On Free that owner costs nothing. On Team it's a paid seat, so it's added only when needed.

   | | Private on Free | Private on Team |
   | --- | --- | --- |
   | Cost | $0. Occasionally a few dollars for extra minutes, or CI pauses for the month under a $0 spending limit. | $4 a month, $48 a year, with Patrick as the only seat |
   | Prod secrets | Repository secrets: any branch's workflow can read them | Environment secrets: only workflows on `master` get them |
   | `master` protection | None: force pushes, deletion and merging with CI red are all possible. Only the local Claude hooks guard it. | The ruleset, as today |
   | Actions minutes | 2,000 a month against about 1,900 used | 3,000 a month |
   | Who can deploy prod | Anyone with write access, from the Actions tab, or from a laptop if the secrets move off GitHub | Anyone with org access, from the Actions tab, and only from `master` |

   **Recommendation: private on Team.** $48 a year keeps the deploy protections that are already built and tested, enforced by GitHub itself, for data that includes children's. Private on Free would need extra safeguards on Patrick's side first. The risk analysis and those safeguards are in the private note (see the end of this plan).

   **Decided (2026-12-16): Team.** It starts in Phase 4, when the repo goes private, not before.
5. **Prod data.** Options:
   - keep it. Recommended if anything in prod matters, such as the "Development of Ping" Channel. Staff keep their passwords, because the hashes move with the data;
   - start fresh, and run `bootstrap-admin` again on the new prod.
6. **Fly: which account and plan.** Recommended: Fly's Free plan, on a new Fly login registered to the Spark mailbox. Patrick and Doug share that login through the password manager. Fly's free allowance of $5 a month covers personal accounts only, and they're limited to 1 user and 3 Machines, which is why the two of them share one login instead of being separate members. Prod stays at 256 MB, so Ping uses about $3.15 of the $5. Conditions:
   - **Three Machines at most.** The backup and the restore test share one Machine, or the restore test runs on a temporary Machine. This is noted on [#52](https://github.com/Patchalv/ping/issues/52#issuecomment-7657032549).
   - **Patrick checks** that Fly's terms allow a company to use the Free plan.
   - **Spark signs Fly's DPA** at fly.io/compliance. It doesn't come with Fly's standard terms.

   Fallback: a Spark business organisation on pay-as-you-go, about $3–5 a month. That's also the point to agree on moving prod from 256 MB to 512 MB, which the runbook has been waiting on.
7. **Authority to sign.** Accepting each vendor's DPA in Spark's name needs Doug's written OK (an email is enough) that Patrick may accept vendor terms for Spark. **Given on 2026-12-14** in the Thread "Moving Ping to Spark's accounts: three costs to confirm". Ask whether the planned "processing agreement with Spark" (go-live checklist) is still needed once Spark holds every contract directly.

Monthly cost once moved, from the costs doc:
- **Recommended:** about $11 (€10). That's GitHub Team $4 plus Neon Launch about $7. Fly stays inside its free allowance.
- **Cheapest that still works:** $0.
- **Either way:** add about $1–2 a month, averaged over a year, if Spark registers a new domain.

Both are well under the €50 cap.

## Phase 1: Spark identity and vault (Patrick, about an hour)

- [ ] Sign in to the Spark mailbox for the first time, with the code Doug passes on (message him first). Ask whether its verification can send codes to the vault or to Patrick, so that signing up for each vendor doesn't wait on Doug.
- [ ] Create the Spark vault and share it with Doug.
- [ ] Turn on 2FA for the mailbox itself, with its recovery codes in the vault. Every other account can be recovered through this mailbox, so it's the one that matters most.
- [ ] Payment for the paid vendors (Neon Launch, and GitHub Team if confirmed): Doug enters Spark's card details himself when a vendor asks for them. Patrick tells him beforehand (Doug agreed on 2026-12-16).
- [x] Get Doug's written OK to accept vendor terms and DPAs for Spark (2026-12-14).
- [ ] Do the credentials step in the private note (see the end of this plan). From now on, credentials are passed only through the vault, never in a Thread.

## Phase 2: Spark accounts (Patrick, in any order, about half a day)

For each one: sign up with the Spark identity, turn on 2FA, save it to the vault, add Patrick's Spark address and Doug as members where the vendor allows, accept the **DPA** in Spark's name, and set Spark's billing details.

### GitHub organisation
- [ ] Create the organisation (for example `spark-ping` or `sparklanguages`). Billing email is the role mailbox. Owners: Patrick's own GitHub user (`Patchalv`), plus a break-glass owner on the Spark mailbox with its login and 2FA in the vault (decision 4 says when that seat is added on Team). An organisation with a single owner is one lost phone away from being stuck.
- [ ] Leave the organisation on Free for now. It moves to Team in Phase 4.
- [ ] Don't transfer the repo yet. That happens in Phase 4, once the code changes are ready.

### Neon
- [ ] Create a Neon organisation for Spark, in the EU, on the plan Doug picks. **Launch** is recommended, and moving to it is a go-live item anyway. Free only fits now that prod's database can sleep again ([#135](https://github.com/Patchalv/ping/pull/135), live since 2026-12-12).
- [ ] Choose how the data moves:
  - **Project transfer** (recommended if it works): Neon can move a project between organisations when you're an admin in both. The project keeps its branches, including `staging`, and its hosts. Check that it's offered for `ping` in Project settings, and what it requires.
  - **New project plus `pg_dump`/restore**: create the project in `aws-eu-central-1` on Postgres 18. Create the `staging` branch **while main is still empty**, then follow runbook § Neon.
- [ ] The DPA is covered: Neon's FAQ (updated 2026-12-07, read 2026-12-12) says its standard terms include it on every plan, Launch included, so the Scale plan isn't needed for GDPR. All that's left is a one-line written confirmation from Neon that it covers Ping's account (a go-live item).

### Fly
- [ ] Create a new Fly login with the Spark mailbox, on the Free plan (decision 6). Save it, with its 2FA, in the vault shared with Doug. On the fallback, create a Spark business organisation on pay-as-you-go instead.
- [ ] Check that Fly's terms allow a company to use the Free plan.
- [ ] Have Spark sign Fly's **DPA** at fly.io/compliance.
- [ ] Create the apps in that login's personal organisation. Create two new apps, because the names can't change and `bypatrick-*` shouldn't stay. For example `spark-ping` and `spark-ping-staging`. `fly apps move` would keep the old names, so don't use it.
- [ ] Give each app a shared IPv4 and an IPv6, never a dedicated IPv4 (runbook § Fly, step 3).

### Cloudflare
- [ ] Create a Spark Cloudflare account, for R2 only. The DNS for `sparklanguages.com` stays at WordPress.com (decision 3).
- [ ] Create the R2 buckets with jurisdiction `eu`, which can't change later: prod, staging and backups. R2 buckets can't move between accounts, so these are new buckets, and the Attachments are copied in Phase 5.
- [ ] Create one token per bucket, each scoped to its own bucket.
- [ ] Confirm on the billing page that EU-jurisdiction usage counts against the free allowance (a go-live item, and simpler now that Ping is the only R2 user on this account).

### Sentry
- [ ] Create an organisation in the **EU (Frankfurt) region**. The server refuses any DSN outside `.ingest.de.sentry.io`.
- [ ] Create project `ping` (Node.js). Keep Data Scrubber and the default scrubbers on, and turn on Prevent Storing of IP Addresses (runbook § Sentry).
- [ ] Use a new project rather than moving the old one. Its history is only proof-of-concept errors.

### Brevo
- [ ] Create a Spark Brevo account and authenticate the new sending domain: the DKIM CNAMEs, the Brevo code TXT, SPF `v=spf1 include:spf.brevo.com ~all`, and DMARC at `p=none`. The records go in at WordPress.com, in the same sitting as the A and AAAA records (decision 3). DMARC reports (`rua`) go to a mailbox or another DMARC reporter, not Cloudflare DMARC Management.
- [ ] Create an SMTP key.
- [ ] If Spark already sends mail through a provider with an EU DPA, using it instead is fine. Ping only needs SMTP.

### Better Stack
- [ ] Create the account now under Spark, so that #53 builds on it directly.

## Phase 3: code and docs (Claude sessions, one issue each)

**Before the move: sign-in codes by email ([#129](https://github.com/Patchalv/ping/issues/129)).**
- Doug chose email codes for now, because Staff use `@sparklanguages.com` or free Gmail addresses (2026-12-14).
- Patrick plans to ship it before the move (2026-12-16).
- The codes go out through Brevo, so the new sender has to work before cutover. Brevo's free 300 emails a day is plenty for about 20 Staff, with a code once per device every 30 days.

File these as issues, each with its own worktree and PR, as CLAUDE.md asks. None of them changes behaviour on the current hosts until it's deployed with the new values.

1. **The sender address comes from config.** Replace the hardcoded `FROM_ADDRESS` in `apps/server/src/lib/email.ts` with an `EMAIL_FROM` variable. Keep a local default, require it in production, and list it in `.env.example` and the README.
2. **Links that point at the old host still open in place.** Rich text already holds links to `ping.bypatrick.app`. After the move, `inAppPath` (`apps/web/src/components/rich-text/in-app-link.ts`) will see them as external and open them in a new tab. Two parts:
   - in the app, treat a configured list of former origins as the app's own (for example `PING_FORMER_ORIGINS`);
   - outside the app, a redirect from the old hosts to the new ones keeps a link that's opened anywhere else working (Phase 6).

   Skip both if decision 5 is a fresh start.
3. **New hosts and app names.** This one lands at cutover, not before. Update:
   - `fly.prod.toml` and `fly.staging.toml`: `app`, `BETTER_AUTH_URL` and the comments;
   - `deploy.yml` and `promote.yml`: environment URLs and the `*.fly.dev` health checks;
   - `.github/rulesets/README.md`: the repo path;
   - the `bypatrick-ping` example in `apps/server/src/db/cli/bootstrap-admin.ts`.

   Test fixtures that use `ping.bypatrick.app` as sample data can change in the same PR.
4. **Docs.**
   - Update `docs/deploy-runbook.md`, `docs/spec/platform.md` and `docs/spec/go-live.md` with the new accounts. Strike the go-live items this plan finishes.
   - Remove the "handing accounts over" line from `docs/spec/README.md`.
   - Add an ADR, or an amendment to ADR 0001, recording the move and the cost change.
   - Update the repo name in CLAUDE.md and `docs/agents/issue-tracker.md`, and the hosts in `.claude/skills/ping-thread/SKILL.md`.

## Phase 4: move the repo (Patrick, about 30 minutes)

- [ ] Transfer `Patchalv/ping` to the Spark organisation (Settings › Transfer). Issues, PRs, labels and history move with it. GitHub redirects the old URL as long as nobody creates a new `Patchalv/ping`.
- [ ] Move the organisation to **GitHub Team**, with Patrick's seat only. Doug enters the card. Do this first: going private on Free removes the environment secrets, the `master`-only deploy rule and the ruleset.
- [ ] Then make the repo private.
- [ ] Check that the `staging` and `production` environments, their **Selected branches: `master`** rule and the `master` ruleset all came across. Reapply the ruleset with the command in `.github/rulesets/README.md` if not. The old environment secrets get replaced in Phase 5 either way.
- [ ] Install Renovate and the Claude GitHub app on the organisation, for this repo only.
- [ ] Copy Project 5 to the organisation (`gh project copy 5 --source-owner Patchalv --target-owner <org>` copies the fields and views, not the items), add the open issues to it, and recreate the "Client requests" view. Then close the old project.
- [ ] Locally: `git remote set-url origin https://github.com/<org>/ping.git`, in every worktree.

## Phase 5: build staging on Spark, then prod (Patrick, with Claude, about half a day)

Staging first, completely, before prod is touched. The old stack keeps serving people the whole time.

### Staging
- [ ] Database: the Spark Neon `staging` branch, migrated from your laptop and given new `ping_app` and `ping_system` passwords (runbook § Neon, steps 4–6). Fake data only. Never a copy of prod.
- [ ] Fly secrets on `spark-ping-staging`, all new values:
  - `DATABASE_URL` and `SYSTEM_DATABASE_URL`;
  - a fresh `BETTER_AUTH_SECRET`;
  - the new `SENTRY_DSN`;
  - Brevo SMTP and `EMAIL_FROM`;
  - `EMAIL_ALLOWLIST`;
  - the `STORAGE_*` values for the staging bucket.
- [ ] A new Fly deploy token for the staging app, saved in the GitHub `staging` environment as `FLY_API_TOKEN`, along with the new `MIGRATION_DATABASE_URL`. Put the token's expiry in the calendar.
- [ ] DNS at WordPress.com, in one sitting with Doug's code: A and AAAA records for `staging.ping.sparklanguages.com` to the staging app's IPs, and for `ping.sparklanguages.com` to the prod app's IPs, plus Brevo's records. Then `fly certs add` for both hostnames.
- [ ] Merge PR 3 (hosts and app names) at this point. **Deploy staging** runs on the merge: CI, migrate, deploy, and the pooler smoke test must print `POOLER SMOKE PASSED`. Prod isn't affected, because promote is manual. Until cutover, don't run Promote: prod still runs on the old stack.
- [ ] Check staging: `/healthz`, sign in, add an Attachment and download it, a Sentry test error arrives, and a test invite reaches **a real Spark inbox** (a go-live item; if it lands in spam, ask Spark's IT to allowlist the sender).

### Prod, prepared but not live
- [ ] The same secrets on `spark-ping`, with prod's own values, and the prod bucket.
- [ ] The GitHub `production` environment's `FLY_API_TOKEN` and `MIGRATION_DATABASE_URL` set to the Spark values.
- [ ] Brevo domain authenticated, and mail-tester.com scores at least 9/10.

## Phase 6: prod cutover (Patrick, one quiet hour, Staff told beforehand)

Tell Staff the time. Everyone is signed out afterwards, because sessions are tied to the old host and secret. Passwords keep working if the data moves.

1. [ ] **Freeze.** Post a Thread saying Ping is moving. At the start time, stop the old prod: `fly scale count 0 --app bypatrick-ping`. Nothing can write after that.
2. [ ] **Move the data** (decision 5):
   - **Neon transfer:** transfer the project to the Spark organisation, then set new `ping_app`, `ping_system` and `ping_reader` passwords on main. The old ones have lived in Patrick's tools and GitHub, so they all change.
   - **Dump and restore:** `pg_dump` from the old main branch's direct owner URL, restore it into the new main branch, then set the role passwords and compare row counts per table.
3. [ ] **Copy the Attachments** from the old prod bucket to the new one, for example with `rclone copy` (both buckets are R2 EU). Object keys are UUIDs that the database refers to, so they must stay the same. Check that the object count matches.
4. [ ] **Deploy prod:** `gh workflow run promote.yml`. It migrates the Spark database, deploys `spark-ping` and checks `/healthz`.
5. [ ] **DNS:** nothing to change, because the prod records went in during Phase 5. Check that `fly certs show ping.sparklanguages.com --app <prod app>` reports the certificate as issued.
6. [ ] **Check:** sign in, open an old Thread with an Attachment, check that an old Thread link opens in place, send an invite, and see the Sentry environment `production`.
7. [ ] **Redirect the old hosts.** In Patrick's Cloudflare, add a redirect rule from `ping.bypatrick.app/*` (and staging) to the new host with the path kept. Keep it for at least three months, then remove it.
8. [ ] **Tell Staff** the new address.
9. [ ] Update `.env.local`: the new `READER_DATABASE_URL` on the Spark prod branch, and `READER_STAFF_ID` if the IDs changed. `.worktreeinclude` copies it into new worktrees, so recreate any open ones.

**Rollback** up to step 7: scale the old prod back to 1 (`fly scale count 1 --app bypatrick-ping`) and point people back at the old host. Nothing on the old stack is deleted until Phase 7.

## Phase 7: shut down the personal resources (two weeks after cutover)

- [ ] Fly: destroy `bypatrick-ping` and `bypatrick-ping-staging`, and revoke their deploy tokens.
- [ ] Neon: if the project was transferred, nothing is left in Patrick's org. If it was dumped, delete the old `ping` project once you're sure it's not needed. This is permanent.
- [ ] Cloudflare (Patrick's): delete the old Ping buckets, revoke the `ping-r2-eu-check` test token and every Ping R2 token, and remove the Ping DNS records except the redirect.
- [ ] Brevo and Sentry (Patrick's): remove the `ping.bypatrick.app` sender and the old project.
- [ ] Password manager: move anything Ping-related that's still in Patrick's personal vault into the Spark vault, and delete the stale entries.
- [ ] Claude: update the `client-requests` memory to the new project and repo.

## Phase 8: after the move

- [ ] Unblock #52 (backups) and #53 (monitoring), now built on Spark's R2, Fly and Better Stack.
- [ ] Re-read the go-live checklist. With Spark holding every contract, the DPA, record of processing and second-person items are mostly done. The DPIA, retention, breach and access-request items remain.
- [ ] Put the deploy-token expiry and the monthly cost check in a calendar Doug can see too.

## Private note

A few details are kept out of this public repo: the account addresses, a credentials clean-up step and the GitHub Free risk analysis. They live in `docs/private/spark-migration-plan-full.md` on Patrick's laptop. That folder is excluded from git through `.git/info/exclude`. Move them into this file once the repo is private (Phase 4).
