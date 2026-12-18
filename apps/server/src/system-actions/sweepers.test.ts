// How often the daily jobs touch the database (#134), and that one failing job never stops
// the others. Neon's Free plan suspends a compute after 5 minutes with no queries, so a
// sweep near that cadence keeps prod awake all day.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DailyJob, SWEEP_EVERY_MS, startDailyJobs } from './sweepers';

const MINUTE = 60 * 1000;

const job = (name: string, run: () => Promise<void> = async () => {}) =>
  ({
    name,
    run: vi.fn(run),
  }) satisfies DailyJob;

describe('startDailyJobs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs every job once at start, then not again for 24 hours', async () => {
    const jobs = [job('a'), job('b')];
    const daily = startDailyJobs(jobs, vi.fn());

    await vi.advanceTimersByTimeAsync(0);
    for (const { run } of jobs) expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS - MINUTE);
    for (const { run } of jobs) expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(MINUTE);
    for (const { run } of jobs) expect(run).toHaveBeenCalledTimes(2);
    daily.stop();
  });

  it('leaves the database alone for far longer than Neon takes to suspend', () => {
    expect(SWEEP_EVERY_MS).toBeGreaterThanOrEqual(6 * 60 * MINUTE);
  });

  it('reports a failed job by name, still runs the rest, and tries again next time', async () => {
    const failing = job('pending-upload-sweeper', async () => {
      throw new Error('connection refused');
    });
    const next = job('file-deletion-sweeper');
    const reportError = vi.fn();
    const daily = startDailyJobs([failing, next], reportError);

    await vi.advanceTimersByTimeAsync(0);
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), 'pending-upload-sweeper');
    expect(next.run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS);
    expect(failing.run).toHaveBeenCalledTimes(2);
    daily.stop();
  });

  it('runs the jobs one after another, in order', async () => {
    const order: string[] = [];
    const slow = job('slow', async () => {
      await new Promise((resolve) => setTimeout(resolve, MINUTE));
      order.push('slow');
    });
    const fast = job('fast', async () => {
      order.push('fast');
    });
    const daily = startDailyJobs([slow, fast], vi.fn());
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(order).toEqual(['slow', 'fast']);
    daily.stop();
  });
});
