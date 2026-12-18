# Go-live checklist

The proof of concept runs on fake data only. Real Spark data goes into Ping only once every item below is done. Running this checklist is not part of the planning map; it happens after the build.

The move to Spark-owned accounts ([spark-migration-plan.md](../spark-migration-plan.md)) finishes the items marked "the move does this" below. Each one is ticked when that step of the move is done.

## Before the pilot

The pilot runs after [Phase 4](https://github.com/sparklanguages/ping/issues/25) with Doug, Inge and two or three other Staff members. Their names and emails are personal data, so these come first:

- [ ] The vendor DPAs are accepted in Spark's name for every vendor in use by then: Neon, Fly, Cloudflare, Brevo and Sentry.
- [ ] The pilot group has been told the rule: no child data and no real staff issues in Ping until go-live.

## Agreements and records

- [ ] A processing agreement with Spark is in place, or Spark confirms it isn't needed now that Spark holds every vendor contract directly.
- [ ] A record of processing activities for Ping is written. It lists Claude (Anthropic) as a processor, because `pnpm thread:read` passes "Development of Ping" Threads through it.
- [ ] Every vendor DPA is accepted in Spark's name: Neon, Fly (signed at fly.io/compliance), Cloudflare, Brevo, Sentry and Better Stack. The move does this in Phase 2.
- [ ] Neon confirms in writing that its DPA covers Ping's plan.
- [ ] A DPIA screening is done, and a full DPIA if the screening calls for one. Ping holds children's data.
- [ ] A written procedure covers access and erasure requests. Patrick carries them out by hand in the database.
- [ ] A retention statement says how long Threads, Attachments, audit events and backups are kept.
- [ ] A breach procedure says who Patrick tells at Spark, and how fast.
- [ ] A second person at Spark can reach every account if Patrick is unavailable. The move does this: every login is in the vault shared with Doug. The one accepted exception is GitHub, where Patrick's account is the only owner ([migration plan, decision 4](../spark-migration-plan.md#phase-0-decisions-with-doug-where-noted)).

## Hosting

- [ ] Neon is moved from the free plan to Launch, and Spark has agreed to cover it. The move does this in Phase 2: Doug agreed on 2026-12-14. Backup schedules need it.

## Cutover from Obs

- [ ] A cutover plan is agreed with Spark: the date, when Obs goes read-only, and who recreates open cases by hand as Threads. There is no migration tooling.

## Storage

- [ ] On Spark's Cloudflare account's R2 usage or billing page, confirm that EU-jurisdiction bucket usage counts against the R2 free allowance. The docs list no exclusion, but nobody has checked billing.
- [ ] Revoke the test R2 token created for the `ping-r2-eu-check` bucket. The move does this in Phase 7.
- [ ] The prod and staging buckets exist with jurisdiction `eu`. The move does this in Phase 2, in Spark's Cloudflare account.

## Backups and monitoring

- [ ] The daily snapshot schedule and the 7-day history window are on ([backup runbook](../backup-runbook.md#set-up-the-schedule-once-at-go-live)), and the first scheduled snapshot exists.
- [ ] The first restore drill is done and written up in the backup runbook.
- [ ] A copy outside Neon and backups of Attachments are either set up or ruled out, and the retention statement says which ([platform.md › Backups](platform.md#backups-prod-only)).
- [ ] Every monitoring heartbeat (both sweepers, quota check) has been green for a week.

## Email

- [ ] A test invite sent to a real Spark address reaches the inbox. The move does this in Phase 5. If it doesn't, ask Spark's IT to allowlist the sender.
- [ ] After 2–4 weeks of clean DMARC reports, move `ping.sparklanguages.com` to `p=quarantine` at WordPress.com (a code from Doug).

## Sources

- [How is Ping deployed, backed up and monitored?](https://github.com/sparklanguages/ping/issues/12#issuecomment-6862919205)
- [Set up and verify an EU Cloudflare R2 bucket for Attachments](https://github.com/sparklanguages/ping/issues/14#issuecomment-6863228101)
- [How do the first Admins get in, and how do invite and reset emails arrive?](https://github.com/sparklanguages/ping/issues/15#issuecomment-6863586131)
