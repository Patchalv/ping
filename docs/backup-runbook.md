# Backup runbook

How prod's database is backed up, how to restore it, and the monthly restore check. The decisions behind it are in [platform.md › Backups](spec/platform.md#backups-prod-only) and [ADR 0009](adr/0009-backups-use-neon-snapshots.md). Staging has no scheduled snapshots.

Neon does the backing up. Ping runs no backup job of its own:

- **Daily snapshots** of the `production` branch (the project's main branch) at 02:00 UTC, each kept 30 days.
- **A 7-day history window**, for instant restore to any moment in the last week. It's a project setting, so it covers `staging` too.

Not covered: a copy outside Neon, and Attachments (in R2). Both are open questions in platform.md.

## Before you start

- The commands were checked against Neon's docs on 2026-12-12, not yet run. The [restore drill](#restore-drill-before-go-live) is their first real run.
- Every step works from the [Neon Console](https://console.neon.tech) (project `ping`) or the Neon CLI. Install the CLI with `npm install --global neonctl`, sign in with `neon auth`, then point it at the project once:

  ```bash
  neon set-context --project-id <project ID from Settings → General>
  ```

- The SQL below runs as `neondb_owner`, which can read every row despite row-level security. Get its **direct** URL (host without `-pooler`) for a branch with:

  ```bash
  neon connection-string <branch> --role-name neondb_owner
  ```

## Set up the schedule (once, at go-live)

1. Check that the project is on the **Launch** plan (**Billing**). It moves there when it's transferred to Spark's Neon organisation ([spark-migration-plan.md](spark-migration-plan.md), Phase 2). Backup schedules need a paid plan.
2. Set the history window to 7 days: **Settings → Postgres → History window**, then **Save**. The same page shows it afterwards. Neon's API also sets it, as `history_retention_seconds` 604800 on the project.
3. Turn on the backup schedule: **Backup & restore → Edit schedule → Daily**, at 02:00 UTC, kept 30 days. Or:

   ```bash
   neon snapshots schedule set --branch production --frequency daily --hour 2 --retention 2592000
   ```

4. Check it:

   ```bash
   neon snapshots schedule get --branch production
   ```

   It shows one daily entry at hour 2 with `retention_seconds` 2592000.
5. The next day, check that the first scheduled snapshot is there (next section).

## Check the backups

```bash
neon snapshots list
```

The newest scheduled snapshot should be less than 26 hours old. The nightly quota check fails if it isn't ([#53](https://github.com/sparklanguages/ping/issues/53)). The Console's **Backup & restore** page shows the same list.

## Restore

Every restore loses the writes made after the point you restore to. Tell the Staff members using Ping before you start, and ask them to stop posting until you say it's done.

Pick the restore that fits:

| What happened | Use |
| --- | --- |
| A mistake in the last 7 days, and you know when | [Instant restore](#instant-restore-to-a-moment-in-the-last-7-days) |
| Older than 7 days, or you want to look before you switch | [Multi-step restore from a snapshot](#multi-step-restore-from-a-snapshot) |
| You're sure of the snapshot, and speed matters | [One-step restore from a snapshot](#one-step-restore-from-a-snapshot) |

Prefer instant restore when it reaches far enough. Neon doesn't support instant restore on a branch created from a snapshot (checked 2026-12-12), so after a snapshot restore `production` loses instant restore. Snapshots keep working.

### Instant restore to a moment in the last 7 days

In the Console: **Backup & restore**, pick the date and time, then **Preview data** to check it and **Restore**. Or:

```bash
neon branches restore production ^self@2027-01-15T09:30:00Z --preserve-under-name production-before-restore
```

Times are UTC. `production`'s state before the restore is kept as the branch named in `--preserve-under-name`.

### Multi-step restore from a snapshot

In the Console: **Backup & restore**, find the snapshot, then **Restore → Multi-step restore**. The new branch's overview page lets you check it, then switch `production` over to it. With the CLI:

1. Find the snapshot's ID with `neon snapshots list`.
2. Restore it to a new branch. `production` isn't touched yet:

   ```bash
   neon snapshots restore <snapshot-id> --target-branch production --name production-restore
   ```

   The command prints the new branch's ID and the `finalize` command to run.
3. Check the new branch: open it in the Console's **Tables** view, or count its rows with the query in [Count every table's rows](#count-every-tables-rows).
4. Switch `production` over to it:

   ```bash
   neon snapshots finalize <new-branch-id>
   ```

   This moves prod's compute to the restored branch and renames it `production`. The old branch becomes `production (old)`, and the backup schedule moves with `production`.

### One-step restore from a snapshot

In the Console: **Backup & restore**, find the snapshot, then **Restore → One-step restore**. Or:

```bash
neon snapshots restore <snapshot-id> --target-branch production --finalize
```

The old branch becomes `production (old)`.

### After any restore

- **Check the app.** Sign in to prod (https://ping.sparklanguages.com from cutover, https://ping.bypatrick.app before it) and open a Channel. The app connects as `ping_app` and `ping_system` on the same hostname, so it needs no change unless the passwords changed.
- **Passwords.** Neon only gives the roles new passwords when the replaced branch was protected, and `production` isn't protected today. If they did change, get the new URLs from the Console's **Connect** dialog for `production`, build the app's URLs as in [deploy-runbook.md › Neon](deploy-runbook.md#1-neon), and update them:

  ```bash
  fly secrets set --app bypatrick-ping DATABASE_URL='<ping_app pooled URL>' SYSTEM_DATABASE_URL='<ping_system pooled URL>'
  ```

  ```bash
  gh secret set MIGRATION_DATABASE_URL --env production --repo sparklanguages/ping
  ```

  `gh` asks for the value: the `neondb_owner` direct URL. Then update `READER_DATABASE_URL` in your `.env.local`.
- **The old branch.** Keep it until you're sure the restore is right, then delete it:

  ```bash
  neon branches delete '<old branch name>'
  ```

- **Staging.** `staging` is a child of `production`, created while it was still empty. An instant restore moves it onto the preserved branch, and a snapshot restore may too: the [restore drill](#restore-drill-before-go-live) checks. Neon won't delete a branch that still has children, so while `staging` hangs off the old branch, either keep the old branch, or recreate `staging` first. Recreate it as a **schema-only** branch of `production` (Console: **Branches → New branch**, with schema only), never one with prod's data, then redo its URLs and secrets as in [deploy-runbook.md › Neon](deploy-runbook.md#1-neon), and reseed it.
- **Root branches.** A branch restored from a snapshot is a root branch, and Launch allows 5 root branches. Delete the ones you no longer need.

## Monthly restore check

On the first of each month, with the Fly usage check ([deploy-runbook.md › Monthly](deploy-runbook.md#monthly)):

1. Find the newest scheduled snapshot with `neon snapshots list`.
2. Restore it to a new branch, without `--finalize`, so `production` isn't touched:

   ```bash
   neon snapshots restore <snapshot-id> --name restore-check-2027-01
   ```

3. Count every table's rows on that branch and on `production`, using the query below. If `neon connection-string` says the branch has no compute, add one:

   ```bash
   neon branches add-compute restore-check-2027-01
   ```

   A restored snapshot is a root branch, and Launch allows 5, so don't skip the last step.
4. **It passes** when:
   - both list the same tables;
   - every table that has rows in `production` has rows on the restored branch;
   - the newest row in `drizzle.__drizzle_migrations` is the same on both, unless a migration was promoted since the snapshot;
   - the differences in counts look like one day's use. The snapshot is up to a day older than prod, so the counts won't match exactly, and sweepers delete rows, so prod can also have fewer.
5. Delete the branch:

   ```bash
   neon branches delete restore-check-2027-01
   ```

If the check fails, look at the Console's **Backup & restore** page and the schedule first. The off-site copy is still an open question (platform.md › Backups), so there's no other backup to fall back on.

### Count every table's rows

Run this as `neondb_owner` on the branch's direct URL (`psql '<url>'`). It counts every table in `public` and `drizzle` in one statement:

```sql
select table_schema, table_name,
       (xpath('/row/n/text()',
              query_to_xml(format('select count(*) as n from %I.%I', table_schema, table_name),
                           false, true, '')))[1]::text::bigint as row_count
from information_schema.tables
where table_schema in ('public', 'drizzle') and table_type = 'BASE TABLE'
order by table_schema, table_name;
```

The `neon_auth` schema belongs to Neon, not to Ping, so the query leaves it out.

## Restore drill (before go-live)

Once, after the schedule is on and before real Spark data arrives, do real restores end to end and write down what happened, so the first real one isn't a surprise. Do the instant restore first: after a snapshot restore, `production` can't use instant restore any more.

1. Start a Thread you'll recognise, such as "Before the drill", and wait for the next scheduled snapshot.
2. Note the time, then delete that Thread in Ping.
3. Do an [instant restore](#instant-restore-to-a-moment-in-the-last-7-days) to a minute before the delete.
4. Check:
   - the Thread is back, and the app signs in and loads;
   - which branch `staging` now hangs off, and whether staging still deploys and signs in;
   - whether `ping_app`, `ping_system` and `ping_reader` kept their passwords;
   - whether the preserved branch can be deleted, and what had to move first.
5. Delete the Thread again, then do a [multi-step restore](#multi-step-restore-from-a-snapshot) of the snapshot from step 1, with `finalize`, and check the same things. Also check that the backup schedule moved to the new `production` and that the next day's snapshot appears.
6. Clean up the old branches, and record the results below. Fix any step in this runbook that turned out wrong.

### Drill record

- **Date:** not done yet.
- **Instant restore:** where `staging` ended up, whether passwords changed, what had to move before the old branch could go.
- **Snapshot restore:** the same, plus whether the schedule moved and the next snapshot appeared.
- **Runbook fixes made:**
