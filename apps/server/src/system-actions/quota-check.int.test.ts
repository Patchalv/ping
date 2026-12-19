// The quota check's readings as ping_system against this worker's database. Other tests'
// rows share the database, so the backlog is checked by how much it grows.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createStaffMember, insertAttachment, testUrls } from '../db/test-support';
import type { NeonReader } from '../lib/monitoring/neon';
import { createSystemActions, type SystemActions } from './index';
import { checkQuotas, readBacklog } from './quota-check';

let systemActions: SystemActions;
beforeAll(() => {
  systemActions = createSystemActions(testUrls().system);
});
afterAll(async () => {
  await systemActions.close();
});

const NOW = new Date('2026-12-18T03:00:00Z');

const reader = (overrides: Partial<NeonReader> = {}): NeonReader => ({
  usage: async () => ({ storageBytes: 50e6, computeSeconds: 3600 }),
  latestScheduledSnapshot: async () => new Date('2026-12-18T02:00:00Z'),
  ...overrides,
});
const storage = { totalBytes: async () => 1e9 };

describe('readBacklog', () => {
  it('counts queued files, stuck ones and overdue pending Attachments', async () => {
    const before = await readBacklog({ systemActions });
    const stuckKey = randomUUID();
    const uploader = await createStaffMember();
    const overdue = await insertAttachment({ uploaderId: uploader.id });
    await asOwner(async (query) => {
      await query('insert into pending_file_deletion (object_key) values ($1)', [randomUUID()]);
      await query('insert into pending_file_deletion (object_key, attempts) values ($1, 5)', [
        stuckKey,
      ]);
      await query(`update attachment set created_at = now() - interval '25 hours' where id = $1`, [
        overdue.id,
      ]);
    });
    try {
      const after = await readBacklog({ systemActions });
      expect(after.queuedFiles - before.queuedFiles).toBe(2);
      expect(after.stuckFiles - before.stuckFiles).toBe(1);
      expect(after.overduePendingUploads - before.overduePendingUploads).toBe(1);
    } finally {
      // A stuck row left behind would fail every later quota check in this database.
      await asOwner(async (query) => {
        await query('delete from pending_file_deletion where object_key = $1', [stuckKey]);
        await query('delete from attachment where id = $1', [overdue.id]);
      });
    }
  });
});

describe('checkQuotas', () => {
  it('passes when every reading is under its threshold', async () => {
    expect(
      await checkQuotas(
        { systemActions, storage, neon: { reader: reader(), backupSchedule: true } },
        NOW,
      ),
    ).toEqual([]);
  });

  it('fails when a reading can’t be taken, rather than pass on missing data', async () => {
    const failing = reader({
      usage: async () => {
        throw new Error('The Neon API answered 401 for the project');
      },
    });
    expect(
      await checkQuotas(
        { systemActions, storage, neon: { reader: failing, backupSchedule: false } },
        NOW,
      ),
    ).toEqual(["Couldn't read Neon usage: The Neon API answered 401 for the project"]);
    expect(await checkQuotas({ systemActions, storage: undefined, neon: undefined }, NOW)).toEqual([
      "Couldn't read R2 storage: object storage isn’t set up",
      "Couldn't read Neon usage: NEON_API_KEY and NEON_PROJECT_ID aren’t set",
    ]);
  });

  it('checks the latest scheduled snapshot only once the backup schedule is on', async () => {
    const stale = reader({ latestScheduledSnapshot: async () => new Date('2026-12-16T02:00:00Z') });
    expect(
      await checkQuotas(
        { systemActions, storage, neon: { reader: stale, backupSchedule: false } },
        NOW,
      ),
    ).toEqual([]);
    expect(
      await checkQuotas(
        { systemActions, storage, neon: { reader: stale, backupSchedule: true } },
        NOW,
      ),
    ).toEqual([expect.stringContaining('49 hours old')]);
  });
});
