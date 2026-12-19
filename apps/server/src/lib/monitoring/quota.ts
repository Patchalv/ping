// The nightly quota check's thresholds (platform.md › Monitoring). Pure, so the rules are
// unit-tested apart from the readings: quota-check.ts in system-actions gathers those.

/**
 * The free tiers Ping must stay inside, checked 2026-12-18: Neon's Free plan gives each
 * project 1 GB of storage and 100 CU-hours a month (neon.com/docs/introduction/plans);
 * Cloudflare R2 gives 10 GB-month of storage. Decimal GB, the smaller reading.
 */
export const FREE_TIER = {
  r2StorageBytes: 10 * 1e9,
  neonStorageBytes: 1e9,
  /** CU-seconds: Neon's compute_time_seconds, so 100 CU-hours. */
  neonComputeSeconds: 100 * 60 * 60,
};

/** The share of a free tier that fails the check. */
const WARN_AT = 0.8;

/** How many queued files, or overdue pending Attachments, mean a sweeper is behind. */
export const BACKLOG_LIMIT = 200;

/** A queued file that has failed this many deletes counts as stuck. */
export const STUCK_ATTEMPTS = 5;

/** Snapshots run daily at 02:00 UTC, so a day plus two hours' slack (platform.md › Backups). */
export const SNAPSHOT_MAX_AGE_HOURS = 26;

export type QuotaReadings = {
  r2StorageBytes: number;
  /** The sum of the Neon project's branch sizes (logical_size). */
  neonStorageBytes: number;
  /** Neon's compute_time_seconds this billing period. */
  neonComputeSeconds: number;
  /** Rows in pending_file_deletion. */
  queuedFiles: number;
  /** Rows in pending_file_deletion with STUCK_ATTEMPTS or more failed deletes. */
  stuckFiles: number;
  /** Pending Attachments the pending-upload sweeper should already have deleted. */
  overduePendingUploads: number;
  /**
   * When prod's latest scheduled snapshot was taken: null when there is none, undefined
   * when not checked because the backup schedule isn't on yet.
   */
  latestScheduledSnapshotAt?: Date | null;
};

const HOUR = 60 * 60 * 1000;

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;
const percent = (used: number, limit: number) => `${Math.round((used / limit) * 100)}%`;

/** Each threshold the readings pass, in words for the heartbeat's failure output. */
export function quotaBreaches(readings: QuotaReadings, now: Date): string[] {
  const breaches: string[] = [];
  const over = (used: number, limit: number) => used > limit * WARN_AT;

  if (over(readings.r2StorageBytes, FREE_TIER.r2StorageBytes)) {
    breaches.push(
      `R2 storage is at ${gb(readings.r2StorageBytes)} of ${gb(FREE_TIER.r2StorageBytes)} (${percent(readings.r2StorageBytes, FREE_TIER.r2StorageBytes)})`,
    );
  }
  if (over(readings.neonStorageBytes, FREE_TIER.neonStorageBytes)) {
    breaches.push(
      `Neon storage is at ${gb(readings.neonStorageBytes)} of ${gb(FREE_TIER.neonStorageBytes)} (${percent(readings.neonStorageBytes, FREE_TIER.neonStorageBytes)})`,
    );
  }
  if (over(readings.neonComputeSeconds, FREE_TIER.neonComputeSeconds)) {
    const hours = (seconds: number) => seconds / (60 * 60);
    breaches.push(
      `Neon compute is at ${hours(readings.neonComputeSeconds).toFixed(1)} of ${hours(FREE_TIER.neonComputeSeconds)} CU-hours (${percent(readings.neonComputeSeconds, FREE_TIER.neonComputeSeconds)})`,
    );
  }
  if (readings.queuedFiles > BACKLOG_LIMIT) {
    breaches.push(
      `${readings.queuedFiles} files are waiting for the file-deletion sweeper (limit ${BACKLOG_LIMIT})`,
    );
  }
  if (readings.stuckFiles > 0) {
    const files =
      readings.stuckFiles === 1 ? '1 queued file has' : `${readings.stuckFiles} queued files have`;
    breaches.push(`${files} failed to delete ${STUCK_ATTEMPTS} or more times`);
  }
  if (readings.overduePendingUploads > BACKLOG_LIMIT) {
    breaches.push(
      `${readings.overduePendingUploads} pending Attachments are older than 24 hours (limit ${BACKLOG_LIMIT})`,
    );
  }
  const snapshot = readings.latestScheduledSnapshotAt;
  if (snapshot === null) {
    breaches.push('Prod has no scheduled snapshot, but the backup schedule is meant to be on');
  } else if (snapshot && now.getTime() - snapshot.getTime() > SNAPSHOT_MAX_AGE_HOURS * HOUR) {
    const age = Math.floor((now.getTime() - snapshot.getTime()) / HOUR);
    breaches.push(
      `Prod's latest scheduled snapshot is ${age} hours old (limit ${SNAPSHOT_MAX_AGE_HOURS})`,
    );
  }
  return breaches;
}
