// The nightly quota check's thresholds (platform.md › Monitoring): 80% of each free tier,
// the sweepers' backlogs, and the age of prod's latest scheduled snapshot.
import { describe, expect, it } from 'vitest';
import {
  BACKLOG_LIMIT,
  FREE_TIER,
  type QuotaReadings,
  quotaBreaches,
  SNAPSHOT_MAX_AGE_HOURS,
} from './quota';

const NOW = new Date('2026-12-18T03:00:00Z');
const HOUR = 60 * 60 * 1000;

const quiet: QuotaReadings = {
  r2StorageBytes: 0,
  neonStorageBytes: 0,
  neonComputeSeconds: 0,
  queuedFiles: 0,
  stuckFiles: 0,
  overduePendingUploads: 0,
};

describe('quotaBreaches', () => {
  it('passes a quiet month', () => {
    expect(quotaBreaches(quiet, NOW)).toEqual([]);
  });

  it('passes at exactly 80% of every free tier, and fails just past it', () => {
    const atEighty: QuotaReadings = {
      ...quiet,
      r2StorageBytes: FREE_TIER.r2StorageBytes * 0.8,
      neonStorageBytes: FREE_TIER.neonStorageBytes * 0.8,
      neonComputeSeconds: FREE_TIER.neonComputeSeconds * 0.8,
    };
    expect(quotaBreaches(atEighty, NOW)).toEqual([]);

    expect(
      quotaBreaches({ ...atEighty, r2StorageBytes: atEighty.r2StorageBytes + 1 }, NOW),
    ).toEqual([expect.stringContaining('R2 storage')]);
    expect(
      quotaBreaches({ ...atEighty, neonStorageBytes: atEighty.neonStorageBytes + 1 }, NOW),
    ).toEqual([expect.stringContaining('Neon storage')]);
    expect(
      quotaBreaches({ ...atEighty, neonComputeSeconds: atEighty.neonComputeSeconds + 1 }, NOW),
    ).toEqual([expect.stringContaining('Neon compute')]);
  });

  it('counts Neon compute in CU-hours: 80 of the free 100', () => {
    expect(FREE_TIER.neonComputeSeconds).toBe(100 * 60 * 60);
    expect(quotaBreaches({ ...quiet, neonComputeSeconds: 81 * 60 * 60 }, NOW)).toEqual([
      'Neon compute is at 81.0 of 100 CU-hours (81%)',
    ]);
  });

  it('fails when either sweeper falls behind', () => {
    expect(quotaBreaches({ ...quiet, queuedFiles: BACKLOG_LIMIT }, NOW)).toEqual([]);
    expect(quotaBreaches({ ...quiet, queuedFiles: BACKLOG_LIMIT + 1 }, NOW)).toEqual([
      expect.stringContaining('files are waiting'),
    ]);
    expect(quotaBreaches({ ...quiet, overduePendingUploads: BACKLOG_LIMIT + 1 }, NOW)).toEqual([
      expect.stringContaining('pending Attachments'),
    ]);
  });

  it('fails when a queued file keeps failing to delete', () => {
    expect(quotaBreaches({ ...quiet, stuckFiles: 1 }, NOW)).toEqual([
      expect.stringContaining('1 queued file has failed'),
    ]);
  });

  it('skips the snapshot age until the backup schedule is on', () => {
    expect(quotaBreaches({ ...quiet, latestScheduledSnapshotAt: undefined }, NOW)).toEqual([]);
  });

  it('fails when the latest scheduled snapshot is more than 26 hours old, or missing', () => {
    const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR);
    expect(
      quotaBreaches({ ...quiet, latestScheduledSnapshotAt: at(SNAPSHOT_MAX_AGE_HOURS) }, NOW),
    ).toEqual([]);
    expect(
      quotaBreaches({ ...quiet, latestScheduledSnapshotAt: at(SNAPSHOT_MAX_AGE_HOURS + 1) }, NOW),
    ).toEqual([expect.stringContaining('27 hours old')]);
    expect(quotaBreaches({ ...quiet, latestScheduledSnapshotAt: null }, NOW)).toEqual([
      expect.stringContaining('no scheduled snapshot'),
    ]);
  });

  it('lists every breach, not just the first', () => {
    expect(
      quotaBreaches(
        {
          ...quiet,
          r2StorageBytes: FREE_TIER.r2StorageBytes,
          queuedFiles: BACKLOG_LIMIT + 1,
          latestScheduledSnapshotAt: null,
        },
        NOW,
      ),
    ).toHaveLength(3);
  });
});
