// The nightly quota check's readings (platform.md › Monitoring): R2 storage through the
// S3 API, Neon storage, compute and snapshots through the Neon API, and the sweepers'
// backlogs as ping_system. A reading that can't be taken is itself a breach, so the check
// never passes on missing data. quotaBreaches in lib/monitoring decides the thresholds.
import { and, count, gte, isNull, lt, sql } from 'drizzle-orm';
import { schema } from '../db';
import type { NeonReader } from '../lib/monitoring/neon';
import { type QuotaReadings, quotaBreaches, STUCK_ATTEMPTS } from '../lib/monitoring/quota';
import type { Storage } from '../lib/storage/storage';
import type { SystemActions } from './index';

const { attachment, pendingFileDeletion } = schema;

export type QuotaSources = {
  systemActions: SystemActions;
  storage: Pick<Storage, 'totalBytes'> | undefined;
  /** Undefined when NEON_API_KEY or NEON_PROJECT_ID isn't set. */
  neon: { reader: NeonReader; backupSchedule: boolean } | undefined;
};

/** The sweepers' backlogs: queued files, stuck ones, and overdue pending Attachments. */
export async function readBacklog({ systemActions }: Pick<QuotaSources, 'systemActions'>) {
  const [queued] = await systemActions.db
    .select({
      total: count(),
      stuck: count(sql`case when ${gte(pendingFileDeletion.attempts, STUCK_ATTEMPTS)} then 1 end`),
    })
    .from(pendingFileDeletion);
  const [overdue] = await systemActions.db
    .select({ total: count() })
    .from(attachment)
    .where(
      and(isNull(attachment.channelId), lt(attachment.createdAt, sql`now() - interval '24 hours'`)),
    );
  return {
    queuedFiles: queued?.total ?? 0,
    stuckFiles: queued?.stuck ?? 0,
    overduePendingUploads: overdue?.total ?? 0,
  };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Every breach, and every reading that couldn't be taken, in words. Empty when all is well. */
export async function checkQuotas(sources: QuotaSources, now = new Date()): Promise<string[]> {
  const problems: string[] = [];
  const read = async <T>(what: string, reading: (() => Promise<T>) | string, fallback: T) => {
    if (typeof reading === 'string') {
      problems.push(`Couldn't read ${what}: ${reading}`);
      return fallback;
    }
    try {
      return await reading();
    } catch (error) {
      problems.push(`Couldn't read ${what}: ${message(error)}`);
      return fallback;
    }
  };
  const { storage, neon } = sources;
  const noNeon = 'NEON_API_KEY and NEON_PROJECT_ID aren’t set';

  const [r2StorageBytes, usage, backlog, latestScheduledSnapshotAt] = await Promise.all([
    read('R2 storage', storage ? () => storage.totalBytes() : 'object storage isn’t set up', 0),
    read('Neon usage', neon ? () => neon.reader.usage() : noNeon, {
      storageBytes: 0,
      computeSeconds: 0,
    }),
    read('the sweepers’ backlog', () => readBacklog(sources), {
      queuedFiles: 0,
      stuckFiles: 0,
      overduePendingUploads: 0,
    }),
    // Checked only once the backup schedule is on (go-live).
    neon?.backupSchedule
      ? read('Neon snapshots', () => neon.reader.latestScheduledSnapshot(), undefined)
      : undefined,
  ]);

  const readings: QuotaReadings = {
    r2StorageBytes,
    neonStorageBytes: usage.storageBytes,
    neonComputeSeconds: usage.computeSeconds,
    ...backlog,
    latestScheduledSnapshotAt,
  };
  return [...problems, ...quotaBreaches(readings, now)];
}
