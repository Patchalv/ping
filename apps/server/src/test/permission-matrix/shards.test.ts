import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATRIX } from './matrix';
import { MATRIX_SHARDS, matrixShard } from './shards';

const shardNumbers = Array.from({ length: MATRIX_SHARDS }, (_, index) => index + 1);

describe('permission matrix shards', () => {
  it('runs every row in exactly one shard', () => {
    const sharded = shardNumbers.flatMap((shard) => matrixShard(shard));
    expect(sharded).toHaveLength(MATRIX.length);
    expect(new Set(sharded)).toEqual(new Set(MATRIX));
  });

  it.each(shardNumbers)('has a test file for shard %i', (shard) => {
    const file = new URL(`./matrix-shard-${shard}.int.test.ts`, import.meta.url);
    expect(existsSync(file), `matrix-shard-${shard}.int.test.ts is missing`).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain(`describeMatrixShard(${shard});`);
  });

  it('has no test file past the last shard', () => {
    const file = new URL(`./matrix-shard-${MATRIX_SHARDS + 1}.int.test.ts`, import.meta.url);
    expect(existsSync(file)).toBe(false);
  });
});
