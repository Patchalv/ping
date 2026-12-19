# Moving Ping to Spark-owned accounts

**Status:** Doug approved the plan on 2026-12-14, and setting up has started (2026-12-16). A red-team review on 2026-12-16 added the safeguards marked "(review #n)". Patrick agreed them the same day. Cutover is planned for the second half of January 2027.

**Progress (2026-12-17):** the Spark mailbox works, the GitHub organisation `sparklanguages` exists, and the Neon project and both Fly apps now sit in Spark's organisations. Fly went differently from decision 6: the existing apps were moved, not rebuilt, and they keep their `bypatrick-*` names (decided 2026-12-17). Phases 5–7 now describe moving them in place. By 2026-12-18 every Phase 2 account existed under Spark, and Phase 3 was done apart from PR 3b (merged at cutover) and the repo name in the docs (after Phase 4).

Phase 0 decisions:
- **Go-ahead and authority to sign:** Doug approved the plan, including Patrick accepting each provider's terms and data protection agreement (DPA) for Spark (2026-12-14, Thread "Moving Ping to Spark's accounts: three costs to confirm"). This settles decision 7.
- **Neon:** the Launch plan, about $6–7 a month (same Thread).
- **The account mailbox:** an existing Spark Google account (its address is in the vault). It needs a code from Doug only at the first sign-in (2026-12-14, Thread "An email address for Ping's accounts"). Decision 1.
- **The domain:** `ping.sparklanguages.com`, and `staging.ping.sparklanguages.com` for staging (2026-12-14, Thread "Ping's web address once it moves to Spark's accounts"). Decision 3.
- **Keep the prod data** (decision 5).
- **GitHub:** a Spark organisation on Team, $4 a month, with Patrick's personal account (`Patchalv`) as its only owner and only seat (2026-12-16). The repo goes private. Decision 4.
- **Fly:** the Free plan, on a new Fly login registered to the Spark mailbox and shared with Doug through the vault. Doug's card goes on at sign-up (2026-12-16). Decision 6. **Changed (2026-12-17):** a shared Spark organisation with Patrick as a member, and the existing apps moved into it with their names kept (see decision 6).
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
| Database | Neon project `ping` (`icy-brook-62019204`), Frankfurt, Postgres 18, free plan. `production` is the root branch, `staging` its child. | **Moved (2026-12-17)** to Spark's Neon organisation (`org-broad-water-42618027`), still on Free. Was Patrick's personal Neon org. |
| App hosting | Fly apps `bypatrick-ping` and `bypatrick-ping-staging`, `fra` | **Moved (2026-12-17)** to Spark's Fly organisation (`spark-968`), with the same names, IPs and certificates. Was Patrick's personal Fly org and card. The names are in both `fly.*.toml` files and both workflows (`*.fly.dev` health checks). Fly apps can't be renamed. |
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
- **Second half of January: the cutover** (review #14). Merging PR 3b (prod's new host) and the Phase 6 cutover happen in one sitting, and nothing else is merged or promoted in between. Once PR 3b is on `master`, any Promote moves prod to the new host, so the gap stays short.

## Phase 0: decisions (with Doug where noted)

0. **Send Doug the costs doc and record his decisions.**
   - [x] Send Doug the costs doc as a PDF. Patrick sent it on 2026-12-12. The doc is [Ping's third-party services and costs](https://claude.ai/artifact/ADvmeKn4t9riz7i7wTkqUR), a Claude Doc with prices checked on 2026-12-12. For each outside service it says, in plain language, what the service does, what the price options are and which it recommends. It ends with a summary, the totals and the decisions Doug needs to make.
   - [x] Record Doug's decisions. They're in the status block at the top (2026-12-16).
   - [x] Tell Doug what to expect (review #16): about $11 a month (€10), and a worst case of about $25. That's Neon awake around the clock, about $19, plus Fly over its allowance, which bills the whole month. Billing alerts on Neon and Fly reach Patrick (Phase 2). Done 2026-12-18, with the Fly DPA email and his card for GitHub Team and Neon Launch.

   Research behind the doc, done on 2026-12-12, is in Patrick's local Claude notes, not in the repo: `database-alternatives.md`, `hosting-alternatives.md`, `combined-platforms.md` and `neon-awake-investigation.md`. The verdict is to keep Neon and Fly. No single vendor that does both beats the split.

1. **Which identity owns the accounts.** **Decided (2026-12-14): an existing Spark Google account** (its address is in the vault). Doug passes Patrick a code at the first sign-in only. Every vendor account is created with it, and its login is in the vault Doug shares. Vendor alerts would land in that shared inbox, so Patrick's own address is added as a second recipient wherever the vendor allows (review #19, Phase 2).
2. **Where the credentials live.** A vault in Spark's existing password manager, or Bitwarden Free, which allows sharing between two people. It's shared with Doug, and it holds every account login, every recovery code and every secret this plan creates.
3. **The domain.** **Decided (2026-12-14): `ping.sparklanguages.com`, with `staging.ping.sparklanguages.com` for staging.** The DNS for `sparklanguages.com` is managed at WordPress.com, where `fotos.sparklanguages.com` was set up. Patrick can't be added as a user there, so each sign-in needs a code from Doug, which Patrick asks for when he needs it. That shapes the work:
   - **Export the DNS settings before the first edit** (review #12). The same account holds the records for Spark's website and email. Only add records; change and delete nothing.
   - **Add every record in one sitting, well before cutover.** The new hostnames aren't used yet, so the prod records can point at the prod app early. Cutover then needs no DNS change, and no code from Doug on the day. The records are:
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

   **Changed (2026-12-17):** something close to the fallback. The Spark login created a shared organisation, "Spark" (`spark-968`), and Patrick's personal account joined it as Admin. Both apps were moved into it with `fly apps move`. Patrick decided the same day to keep the `bypatrick-*` names rather than create `spark-ping*` apps: the move kept the secrets, IPs, certificates and release history, and the names only show in the `*.fly.dev` addresses. Phases 5–7 are written for this. Free allows one user and this organisation has two, so it's probably on a paid plan, but the plan, Doug's card and a billing alert haven't been confirmed.
7. **Authority to sign.** **Given on 2026-12-14** in the Thread "Moving Ping to Spark's accounts: three costs to confirm". Still open: whether the planned "processing agreement with Spark" (go-live checklist) is needed once Spark holds every contract directly.

**Monthly cost once moved:**
- **Expected:** about $11 (€10). That's GitHub Team $4 plus Neon Launch about $6–7. Fly stays inside its free allowance.
- **Worst case:** about $25, if the database stays awake around the clock (about $19 on Neon) and Fly goes over its allowance.

Both are well under the €50 cap.

## Phase 1: Spark identity and vault (Patrick, about an hour)

- [ ] Create the Spark vault, or a Bitwarden Free one, and share it with Doug. **Deferred (2026-12-18):** for now Patrick keeps the logins, keys and secrets in his own password manager, so Doug can't reach them without Patrick until the vault exists. Move them across when it does.
- [x] Sign in to the Spark mailbox for the first time, with the code Doug passes on (2026-12-17).
- [ ] Save the mailbox login in the vault.
- [ ] Payment: Doug enters Spark's card himself when a vendor asks for one (Neon, Fly, and GitHub in Phase 4). Patrick tells him beforehand (agreed 2026-12-16).
- [x] Get Doug's written OK to accept vendor terms and DPAs for Spark (2026-12-14).
- [x] **Do the credentials step in the private note before anything in Phase 2 starts** (review #21). From then on, credentials are passed only through the vault, never in a Thread.

## Phase 2: Spark accounts (Patrick, in any order, about half a day)

For each vendor:
- sign up with the Spark mailbox and save the login in the vault;
- where the vendor requires two-step sign-in, use email or SMS codes, or a passkey, not an authenticator app;
- add Patrick's own address as a second recipient for alerts and billing emails (review #19). List any vendor where that isn't possible here: _none found yet_;
- accept the **DPA** in Spark's name;
- set Spark's billing details.

### GitHub organisation
- [x] Create the organisation from Patrick's personal account, the only owner (decision 4): `sparklanguages` (2026-12-17). The billing email is the Spark mailbox (not checked yet).
- [x] Leave it on Free for now. It moves to Team in Phase 4.
- [x] Don't transfer the repo yet. That happens in Phase 4, once the code changes are ready.

### Neon
- [x] Create a Neon organisation for Spark, in the EU: "Spark" (`org-broad-water-42618027`), Frankfurt (2026-12-17).
- [ ] Move it to the **Launch** plan when Doug adds the card, and set a billing alert that reaches Patrick. Until then it's on Free, with only 6 hours of restore history. Deferred on 2026-12-18: upgrade before the cutover at the latest, or sooner if usage nears Free's monthly compute cap. Prod used about 76 CU-hours a month before the transfer.
- [x] **Transfer the whole `ping` project into it now, before Phase 5** (review #2). Done 2026-12-17: `icy-brook-62019204` is in the Spark organisation with both branches, and prod and staging kept working. Neon supports moving a project between organisations when Patrick is an admin in the source. The destination plan must be the same tier or higher, which Free to Launch is. Disconnect any integrations first. The credentials and connection strings don't change, so the old prod and staging keep running untouched, and billing moves to Spark straight away. Snapshots and the backup schedule move with the project.
- [x] Not needed, because the transfer worked. **Fallback, only if the transfer fails: a new project plus dump and restore** (review #3, #18).
  - Rehearse it first: restore into a scratch branch in the Spark organisation, then run the RLS suite and the catalog guard against it. `pg_dump` doesn't carry roles, so create `ping_app`, `ping_system` and `ping_reader` before restoring, and use `pg_dump` 18.
  - Keep any dump of prod data in an encrypted temporary folder, never in the repo or a synced folder, and delete it in the same cutover step.
- [ ] The DPA is covered: Neon's FAQ (updated 2026-12-07, read 2026-12-12) says its standard terms include it on every plan, Launch included. All that's left is a one-line written confirmation from Neon that it covers Ping's account (a go-live item). Ask now; it can take time. **Dropped (2026-12-18):** Patrick decided not to ask, and relies on the DPA in Neon's standard terms. Update the go-live item to match.

### Fly
- [x] Create a new Fly login with the Spark mailbox (2026-12-17). It created the shared organisation `spark-968`, and Patrick's personal account is an Admin in it (decision 6).
- [x] Spark's card is on, and a billing alert at $5 is set (2026-12-18).
- [ ] Save the login in the vault.
- [ ] Have Spark sign Fly's **DPA** at fly.io/compliance. Requested 2026-12-18; Fly emails Doug to sign it.
- [x] Put the apps in the Spark organisation. Both existing apps were moved with `fly apps move` (2026-12-17), keeping the `bypatrick-*` names (decision 6). This replaces the earlier plan to create new `spark-ping*` apps.
- [x] Give each app a shared IPv4 and an IPv6, never a dedicated IPv4 (runbook § Fly, step 3). The moved apps kept theirs (checked 2026-12-17).

### Cloudflare
- [x] Create a Spark Cloudflare account, for R2 only (2026-12-18). The DNS for `sparklanguages.com` stays at WordPress.com (decision 3).
- [x] Create the R2 buckets with jurisdiction `eu`, which can't change later: prod and staging. R2 buckets can't move between accounts, so these are new buckets, and the Attachments are copied at cutover. Done 2026-12-18: `ping-prod` and `ping-staging`.
- [x] Create one token per bucket, each scoped to its own bucket (2026-12-18). The keys and the EU endpoint are in the vault.
- [x] Confirm on the billing page that EU-jurisdiction usage counts against the free allowance (a go-live item). Reported done 2026-12-18.

### Sentry
- [x] Create an organisation in the **EU (Frankfurt) region**. The server refuses any DSN outside `.ingest.de.sentry.io`. Done 2026-12-18, and the region was confirmed as EU.
- [x] Create project `ping` (Node.js). Keep Data Scrubber and the default scrubbers on, and turn on Prevent Storing of IP Addresses (runbook § Sentry). Done 2026-12-18, and the DSN is in the vault.
- [x] Use a new project rather than moving the old one. Its history is only proof-of-concept errors.
- [ ] Releases and source maps ([#144](https://github.com/sparklanguages/ping/issues/144)), which waited for this organisation so its token is created here. The code is in [#181](https://github.com/sparklanguages/ping/pull/181), merged 2026-12-19: every event carries the deployed commit as its release, the image build uploads source maps when it has a token, and the server answers 404 for any `.map` and any missing `/assets/` file. Until the token is set, deploys skip the upload. After #181 merges (runbook § Sentry source maps):
  - create an organisation token in this organisation, and set it as `SENTRY_AUTH_TOKEN` in the `staging` and `production` GitHub environments, with the org slug as the variable `SENTRY_ORG`;
  - rerun Deploy staging, then check on staging that an SPA and a server test error each show the commit as their release with a readable stack, and that the bundle's `.map` answers 404. Prod picks it up at the next promote.

  Progress 2026-12-19: the token and `SENTRY_ORG` are set in both environments. On staging, the `.map` and missing-asset 404s work, and an SPA and a server test error (PING-3, PING-2) both carry the commit as their release. The stacks aren't readable yet. The deploy that followed the merge ran before the token existed, and its rerun uploaded the maps, but Fly kept the Machine on the image it already had for that commit, so the deployed files have no debug IDs. The next merge to `master` deploys a new commit with them; then repeat the two test errors.

### Brevo
- [x] Create a Spark Brevo account **early**: a new account can be held for review for 1–3 days (review #1, #17). Created 2026-12-18.
- [x] Confirm the Brevo account is fully activated, not limited, before Phase 5. No review or limit banner on 2026-12-18. The first staging test email confirms it.
- [x] Authenticate the new sending domain: the DKIM CNAMEs, the Brevo code TXT, SPF `v=spf1 include:spf.brevo.com ~all`, and DMARC at `p=none`. The records go in at WordPress.com, in the same sitting as the A and AAAA records (decision 3). DMARC reports (`rua`) go to a mailbox. Done 2026-12-18: individual DNS records, no branded subdomain, and DMARC reports to Brevo and the Spark mailbox. Brevo verified and authenticated the domain.
- [x] Create an SMTP key. Two keys, `ping-prod` and `ping-staging`, created 2026-12-18 and saved in the vault. Leave Brevo's IP blocking for SMTP keys off, because Fly's outgoing IPs aren't fixed.
- [x] Add the sender `Ping <no-reply@ping.sparklanguages.com>` (2026-12-18). The default sender Brevo made from the sign-up address isn't used by Ping, so ignore its warnings.

### Better Stack
- [x] Create the account now under Spark, so that #53 builds on it directly (2026-12-18). No monitors or integrations yet.

## Phase 3: code and docs (Claude sessions, one issue each) — closed 2026-12-18

Filed as issues on 2026-12-18, each to get its own worktree and PR, as CLAUDE.md asks. None of them changes behaviour on the current hosts until it's deployed with the new values.

**Closed (2026-12-18).** Items 1–4 are done, PR 3a is merged and the docs are updated. Two pieces are carried forward, and their issues stay open until then: PR 3b ([#170](https://github.com/sparklanguages/ping/pull/170), issue #167) is merged in Phase 6, and the repo name in the docs (#168) changes after Phase 4.

1. **Sign-in codes by email ([#129](https://github.com/sparklanguages/ping/issues/129)).** Doug chose email codes, because Staff use `@sparklanguages.com` or free Gmail addresses (2026-12-14). Ship the code before the move. The plan said to **switch it on 3–5 days after cutover**, once real invite and reset emails from the new sender had arrived (review #1). It was switched on in prod before the move instead (2026-12-17), so Phase 6 step 6 checks that One-time password emails from the new sender arrive. Add to its acceptance criteria:
   - the command-line reset in its proposal works, and is tested on the new prod before cutover;
   - any later change of `BETTER_AUTH_SECRET` keeps the old secret alongside the new one (Better Auth's versioned secrets), so backup codes and trusted devices survive (review #24). Switching it on after cutover means the new prod's fresh secret breaks nothing.

   Brevo's free 300 emails a day is plenty for about 20 Staff, at one code per device every 30 days.
2. **The sender address comes from config ([#164](https://github.com/sparklanguages/ping/issues/164)).** Replace the hardcoded `FROM_ADDRESS` in `apps/server/src/lib/email.ts` with an `EMAIL_FROM` variable. Keep a local default, require it in production, and list it in `.env.example` and the README. **Done (2026-12-18)** in [#169](https://github.com/sparklanguages/ping/pull/169).
3. **Links that point at the old host still open in place ([#165](https://github.com/sparklanguages/ping/issues/165)).** Rich text already holds links to `ping.bypatrick.app`. After the move, `inAppPath` (`apps/web/src/components/rich-text/in-app-link.ts`) would see them as external and open them in a new tab. Two parts:
   - in the app, treat a configured list of former origins as the app's own: `PING_FORMER_ORIGINS`, done in [#173](https://github.com/sparklanguages/ping/pull/173) (2026-12-18) and set in both `fly.*.toml` files;
   - outside the app, a redirect from the old hosts to the new ones keeps a link opened anywhere else working (Phase 6).
4. **Run the test suite once per merge, not twice ([#166](https://github.com/sparklanguages/ping/issues/166))** (review #7). Deploy staging currently reruns the full CI that the PR already passed. On a private repo every minute counts against the 3,000 a month. **Done (2026-12-18)** in [#172](https://github.com/sparklanguages/ping/pull/172): the deploy no longer reruns the suite, and the live `master` ruleset now requires branches to be up to date before merging.
5. **New hosts, PR 3a and PR 3b ([#167](https://github.com/sparklanguages/ping/issues/167)).** The Fly app names stay (decision 6), so only the hosts change, and the `*.fly.dev` health checks stay as they are. It's two PRs, because staging moves weeks before prod:
   - **PR 3a, staging,** merged in Phase 5: `BETTER_AUTH_URL` and the comments in `fly.staging.toml`, and the environment URL in `deploy.yml`. **Merged (2026-12-18)** as [#171](https://github.com/sparklanguages/ping/pull/171); staging answers on `https://staging.ping.sparklanguages.com`.
   - **PR 3b, prod,** merged during the cutover (Phase 6): the same in `fly.prod.toml` and `promote.yml`. Test fixtures that use `ping.bypatrick.app` as sample data can change here too. **Open as draft [#170](https://github.com/sparklanguages/ping/pull/170)** (2026-12-18), with CI green.
6. **Docs ([#168](https://github.com/sparklanguages/ping/issues/168)).** **Done (2026-12-18)** in [#174](https://github.com/sparklanguages/ping/pull/174), except the repo name, which waits for Phase 4; #168 stays open until then.
   - Update `docs/deploy-runbook.md`, `docs/spec/platform.md` and `docs/spec/go-live.md` with the new accounts. Strike the go-live items this plan finishes.
   - Remove the "handing accounts over" line from `docs/spec/README.md`.
   - Add an ADR, or an amendment to ADR 0001, recording the move and the cost change.
   - Update the repo name in CLAUDE.md, `docs/agents/issue-tracker.md` and `.github/rulesets/README.md`, and the hosts in `.claude/skills/ping-thread/SKILL.md`. Add to the skill that it's used only on "Development of Ping" Threads (review #20).

## Phase 4: move the repo (Patrick, about 30 minutes)

- [x] **Measure the Actions minutes first** (review #7). The 1,900 minutes a month measured on 2026-12-12 is wall-clock time on a public repo. Private billing rounds each job up to the minute and bills parallel jobs separately. Sum the billable time of about 10 recent runs (`gh api repos/<owner>/ping/actions/runs/<id>/timing`), with #4 from Phase 3 in place, and check it fits in 3,000 a month. Measured 2026-12-18 over the last 30 days (343 runs, each job rounded up to the minute): 2,202 billable minutes, of which 386 were Deploy staging rerunning CI. Without that rerun (#172) it's about 1,820 a month, which fits in 3,000 with room to spare. That month was busy, and the up-to-date-branch rule adds a rerun whenever `master` moved under a PR.
- [x] Transfer `Patchalv/ping` to the Spark organisation (Settings › Transfer). Issues, PRs, labels and history move with it. GitHub redirects the old URL as long as nobody creates a new `Patchalv/ping`. Done 2026-12-18: `sparklanguages/ping`, still public. Checked straight after: both environments kept their `FLY_API_TOKEN` and `MIGRATION_DATABASE_URL` and their `master`-only rule, and the `master` ruleset is active with the required `check` and up-to-date branches.
- [ ] Move the organisation to **GitHub Team**, with Patrick's seat only. Doug enters the card. Waiting for Doug (2026-12-18); the repo stays public until this and the spending cap are done. Do this before going private: going private on Free removes the environment secrets, the `master`-only deploy rule and the ruleset.
- [ ] Set an Actions spending cap of about $10, with an alert at 75%, not a $0 cap (review #7). Running out of minutes would stop CI, staging deploys and Promote, so prod couldn't be patched.
- [ ] Then make the repo private.
- [ ] Check that the `staging` and `production` environments, their **Selected branches: `master`** rule and the `master` ruleset all came across. Reapply the ruleset with the command in `.github/rulesets/README.md` if not.
- [x] Install Renovate and the Claude GitHub app on the organisation, for this repo only. Both installed 2026-12-18, with access to all repositories; `ping` is the organisation's only repo, so narrow both to it if another repo is added.
- [x] Copy Project 5 to the organisation (`gh project copy 5 --source-owner Patchalv --target-owner sparklanguages` copies the fields and views, not the items), add the open issues to it, and recreate the "Client requests" view. Then close the old project. Done 2026-12-18, and the old project 5 is closed: "Ping Kanban" is now [sparklanguages project 1](https://github.com/orgs/sparklanguages/projects/1), linked to the repo. The copy kept every view, "Client requests" included, and all 25 open issues are on it with their Status.
- [x] Locally: `git remote set-url origin https://github.com/sparklanguages/ping.git`, in every worktree. Done 2026-12-18; worktrees share the main checkout's config, so one command covered them all.
- [x] Finish [#168](https://github.com/sparklanguages/ping/issues/168): the repo name `sparklanguages/ping` in CLAUDE.md, `docs/agents/issue-tracker.md` and `.github/rulesets/README.md` (carried over from Phase 3). That closes #168. Done 2026-12-18 in [#176](https://github.com/sparklanguages/ping/pull/176).

## Phase 5: move staging onto Spark's services, then prepare prod (Patrick, with Claude, about half a day)

The Fly apps stay `bypatrick-ping` and `bypatrick-ping-staging`, already in Spark's Fly organisation (decision 6). What changes is what they point at: the new hostnames, and Spark's R2, Sentry and Brevo. Staging moves first, completely, before prod is touched. The database stays as it is, and its passwords don't change until cutover.

### Staging
- [x] DNS at WordPress.com, in one sitting with Doug's code (decision 3): A and AAAA records for `staging.ping.sparklanguages.com` to the staging app's IPs and for `ping.sparklanguages.com` to the prod app's IPs (`fly ips list --app <app>`), plus Brevo's records. Then add the certificates:
  - `fly certs add staging.ping.sparklanguages.com --app bypatrick-ping-staging`
  - `fly certs add ping.sparklanguages.com --app bypatrick-ping`

  Done 2026-12-18. The existing records were screenshotted first (review #12), and the editor accepted every name. All nine records were checked through public DNS, both certificates are issued, and `/healthz` answers on both new hosts. The wildcard `*` CNAME at the root no longer covers `ping` or anything under it.

  Each app then answers on its old and its new hostname. Sign-in only works on the host in `BETTER_AUTH_URL`, so nobody uses the new prod host by accident.
- [x] Stage staging's new secrets on `bypatrick-ping-staging` with `fly secrets set --stage`, so they apply with the next deploy:
  - the new `SENTRY_DSN`;
  - Brevo SMTP and `EMAIL_FROM` (Phase 3 item 2 must be merged first);
  - the `STORAGE_*` values for the new staging bucket.

  Done 2026-12-18, set after PR 3a had merged (without `--stage`, so staging restarted with them; release v73). Staging answers 200 and reports to a Sentry EU project afterwards.

  `DATABASE_URL`, `SYSTEM_DATABASE_URL`, `BETTER_AUTH_SECRET` and `EMAIL_ALLOWLIST` stay. Staging's existing Attachments stay in the old bucket; copy them across with `rclone copy` if they're wanted.
- [x] Merge PR 3a. The staging deploy it starts applies the staged secrets, and the pooler smoke test must print `POOLER SMOKE PASSED`. Merged 2026-12-18 as [#171](https://github.com/sparklanguages/ping/pull/171); the staging deploys since then succeeded, and the latest printed `POOLER SMOKE PASSED`.
- [x] Check staging on `staging.ping.sparklanguages.com`: `/healthz`, sign in, add an Attachment and download it, a Sentry test error arrives, and an invite reaches **a real Spark inbox** (a go-live item; if it lands in spam, ask Spark's IT to allowlist the sender). Progress 2026-12-18: `/healthz` answers 200, and sign-in works with a One-time password emailed from the new sender (tested in a private window, since a trusted device skips the code). An Attachment uploads and downloads, and a browser test error reaches Spark's Sentry project (Firefox's tracking protection blocked the first try; [#175](https://github.com/sparklanguages/ping/issues/175) sends browser errors through Ping's server). An invite landed in a real Spark inbox, not spam. Done 2026-12-18.
- [x] Run `fly machines list` and check the Machine count against the organisation's plan (review #9). One Machine on staging (2026-12-18), and one on prod.
- [x] **Email rehearsal, at least a week before the cutover** (review #1): from staging, send invites, password resets and sign-in codes to one `@sparklanguages.com` inbox and one Gmail inbox. All of them must land in the inbox, not spam or quarantine. Done 2026-12-18: everything landed in the inbox.

### Prod, prepared before the cutover
- [x] A Fly deploy token for each app, in the GitHub `staging` and `production` environments as `FLY_API_TOKEN`. Done 2026-12-17, since the old tokens no longer showed after the move. Both expire 2027-12-17 (the calendar reminder is in Phase 8).
- [x] Brevo domain authenticated, and mail-tester.com scores at least 9/10. Authenticated; the first test (2026-12-18, a staging invite) scored 8.3: SPF, DKIM and DMARC pass and no blocklists. The points lost are Brevo's open-tracking pixels (images without alt text, and too little text next to them, -1.5) and Brevo's own bounce domain (-0.25). Brevo only lets Enterprise customers turn tracking off, so 8.3 is accepted (2026-12-18): the email rehearsal landed in the inbox at Spark and Gmail. Brevo's anonymous tracking is the setting to use, so opens and clicks aren't tied to a person.
- [x] Save prod's current `SENTRY_DSN`, SMTP and `STORAGE_*` values in the vault. Fly can't show a secret once it's set, and the rollback needs them. Done 2026-12-18, in Patrick's password manager.
- [x] PR 3b open and green, but not merged. Draft [#170](https://github.com/sparklanguages/ping/pull/170), 2026-12-18.

## Phase 6: prod cutover (Patrick, one quiet hour, Staff told beforehand)

Tell Staff the time. Everyone is signed out afterwards, because sessions belong to the old host. Passwords keep working. The next sign-in needs a One-time password, because Trusted devices belong to the old host too.

1. [ ] **Freeze.** Post a Thread saying Ping is moving, and ask Staff to send or copy any unsent drafts first: drafts are stored per address and are lost (review #22). Nothing else is merged or promoted until step 8.
2. [ ] **Stage prod's new secrets** on `bypatrick-ping` with `fly secrets set --stage`: the new `SENTRY_DSN`, Brevo SMTP and `EMAIL_FROM`, and the `STORAGE_*` values for the new prod bucket. Nothing changes until the deploy. The database URLs and `BETTER_AUTH_SECRET` stay.
3. [ ] **Copy the Attachments** from the old prod bucket to the new one with `rclone copy` (both buckets are R2 EU). Object keys are UUIDs that the database refers to, so they must stay the same. Prod keeps running on the old bucket meanwhile.
4. [ ] **Deploy prod.** Merge PR 3b, wait for Deploy staging to pass on it, then run `gh workflow run promote.yml`. It migrates the database (nothing new), deploys `bypatrick-ping` with the new host and the staged secrets, and checks `/healthz`. Prod is down only for the restart.
5. [ ] **Copy the Attachments again** with `rclone copy`. It only copies what's new, so it picks up anything uploaded between step 3 and the deploy. Check that the object counts match, and that `fly certs show ping.sparklanguages.com --app bypatrick-ping` reports the certificate as issued.
6. [ ] **Check:** sign in on `ping.sparklanguages.com` with a One-time password. If the email doesn't arrive within a few minutes, run `fly secrets set SIGN_IN_CODES=off --app bypatrick-ping` straight away, so Staff can sign in with their password alone, and fix the sender before unsetting it. Then open an old Thread with an Attachment, check that an old Thread link opens in place, send an invite, and see the Sentry environment `production`.
7. [ ] **Tell Staff** the new address.
8. [ ] **Go/no-go, 1 hour after step 6 passes** (review #11). Before this point, roll back if anything is wrong. After it, fix forward.
9. [ ] **Then rotate every database password** (review #6, #15):
   - `neondb_owner`, and the `MIGRATION_DATABASE_URL` in both GitHub environments;
   - `ping_app` and `ping_system` on `production` and `staging`, then `fly secrets set` on `bypatrick-ping` and `bypatrick-ping-staging`;
   - `ping_reader`, and `READER_DATABASE_URL` in `.env.local`. `.worktreeinclude` copies it into new worktrees, so recreate any open ones.
10. [ ] **Redirect the old hosts** (review #13). In Patrick's Cloudflare, switch the `ping.bypatrick.app` and `staging.ping.bypatrick.app` records to **proxied**, pointing at a placeholder address (`192.0.2.1` and `100::`), since redirect rules only run on proxied traffic. Add a redirect rule to the new host with the path kept, and test it with `curl -I`. Put the removal date, three months on, in a calendar Doug can see (review #23).

**Rollback, before the go/no-go only.** The database doesn't change, so nothing in it is lost:
1. Put prod's old values back from the vault with `fly secrets set --stage --app bypatrick-ping`.
2. Run `gh workflow run promote.yml -f sha=<the master commit before PR 3b>`. That commit already passed staging, so Promote accepts it, and prod goes back to the old host.
3. Copy any Attachments uploaded since cutover back to the old bucket with `rclone copy`.
4. Revert PR 3b on `master`, so the next Promote doesn't redo the cutover.

**After 3–5 days:** if `SIGN_IN_CODES` was turned off at step 6, turn it back on with `fly secrets unset SIGN_IN_CODES --app bypatrick-ping` once the sender is fixed.

## Phase 7: shut down the personal resources (two weeks after cutover)

- [ ] Fly: nothing to destroy, because the same apps carry on in Spark's organisation. When the redirect is removed (Phase 6 step 10), remove the old certificates with `fly certs remove ping.bypatrick.app --app bypatrick-ping` and `fly certs remove staging.ping.bypatrick.app --app bypatrick-ping-staging`.
- [ ] Neon: nothing is left in Patrick's org after the transfer. If the fallback was used, delete the old `ping` project once you're sure it's not needed. This is permanent.
- [ ] Cloudflare (Patrick's): delete the old Ping buckets, revoke the `ping-r2-eu-check` test token and every Ping R2 token, and remove the Ping DNS records, except the redirect until its removal date.
- [ ] Brevo and Sentry (Patrick's): remove the `ping.bypatrick.app` sender and the old project.
- [ ] Password manager: move anything Ping-related that's still in Patrick's personal vault into the Spark vault, and delete the stale entries.
- [x] Claude: update the `client-requests` memory to the new project and repo. Done 2026-12-18.

## Phase 8: after the move

- [ ] Unblock #53 (monitoring), now built on Spark's Better Stack.
- [ ] Re-read the go-live checklist. With Spark holding every contract, the DPA and record-of-processing items are mostly done. List Claude (Anthropic) as a processor in Ping's record of processing, because the Thread reader passes "Development of Ping" Threads through it (review #20). The second-person item is done except for GitHub (decision 4). The DPIA, retention, breach and access-request items remain.
- [ ] Put the deploy-token expiry, the redirect removal and the monthly cost check in a calendar Doug can see too.

## Private note

A few details are kept out of this public repo: the account addresses, a credentials clean-up step and the GitHub Free risk analysis. They live in `docs/private/spark-migration-plan-full.md` on Patrick's laptop, in a folder excluded from git through `.git/info/exclude`. This public file is made from it with `python3 -I docs/private/redact.py docs/private/spark-migration-plan-full.md docs/spark-migration-plan.md`, so edit the full file, not this one. Move the details in once the repo is private (Phase 4).
