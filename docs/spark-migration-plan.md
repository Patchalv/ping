# Moving Ping to Spark-owned accounts

**Status:** Doug approved the plan on 2026-12-14, and setting up has started (2026-12-16). A red-team review on 2026-12-16 added the safeguards marked "(review #n)". Patrick agreed them the same day. Cutover is planned for the second half of January 2027.

Phase 0 decisions:
- **Go-ahead and authority to sign:** Doug approved the plan, including Patrick accepting each provider's terms and data protection agreement (DPA) for Spark (2026-12-14, Thread "Moving Ping to Spark's accounts: three costs to confirm"). This settles decision 7.
- **Neon:** the Launch plan, about $6–7 a month (same Thread).
- **The account mailbox:** an existing Spark Google account (its address is in the vault). It needs a code from Doug only at the first sign-in (2026-12-14, Thread "An email address for Ping's accounts"). Decision 1.
- **The domain:** `ping.sparklanguages.com`, and `staging.ping.sparklanguages.com` for staging (2026-12-14, Thread "Ping's web address once it moves to Spark's accounts"). Decision 3.
- **Keep the prod data** (decision 5).
- **GitHub:** a Spark organisation on Team, $4 a month, with Patrick's personal account (`Patchalv`) as its only owner and only seat (2026-12-16). The repo goes private. Decision 4.
- **Fly:** the Free plan, on a new Fly login registered to the Spark mailbox and shared with Doug through the vault. Doug's card goes on at sign-up (2026-12-16). Decision 6.
- **Sign-in codes by email for every Staff member (#129):** built before the move. The plan was to switch them on 3–5 days after it (2026-12-14, Thread "Security Access"; 2026-12-16; Phase 3), but Patrick switched them on in prod before the move instead (2026-12-17, after testing on staging), so cutover has a check for them (Phase 6).
- **No authenticator apps** for vendor accounts. Where a vendor requires two-step sign-in, use email or SMS codes, or a passkey (2026-12-16).

Doug wants Ping on Spark's accounts before it rolls out widely. Today every account Ping runs on belongs to Patrick personally. This plan moves each one to an account that Spark owns, pays for and can reach without Patrick, with Patrick as its administrator.

The spec lists "handing accounts and infrastructure over to Spark" as out of scope (`docs/spec/README.md`). This plan brings it into scope, so that line changes in Phase 3.

## Where everything lives today

| What | Where it is now | Tied to Patrick by |
| --- | --- | --- |
| Code, issues, PRs, CI | GitHub `sparklanguages/ping`, moved from Patrick's user account (`Patchalv`) in Phase 4, still **public**. Environments `staging` and `production`, `master` ruleset. | Repo owner until the transfer. Its URL was in CLAUDE.md, `.github/rulesets/README.md`, the docs' issue links, two code comments and migration 0020 (which keeps the old name, as migrations on `master` don't change), and Claude's memory. |
| Planning board | GitHub Project 5 "Ping Kanban", including the "Client requests" view | A user-owned project. It does not move when the repo moves. |
| GitHub apps | Renovate (dependency PRs), the Claude GitHub app (Auto-fix and reviews) | Installed on Patrick's account |
| Database | Neon project `ping` (`icy-brook-62019204`), Frankfurt, Postgres 18, free plan. `production` is the root branch, `staging` its child. | Patrick's personal Neon org, next to 5 unrelated projects |
| App hosting | Fly apps `bypatrick-ping` and `bypatrick-ping-staging`, `fra` | Patrick's personal Fly org and card. The names are in both `fly.*.toml` files and both workflows (`*.fly.dev` health checks). Fly apps can't be renamed. |
| Domain and DNS | `ping.bypatrick.app` and `staging.ping.bypatrick.app`, DNS on Cloudflare | Patrick owns `bypatrick.app`. The host is in both toml files, both workflows, the `ping-thread` skill, tests, and Thread links already stored in rich text. |
| Email | Brevo SMTP, sender `Ping <no-reply@ping.bypatrick.app>`, DKIM, SPF and DMARC on `ping.bypatrick.app` | Patrick's Brevo account. The sender is hardcoded in `apps/server/src/lib/email.ts:14`. |
| Attachments | Cloudflare R2, EU-jurisdiction buckets | Patrick's Cloudflare account, sharing its free allowance with his other R2 use. The test token for `ping-r2-eu-check` is still live. |
| Errors | Sentry, EU region, project `ping` | Patrick's Sentry org |
| Uptime and heartbeats | Better Stack, planned in #53, not set up yet | Nothing yet |
| Backups | Neon's own snapshots and instant restore (#52, ADR 0009), with the daily schedule set at go-live | The Neon project, so they move with it |
| Secrets | Fly secrets, GitHub environment secrets, Patrick's password manager, `READER_DATABASE_URL` in `.env.local` | Patrick holds every one, and only Patrick |

Two things follow from this:

- **#53 (monitoring) should wait until after the move.** Built now, it would create Better Stack checks in Patrick's accounts that then have to move too.
- **Nothing needs moving that can't be rebuilt.** The stack was designed to be portable (ADR 0001): a database transfer or dump, an object copy, and the same Docker image. The only things with history are the repo, the database and the Attachments.

## Timeline

- **Now, in December:** Phases 0–2, plus everything that has to wait on someone else, so it's done by January:
  - Brevo's review of a new account, which can take 1–3 days;
  - Neon's written DPA confirmation;
  - Spark signing Fly's DPA;
  - Doug changing the leaked passwords (Phase 1);
  - certificates for the new hostnames.
- **Early January:** Phase 3 code, Phase 4 repo move, Phase 5 staging.
- **Second half of January: the 24-hour window** (review #14). The Phase 5 prod preparation, the merge of PR 3 (new hosts and app names) and the Phase 6 cutover all happen within 24 hours. Nothing else is merged to `master` in that window. Once PR 3 is merged and the prod secrets are swapped, the old prod can't be deployed any more, so the window keeps the time it can't be patched short.

## Phase 0: decisions (with Doug where noted)

0. **Send Doug the costs doc and record his decisions.**
   - [x] Send Doug the costs doc as a PDF. Patrick sent it on 2026-12-12. The doc is [Ping's third-party services and costs](https://claude.ai/artifact/ADvmeKn4t9riz7i7wTkqUR), a Claude Doc with prices checked on 2026-12-12. For each outside service it says, in plain language, what the service does, what the price options are and which it recommends. It ends with a summary, the totals and the decisions Doug needs to make.
   - [x] Record Doug's decisions. They're in the status block at the top (2026-12-16).
   - [ ] Tell Doug what to expect (review #16): about $11 a month (€10), and a worst case of about $25. That's Neon awake around the clock, about $19, plus Fly over its allowance, which bills the whole month. Billing alerts on Neon and Fly reach Patrick (Phase 2).

   Research behind the doc, done on 2026-12-12, is in Patrick's local Claude notes, not in the repo: `database-alternatives.md`, `hosting-alternatives.md`, `combined-platforms.md` and `neon-awake-investigation.md`. The verdict is to keep Neon and Fly. No single vendor that does both beats the split.

1. **Which identity owns the accounts.** **Decided (2026-12-14): an existing Spark Google account** (its address is in the vault). Doug passes Patrick a code at the first sign-in only. Every vendor account is created with it, and its login is in the vault Doug shares. Vendor alerts would land in that shared inbox, so Patrick's own address is added as a second recipient wherever the vendor allows (review #19, Phase 2).
2. **Where the credentials live.** A vault in Spark's existing password manager, or Bitwarden Free, which allows sharing between two people. It's shared with Doug, and it holds every account login, every recovery code and every secret this plan creates.
3. **The domain.** **Decided (2026-12-14): `ping.sparklanguages.com`, with `staging.ping.sparklanguages.com` for staging.** The DNS for `sparklanguages.com` is managed at WordPress.com, where `fotos.sparklanguages.com` was set up. Patrick can't be added as a user there, so each sign-in needs a code from Doug, which Patrick asks for when he needs it. That shapes the work:
   - **Export the DNS settings before the first edit** (review #12). The same account holds the records for Spark's website and email. Only add records; change and delete nothing.
   - **Add every record in one sitting, well before cutover.** The new hostnames aren't used yet, so the prod records can point at the new Fly app early. Cutover then needs no DNS change, and no code from Doug on the day. The records are:
     - A and AAAA records for both hostnames;
     - Brevo's DKIM CNAMEs and code TXT;
     - SPF and DMARC on `ping.sparklanguages.com`.
   - **The only planned later visit** is moving DMARC to `p=quarantine` a few weeks after go-live.
   - **Check before relying on it** that WordPress.com's DNS editor accepts every record type and name needed (A, AAAA, CNAME and TXT on `ping.` and `staging.ping.`).
   - **Cloudflare is now for R2 only.** DMARC reports (`rua`) go to a mailbox, not Cloudflare DMARC Management.
4. **Repo visibility and the GitHub plan.** **Decided (2026-12-16): private, on GitHub Team, $4 a month, with Patrick's personal account as the only owner and the only seat.** A private repo on Free would lose environment secrets, the rule that only `master` can deploy, and the ruleset (GitHub docs, read 2026-12-12). Team keeps all three.
   - **Why one seat.** On Team, every person with access to a private repo uses a paid seat, outside collaborators included (GitHub docs, read 2026-12-16). A shared Spark owner plus Patrick's account would be $8. Patrick develops from his own account, and switching `gh` accounts all day isn't workable.
   - **Accepted risk.** If Patrick becomes unreachable without warning, nobody at Spark can get into GitHub. That's the one exception to the go-live item "a second person can reach every account". The running app, the database and every other account stay reachable through the vault.
   - **Leaving step.** Before Patrick steps away, he adds a Spark user as owner and removes himself, which keeps it at one seat.
   - **GitHub requires two-step sign-in** on any account that pushes code. Patrick's account already meets that.

5. **Prod data.** **Decided: keep it.** Staff keep their passwords, because the hashes move with the data.
6. **Fly: which account and plan.** **Decided (2026-12-16): the Free plan, on a new Fly login registered to the Spark mailbox, shared by Patrick and Doug through the vault.** Prod stays at 256 MB, about $3.15 of the $5 monthly allowance. What Fly's docs say (read 2026-12-16):
   - **Personal accounts only, one member.** That's why the login is shared. Nothing bars a company from using the plan, and nothing explicitly bans sharing a login, though the terms read as one login per person.
   - **A card is needed.** Without one, Machines stop after 5 minutes. Doug adds Spark's card at sign-up.
   - **Going over $5 doesn't stop Ping.** The account moves to paid automatically, and the whole month is billed, not just the amount over $5.
   - **Three Machines at most.** Prod and staging use two. Backups no longer need a Machine, because they're Neon snapshots (#52). `fly console` for `bootstrap-admin` starts a temporary one. Whether Fly's build machine counts is unclear; check with `fly machines list` after the first deploy (review #9).
   - **Spark signs Fly's DPA** at fly.io/compliance. It doesn't come with Fly's standard terms.

   Fallback: a Spark business organisation on pay-as-you-go, about $3–5 a month.
7. **Authority to sign.** **Given on 2026-12-14** in the Thread "Moving Ping to Spark's accounts: three costs to confirm". Still open: whether the planned "processing agreement with Spark" (go-live checklist) is needed once Spark holds every contract directly.

**Monthly cost once moved:**
- **Expected:** about $11 (€10). That's GitHub Team $4 plus Neon Launch about $6–7. Fly stays inside its free allowance.
- **Worst case:** about $25, if the database stays awake around the clock (about $19 on Neon) and Fly goes over its allowance.

Both are well under the €50 cap.

## Phase 1: Spark identity and vault (Patrick, about an hour)

- [ ] Create the Spark vault, or a Bitwarden Free one, and share it with Doug.
- [ ] Sign in to the Spark mailbox for the first time, with the code Doug passes on. Save its login in the vault.
- [ ] Payment: Doug enters Spark's card himself when a vendor asks for one (Neon, Fly, and GitHub in Phase 4). Patrick tells him beforehand (agreed 2026-12-16).
- [x] Get Doug's written OK to accept vendor terms and DPAs for Spark (2026-12-14).
- [ ] **Do the credentials step in the private note before anything in Phase 2 starts** (review #21). From then on, credentials are passed only through the vault, never in a Thread.

## Phase 2: Spark accounts (Patrick, in any order, about half a day)

For each vendor:
- sign up with the Spark mailbox and save the login in the vault;
- where the vendor requires two-step sign-in, use email or SMS codes, or a passkey, not an authenticator app;
- add Patrick's own address as a second recipient for alerts and billing emails (review #19). List any vendor where that isn't possible here: _none found yet_;
- accept the **DPA** in Spark's name;
- set Spark's billing details.

### GitHub organisation
- [ ] Create the organisation (for example `spark-ping` or `sparklanguages`) from Patrick's personal account, the only owner (decision 4). The billing email is the Spark mailbox.
- [ ] Leave it on Free for now. It moves to Team in Phase 4.
- [ ] Don't transfer the repo yet. That happens in Phase 4, once the code changes are ready.

### Neon
- [ ] Create a Neon organisation for Spark, in the EU, on the **Launch** plan. Set a billing alert that reaches Patrick.
- [ ] **Transfer the whole `ping` project into it now, before Phase 5** (review #2). Neon supports moving a project between organisations when Patrick is an admin in the source. The destination plan must be the same tier or higher, which Free to Launch is. Disconnect any integrations first. The credentials and connection strings don't change, so the old prod and staging keep running untouched, and billing moves to Spark straight away. Snapshots and the backup schedule move with the project.
- [ ] **Fallback, only if the transfer fails: a new project plus dump and restore** (review #3, #18).
  - Rehearse it first: restore into a scratch branch in the Spark organisation, then run the RLS suite and the catalog guard against it. `pg_dump` doesn't carry roles, so create `ping_app`, `ping_system` and `ping_reader` before restoring, and use `pg_dump` 18.
  - Keep any dump of prod data in an encrypted temporary folder, never in the repo or a synced folder, and delete it in the same cutover step.
- [ ] The DPA is covered: Neon's FAQ (updated 2026-12-07, read 2026-12-12) says its standard terms include it on every plan, Launch included. All that's left is a one-line written confirmation from Neon that it covers Ping's account (a go-live item). Ask now; it can take time.

### Fly
- [ ] Create a new Fly login with the Spark mailbox, on the Free plan (decision 6). Doug adds Spark's card at sign-up. Save the login in the vault. Set a billing alert that reaches Patrick.
- [ ] Have Spark sign Fly's **DPA** at fly.io/compliance.
- [ ] Create two new apps in that login's personal organisation, because the names can't change and `bypatrick-*` shouldn't stay. For example `spark-ping` and `spark-ping-staging`. `fly apps move` would keep the old names, so don't use it.
- [ ] Give each app a shared IPv4 and an IPv6, never a dedicated IPv4 (runbook § Fly, step 3).

### Cloudflare
- [ ] Create a Spark Cloudflare account, for R2 only. The DNS for `sparklanguages.com` stays at WordPress.com (decision 3).
- [ ] Create the R2 buckets with jurisdiction `eu`, which can't change later: prod and staging. R2 buckets can't move between accounts, so these are new buckets, and the Attachments are copied at cutover.
- [ ] Create one token per bucket, each scoped to its own bucket.
- [ ] Confirm on the billing page that EU-jurisdiction usage counts against the free allowance (a go-live item).

### Sentry
- [ ] Create an organisation in the **EU (Frankfurt) region**. The server refuses any DSN outside `.ingest.de.sentry.io`.
- [ ] Create project `ping` (Node.js). Keep Data Scrubber and the default scrubbers on, and turn on Prevent Storing of IP Addresses (runbook § Sentry).
- [ ] Use a new project rather than moving the old one. Its history is only proof-of-concept errors.

### Brevo
- [ ] Create a Spark Brevo account **early**: a new account can be held for review for 1–3 days (review #1, #17). Confirm it's fully activated, not limited, before Phase 5.
- [ ] Authenticate the new sending domain: the DKIM CNAMEs, the Brevo code TXT, SPF `v=spf1 include:spf.brevo.com ~all`, and DMARC at `p=none`. The records go in at WordPress.com, in the same sitting as the A and AAAA records (decision 3). DMARC reports (`rua`) go to a mailbox.
- [ ] Create an SMTP key.

### Better Stack
- [ ] Create the account now under Spark, so that #53 builds on it directly.

## Phase 3: code and docs (Claude sessions, one issue each)

File these as issues, each with its own worktree and PR, as CLAUDE.md asks. None of them changes behaviour on the current hosts until it's deployed with the new values.

1. **Sign-in codes by email ([#129](https://github.com/sparklanguages/ping/issues/129)).** Doug chose email codes, because Staff use `@sparklanguages.com` or free Gmail addresses (2026-12-14). Ship the code before the move. The plan said to **switch it on 3–5 days after cutover**, once real invite and reset emails from the new sender had arrived (review #1). It was switched on in prod before the move instead (2026-12-17), so Phase 6 step 6 checks that One-time password emails from the new sender arrive. Add to its acceptance criteria:
   - the command-line reset in its proposal works, and is tested on the new prod before cutover;
   - any later change of `BETTER_AUTH_SECRET` keeps the old secret alongside the new one (Better Auth's versioned secrets), so backup codes and trusted devices survive (review #24). Switching it on after cutover means the new prod's fresh secret breaks nothing.

   Brevo's free 300 emails a day is plenty for about 20 Staff, at one code per device every 30 days.
2. **The sender address comes from config.** Replace the hardcoded `FROM_ADDRESS` in `apps/server/src/lib/email.ts` with an `EMAIL_FROM` variable. Keep a local default, require it in production, and list it in `.env.example` and the README.
3. **Links that point at the old host still open in place.** Rich text already holds links to `ping.bypatrick.app`. After the move, `inAppPath` (`apps/web/src/components/rich-text/in-app-link.ts`) would see them as external and open them in a new tab. Two parts:
   - in the app, treat a configured list of former origins as the app's own: `PING_FORMER_ORIGINS`, done in [#165](https://github.com/sparklanguages/ping/issues/165);
   - outside the app, a redirect from the old hosts to the new ones keeps a link opened anywhere else working (Phase 6).
4. **Run the test suite once per merge, not twice** (review #7). Deploy staging currently reruns the full CI that the PR already passed. On a private repo every minute counts against the 3,000 a month.
5. **New hosts and app names (PR 3).** This one merges inside the 24-hour window (Timeline), not before. Update:
   - `fly.prod.toml` and `fly.staging.toml`: `app`, `BETTER_AUTH_URL` and the comments;
   - `deploy.yml` and `promote.yml`: environment URLs and the `*.fly.dev` health checks;
   - `.github/rulesets/README.md`: the repo path;
   - the `bypatrick-ping` example in `apps/server/src/db/cli/bootstrap-admin.ts`.

   Test fixtures that use `ping.bypatrick.app` as sample data can change in the same PR.
6. **Docs.**
   - Update `docs/deploy-runbook.md`, `docs/spec/platform.md` and `docs/spec/go-live.md` with the new accounts. Strike the go-live items this plan finishes.
   - Remove the "handing accounts over" line from `docs/spec/README.md`.
   - Add an ADR, or an amendment to ADR 0001, recording the move and the cost change.
   - Update the repo name in CLAUDE.md and `docs/agents/issue-tracker.md`, and the hosts in `.claude/skills/ping-thread/SKILL.md`. Add to the skill that it's used only on "Development of Ping" Threads (review #20).

## Phase 4: move the repo (Patrick, about 30 minutes)

- [x] **Measure the Actions minutes first** (review #7). The 1,900 minutes a month measured on 2026-12-12 is wall-clock time on a public repo. Private billing rounds each job up to the minute and bills parallel jobs separately. Sum the billable time of about 10 recent runs (`gh api repos/<owner>/ping/actions/runs/<id>/timing`), with #4 from Phase 3 in place, and check it fits in 3,000 a month. Measured on 2026-12-18 over the previous 30 days (all 346 runs, each job rounded up to the minute): about 1,900 billable minutes a month with #4 in place (PR checks 1,664, staging deploys 207, Promote 17), or about 2,270 if every staging deploy fell back to rerunning CI. Weeks vary a lot: the busiest, 23–29 November, comes to about 950 with #4 in place, so a whole month at that pace would pass 3,000. The spending cap below covers that.
- [x] Transfer the repo from Patrick's account (`Patchalv`) to the Spark organisation, as `sparklanguages/ping` (Settings › Transfer). Issues, PRs, labels and history move with it. GitHub redirects the old URL as long as nobody creates a new `ping` repo on `Patchalv`.
- [ ] Move the organisation to **GitHub Team**, with Patrick's seat only. Doug enters the card. Do this before going private: going private on Free removes the environment secrets, the `master`-only deploy rule and the ruleset.
- [ ] Set an Actions spending cap of about $10, with an alert at 75%, not a $0 cap (review #7). Running out of minutes would stop CI, staging deploys and Promote, so prod couldn't be patched.
- [ ] Then make the repo private.
- [ ] Check that the `staging` and `production` environments, their **Selected branches: `master`** rule and the `master` ruleset all came across. Reapply the ruleset with the command in `.github/rulesets/README.md` if not.
- [ ] Install Renovate and the Claude GitHub app on the organisation, for this repo only.
- [ ] Copy Project 5 to the organisation (`gh project copy 5 --source-owner Patchalv --target-owner <org>` copies the fields and views, not the items), add the open issues to it, and recreate the "Client requests" view. Then close the old project.
- [ ] Locally: `git remote set-url origin https://github.com/<org>/ping.git`, in every worktree.

## Phase 5: build staging on Spark, then prepare prod (Patrick, with Claude, about half a day)

Staging first, completely, before prod is touched. The old stack keeps serving people and keeps deploying from `master` the whole time, so the database passwords don't change until cutover.

### Staging
- [ ] Fly secrets on `spark-ping-staging`:
  - `DATABASE_URL` and `SYSTEM_DATABASE_URL` for the Neon `staging` branch, with its current passwords (they're rotated at cutover);
  - a fresh `BETTER_AUTH_SECRET`;
  - the new `SENTRY_DSN`;
  - Brevo SMTP and `EMAIL_FROM`;
  - `EMAIL_ALLOWLIST`;
  - the `STORAGE_*` values for the staging bucket.
- [ ] DNS at WordPress.com, in one sitting with Doug's code (decision 3): A and AAAA records for `staging.ping.sparklanguages.com` to the staging app's IPs and for `ping.sparklanguages.com` to the prod app's IPs, plus Brevo's records. Then `fly certs add` for both hostnames.
- [ ] Deploy staging by hand from PR 3's branch (`fly deploy --config fly.staging.toml --ha=false`), since PR 3 isn't merged until the window. Run the pooler smoke test on it.
- [ ] Check staging: `/healthz`, sign in, add an Attachment and download it, a Sentry test error arrives, and an invite reaches **a real Spark inbox** (a go-live item; if it lands in spam, ask Spark's IT to allowlist the sender).
- [ ] Run `fly machines list` and check the 3-Machine limit (review #9).
- [ ] **Email rehearsal, at least a week before the freeze** (review #1): from staging, send invites, password resets and, with #129 switched on for staging, sign-in codes to one `@sparklanguages.com` inbox and one Gmail inbox. All of them must land in the inbox, not spam or quarantine.

### Prod, prepared inside the 24-hour window
- [ ] Fly secrets on `spark-ping`: prod's database URLs with its current passwords, a fresh `BETTER_AUTH_SECRET`, the prod bucket, and the same Sentry and Brevo values.
- [ ] A Fly deploy token for each new app, in the GitHub `staging` and `production` environments as `FLY_API_TOKEN`. Put their expiry in a calendar Doug can see too.
- [ ] Merge PR 3. Deploy staging now targets `spark-ping-staging`, and the pooler smoke test must print `POOLER SMOKE PASSED`.
- [ ] Brevo domain authenticated, and mail-tester.com scores at least 9/10.

## Phase 6: prod cutover (Patrick, one quiet hour, Staff told beforehand)

Tell Staff the time. Everyone is signed out afterwards, because sessions are tied to the old host and secret. Passwords keep working.

1. [ ] **Freeze.** Post a Thread saying Ping is moving, and ask Staff to send or copy any unsent drafts first: drafts are stored per address and are lost (review #22). At the start time, stop the old prod: `fly scale count 0 --app bypatrick-ping`. Nothing can write after that.
2. [ ] **The data is already in Spark's Neon** (moved in Phase 2). Nothing to copy. If the fallback was used, restore the final dump now, compare row counts per table, then delete the dump (review #18).
3. [ ] **Copy the Attachments** from the old prod bucket to the new one, for example with `rclone copy` (both buckets are R2 EU). Object keys are UUIDs that the database refers to, so they must stay the same. Check that the object count matches.
4. [ ] **Deploy prod:** `gh workflow run promote.yml`. It migrates the database, deploys `spark-ping` and checks `/healthz`.
5. [ ] **DNS:** nothing to change, because the prod records went in during Phase 5. Check that `fly certs show ping.sparklanguages.com --app spark-ping` reports the certificate as issued.
6. [ ] **Check:** sign in, which needs a One-time password, because the new secret makes every Trusted device stop working. If the One-time password email doesn't arrive within a few minutes, run `fly secrets set SIGN_IN_CODES=off --app spark-ping` straight away, so Staff can sign in with their password alone, and fix the sender before unsetting it. Then open an old Thread with an Attachment, check that an old Thread link opens in place, send an invite, and see the Sentry environment `production`.
7. [ ] **Tell Staff** the new address.
8. [ ] **Go/no-go, 1 hour after step 6 passes** (review #11). Before this point, roll back if anything is wrong. After it, fix forward: a rollback would lose everything written since cutover.
9. [ ] **Then rotate every database password** (review #6, #15). Only now, so rollback stays possible until the go/no-go:
   - `neondb_owner`, and the `MIGRATION_DATABASE_URL` in both GitHub environments;
   - `ping_app` and `ping_system` on `production` and `staging`, then `fly secrets set` on both new apps;
   - `ping_reader`, and `READER_DATABASE_URL` in `.env.local`. `.worktreeinclude` copies it into new worktrees, so recreate any open ones.
10. [ ] **Redirect the old hosts** (review #13). In Patrick's Cloudflare, switch the `ping.bypatrick.app` and `staging.ping.bypatrick.app` records to **proxied**, pointing at a placeholder address (`192.0.2.1` and `100::`), since redirect rules only run on proxied traffic. Add a redirect rule to the new host with the path kept, and test it with `curl -I`. Put the removal date, three months on, in a calendar Doug can see (review #23).

**Rollback, before the go/no-go only:** scale the old prod back to 1 (`fly scale count 1 --app bypatrick-ping`) and point people back at the old host. It still works, because the passwords haven't changed and the old prod's Fly secrets still match. If the passwords were already rotated, first put the new ones on the old app with `fly secrets set --app bypatrick-ping DATABASE_URL='<…>' SYSTEM_DATABASE_URL='<…>'`. Nothing on the old stack is deleted until Phase 7.

**After 3–5 days:** if `SIGN_IN_CODES` was turned off at step 6, turn it back on with `fly secrets unset SIGN_IN_CODES --app spark-ping` once the sender is fixed.

## Phase 7: shut down the personal resources (two weeks after cutover)

- [ ] Fly: destroy `bypatrick-ping` and `bypatrick-ping-staging`, and revoke their deploy tokens.
- [ ] Neon: nothing is left in Patrick's org after the transfer. If the fallback was used, delete the old `ping` project once you're sure it's not needed. This is permanent.
- [ ] Cloudflare (Patrick's): delete the old Ping buckets, revoke the `ping-r2-eu-check` test token and every Ping R2 token, and remove the Ping DNS records, except the redirect until its removal date.
- [ ] Brevo and Sentry (Patrick's): remove the `ping.bypatrick.app` sender and the old project.
- [ ] Password manager: move anything Ping-related that's still in Patrick's personal vault into the Spark vault, and delete the stale entries.
- [ ] Claude: update the `client-requests` memory to the new project and repo.

## Phase 8: after the move

- [ ] Unblock #53 (monitoring), now built on Spark's Better Stack.
- [ ] Re-read the go-live checklist. With Spark holding every contract, the DPA and record-of-processing items are mostly done. List Claude (Anthropic) as a processor in Ping's record of processing, because the Thread reader passes "Development of Ping" Threads through it (review #20). The second-person item is done except for GitHub (decision 4). The DPIA, retention, breach and access-request items remain.
- [ ] Put the deploy-token expiry, the redirect removal and the monthly cost check in a calendar Doug can see too.

## Private note

A few details are kept out of this public repo: the account addresses, a credentials clean-up step and the GitHub Free risk analysis. They live in `docs/private/spark-migration-plan-full.md` on Patrick's laptop, in a folder excluded from git through `.git/info/exclude`. This public file is made from it with `python3 -I docs/private/redact.py docs/private/spark-migration-plan-full.md docs/spark-migration-plan.md`, so edit the full file, not this one. Move the details in once the repo is private (Phase 4).
