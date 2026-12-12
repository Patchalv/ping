# Backups use Neon's own snapshots, not a backup job of Ping's

**Status:** accepted

The spec planned Ping's own backup job: a nightly Fly scheduled Machine running `pg_dump`, encrypting it with `age` and writing it to an R2 EU bucket, plus a monthly Machine that restored the latest dump into a temporary Neon branch and checked row counts. Ping is moving to a Fly Free plan that allows three Machines, and prod and staging already use two. Fitting both jobs into one Machine would have put the encryption and decryption keys together, and the job would have needed its own image, tokens, Neon API key and restore code. All of that only rebuilds what Neon already offers.

## Decision

- **Neon backs up the database.** A backup schedule on the `production` branch takes a snapshot every day at 02:00 UTC and keeps each one 30 days. The project's history window is 7 days, for instant point-in-time restore.
- **The schedule starts at go-live**, when prod moves to Neon's Launch plan, because backup schedules need a paid plan. Until then, the pilot included, prod has only the free plan's 6-hour history window.
- **No backup code, no backup Machine, no backup bucket and no `age` keys.** Restoring and the monthly restore check are done by hand from [the backup runbook](../backup-runbook.md), through the Neon Console or the `neon` CLI.
- **Monitoring** checks, once the schedule is on, that prod's latest scheduled snapshot is under 26 hours old, as part of the nightly quota check, which already reads the Neon API.

## Consequences

- **No copy outside Neon.** Snapshots live in the same Neon project as prod. Losing the Neon account, or deleting the project, loses the backups too. Before go-live, Patrick decides whether to add an off-site copy (a nightly encrypted `pg_dump` to R2) or accept that risk.
- **Attachments aren't backed up.** They live in R2, which Neon doesn't cover and which doesn't implement S3 bucket versioning. The same decision before go-live covers them.
- **The pilot runs without daily backups.** It holds no child data and no real staff issues, so a loss there would cost little, and Spark doesn't pay for Neon before go-live.
- **The restore check is manual**, so it depends on Patrick doing it each month. It sits beside the monthly Fly usage check so both happen together.
- **Leaving Neon stays mechanical.** A `pg_dump` and restore still moves the database anywhere; that never depended on the backup job.

## Considered options

- **Ping's own nightly dump and monthly restore test on Fly** (the original spec): rejected. It rebuilds Neon's snapshots, needs a third Fly Machine or one Machine holding both keys, and its only real gain, a copy outside Neon, can be added on its own later if wanted.
- **The Neon free plan's single manual snapshot plus its 6-hour history window**: accepted for the pilot only. After go-live a 6-hour window is too short, since a mistake is often noticed the next day.
- **Moving to Launch before the pilot**, so the pilot has daily snapshots too: rejected. It would make Spark pay for Neon earlier, for data that matters little.
