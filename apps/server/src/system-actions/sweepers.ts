// The housekeeping sweepers (data-model.md › Housekeeping), as ping_system: work with no
// signed-in Staff member behind it (ADR 0004).
//
// - sweepPendingUploads deletes pending Attachments never posted within 24 hours, and
//   queues their files in the same transaction.
// - sweepFiles deletes queued files from object storage, then their queue rows. A failure
//   counts an attempt and keeps the error, and the next sweep tries again, because a
//   database transaction can't include object storage.
// - sweepAuditEvents deletes audit_event rows older than a year.
//
// housekeepingJobs wraps each with its Better Stack heartbeat, plus the nightly quota
// check (platform.md › Monitoring). startDailyJobs runs them in the server process: once at
// start, then once a day, all in one go. Running more often, or at other times, would keep
// Neon awake (platform.md › Let Neon sleep).
import { asc, eq, sql } from 'drizzle-orm';
import { schema } from '../db';
import type { Heartbeat } from '../lib/monitoring/heartbeat';
import type { Storage } from '../lib/storage/storage';
import type { SystemActions } from './index';
import { checkQuotas, type QuotaSources } from './quota-check';

const { attachment, auditEvent, pendingFileDeletion } = schema;

/** How many queued files one sweep takes. */
const FILE_BATCH = 50;
/** How long a pending Attachment may wait for its post (product.md › Attachments). */
const PENDING_HOURS = 24;
/** How much of a failure's message the queue keeps. */
const ERROR_MAX = 1000;

/**
 * Deletes up to `limit` queued files, oldest first. Rows another server is sweeping are
 * skipped, so two Machines never take the same file. Deleting a file that's already gone
 * succeeds, so a retry after a crash is safe.
 */
export async function sweepFiles(
  deps: { systemActions: SystemActions; storage: Pick<Storage, 'delete'> },
  { limit = FILE_BATCH }: { limit?: number } = {},
): Promise<{ deleted: number; failed: number }> {
  return deps.systemActions.db.transaction(async (tx) => {
    const queued = await tx
      .select({ objectKey: pendingFileDeletion.objectKey })
      .from(pendingFileDeletion)
      .orderBy(asc(pendingFileDeletion.requestedAt))
      .limit(limit)
      .for('update', { skipLocked: true });
    let deleted = 0;
    let failed = 0;
    for (const { objectKey } of queued) {
      try {
        await deps.storage.delete(objectKey);
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        await tx
          .update(pendingFileDeletion)
          .set({
            attempts: sql`${pendingFileDeletion.attempts} + 1`,
            lastError: message.slice(0, ERROR_MAX),
          })
          .where(eq(pendingFileDeletion.objectKey, objectKey));
        continue;
      }
      deleted += 1;
      await tx.delete(pendingFileDeletion).where(eq(pendingFileDeletion.objectKey, objectKey));
    }
    return { deleted, failed };
  });
}

/**
 * Deletes pending Attachments older than 24 hours and queues their files, in one
 * statement. ping_system's policy reaches pending Attachments only.
 */
export async function sweepPendingUploads(deps: {
  systemActions: SystemActions;
}): Promise<{ swept: number }> {
  const result = await deps.systemActions.db.execute(sql`
    with swept as (
      delete from ${attachment}
       where ${attachment.channelId} is null
         and ${attachment.createdAt} < now() - make_interval(hours => ${PENDING_HOURS})
      returning ${attachment.objectKey} as object_key)
    insert into ${pendingFileDeletion} (object_key)
    select object_key from swept
    on conflict do nothing`);
  return { swept: result.rowCount ?? 0 };
}

/** How long audit_event rows are kept (data-model.md › Housekeeping). */
const AUDIT_RETENTION = '1 year';

/** Deletes audit_event rows older than a year. */
export async function sweepAuditEvents(deps: {
  systemActions: SystemActions;
}): Promise<{ deleted: number }> {
  const result = await deps.systemActions.db
    .delete(auditEvent)
    .where(sql`${auditEvent.createdAt} < now() - ${AUDIT_RETENTION}::interval`);
  return { deleted: result.rowCount ?? 0 };
}

/** One job of the daily run. A job that throws is reported, and the others still run. */
export type DailyJob = { name: string; run(): Promise<void> };

/**
 * The daily housekeeping jobs. Each sweeper requests its heartbeat after a successful run;
 * a failed run sends nothing, so Better Stack alerts when the ping is late. The file
 * sweeper runs only where storage is set up, and the quota check only where it has a
 * heartbeat to report to (prod), and it reports a breach as a failure at once.
 */
export function housekeepingJobs(deps: {
  systemActions: SystemActions;
  storage: Pick<Storage, 'delete' | 'totalBytes'> | undefined;
  heartbeats: {
    pendingUploadSweep: Heartbeat;
    fileSweep: Heartbeat;
    auditRetentionSweep: Heartbeat;
  };
  quotaCheck?: { heartbeat: Heartbeat; neon: QuotaSources['neon'] };
}): DailyJob[] {
  const { systemActions, storage, heartbeats, quotaCheck } = deps;
  const jobs: DailyJob[] = [
    {
      name: 'pending-upload-sweeper',
      run: async () => {
        await sweepPendingUploads({ systemActions });
        await heartbeats.pendingUploadSweep.succeed();
      },
    },
  ];
  if (storage) {
    jobs.push({
      name: 'file-deletion-sweeper',
      run: async () => {
        await sweepFiles({ systemActions, storage });
        await heartbeats.fileSweep.succeed();
      },
    });
  }
  jobs.push({
    name: 'audit-event-retention-sweeper',
    run: async () => {
      await sweepAuditEvents({ systemActions });
      await heartbeats.auditRetentionSweep.succeed();
    },
  });
  if (quotaCheck) {
    jobs.push({
      name: 'quota-check',
      run: async () => {
        const breaches = await checkQuotas({ systemActions, storage, neon: quotaCheck.neon });
        if (breaches.length) await quotaCheck.heartbeat.fail(breaches.join('\n'));
        else await quotaCheck.heartbeat.succeed();
      },
    });
  }
  return jobs;
}

/**
 * How often the jobs run after the first run. Neon's Free plan suspends a compute after 5
 * minutes with no queries, so anything near that keeps prod awake all day (#134). Pending
 * Attachments wait 24 hours anyway, so a daily sweep loses nothing.
 */
export const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs every job once at start, then every 24 hours, one after another, one run at a time,
 * until stopped. The first run is at start because every deploy restarts the countdown: a
 * deploy or a staging wake has woken the database already. A job that fails goes to
 * `reportError` and the next job still runs; the next day tries again.
 */
export function startDailyJobs(
  jobs: readonly DailyJob[],
  reportError: (error: unknown, job: string) => void,
): { stop(): void } {
  let running = false;
  const runAll = async () => {
    if (running) return;
    running = true;
    try {
      for (const job of jobs) {
        try {
          await job.run();
        } catch (error) {
          reportError(error, job.name);
        }
      }
    } finally {
      running = false;
    }
  };
  void runAll();
  const timer = setInterval(() => void runAll(), SWEEP_EVERY_MS);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
