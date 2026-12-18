// The daily housekeeping run: the sweepers (sweepers.ts), each with its Better Stack
// heartbeat, then the quota check (platform.md › Monitoring), in the server process once
// at start and then once a day, all in one go. Running more often, or at other times,
// would keep Neon awake (platform.md › Let Neon sleep).
import type { Heartbeat } from '../lib/monitoring/heartbeat';
import type { Storage } from '../lib/storage/storage';
import type { SystemActions } from './index';
import { checkQuotas, type QuotaSources } from './quota-check';
import { sweepAuditEvents, sweepFiles, sweepPendingUploads } from './sweepers';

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
  const sweeper = (name: string, sweep: () => Promise<unknown>, heartbeat: Heartbeat) => ({
    name,
    run: async () => {
      await sweep();
      await heartbeat.succeed();
    },
  });
  const jobs: DailyJob[] = [
    sweeper(
      'pending-upload-sweeper',
      () => sweepPendingUploads({ systemActions }),
      heartbeats.pendingUploadSweep,
    ),
  ];
  if (storage) {
    jobs.push(
      sweeper(
        'file-deletion-sweeper',
        () => sweepFiles({ systemActions, storage }),
        heartbeats.fileSweep,
      ),
    );
  }
  jobs.push(
    sweeper(
      'audit-event-retention-sweeper',
      () => sweepAuditEvents({ systemActions }),
      heartbeats.auditRetentionSweep,
    ),
  );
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
export const RUN_EVERY_MS = 24 * 60 * 60 * 1000;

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
  const timer = setInterval(() => void runAll(), RUN_EVERY_MS);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
