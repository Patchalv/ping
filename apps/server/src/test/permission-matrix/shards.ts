// Vitest runs test files in parallel but the tests inside one file in sequence, so the
// matrix is split across MATRIX_SHARDS files (matrix-shard-<n>.int.test.ts), one per
// shard. Rows go to shards round-robin, which keeps the shards the same size wherever
// new rows are added. `shards.test.ts` checks that every row runs exactly once and that
// every shard has its file.
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createTestApp, type TestApp } from '../test-app';
import { MATRIX, type MatrixRow } from './matrix';
import { runRow } from './run-row';

export const MATRIX_SHARDS = 6;

/** The rows of shard `shard` (1 to MATRIX_SHARDS). */
export function matrixShard(shard: number, rows: readonly MatrixRow[] = MATRIX): MatrixRow[] {
  return rows.filter((_, index) => index % MATRIX_SHARDS === shard - 1);
}

/** Runs one shard of the matrix through the real app. */
export function describeMatrixShard(shard: number): void {
  const rows = matrixShard(shard);
  describe.runIf(rows.length > 0)(`permission matrix (shard ${shard} of ${MATRIX_SHARDS})`, () => {
    let testApp: TestApp;
    beforeAll(() => {
      testApp = createTestApp();
    });
    afterAll(async () => {
      await testApp.close();
    });

    it.each(
      rows.map(
        (row) => [`${row.route} · ${row.actor} · ${row.channel} · ${row.action}`, row] as const,
      ),
    )('%s', async (_name, row) => {
      await runRow(testApp, row);
    });
  });
}
