// How often startSweepers touches the database (#134). Neon's Free plan suspends a compute
// after 5 minutes with no queries, so a sweep near that cadence keeps prod awake all day.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemActions } from './index';
import { SWEEP_EVERY_MS, startSweepers } from './sweepers';

const MINUTE = 60 * 1000;

function countingSystemActions() {
  const execute = vi.fn(async () => ({ rowCount: 0 }));
  const systemActions = { db: { execute }, close: async () => {} } as unknown as SystemActions;
  return { systemActions, execute };
}

describe('startSweepers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sweeps once at start, then not again for 24 hours', async () => {
    const { systemActions, execute } = countingSystemActions();
    const sweepers = startSweepers({ systemActions, storage: undefined, reportError: vi.fn() });

    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS - MINUTE);
    expect(execute).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(execute).toHaveBeenCalledTimes(2);
    sweepers.stop();
  });

  it('leaves the database alone for far longer than Neon takes to suspend', () => {
    expect(SWEEP_EVERY_MS).toBeGreaterThanOrEqual(6 * 60 * MINUTE);
  });

  it('reports a failed sweep and tries again next time', async () => {
    const { systemActions, execute } = countingSystemActions();
    execute.mockRejectedValueOnce(new Error('connection refused'));
    const reportError = vi.fn();
    const sweepers = startSweepers({ systemActions, storage: undefined, reportError });

    await vi.advanceTimersByTimeAsync(0);
    expect(reportError).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenCalledTimes(1);
    sweepers.stop();
  });
});
