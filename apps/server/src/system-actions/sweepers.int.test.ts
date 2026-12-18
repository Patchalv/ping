// The housekeeping sweepers (data-model.md › Housekeeping) and their heartbeats, as
// ping_system against this worker's database, with a fake object store. Other tests' rows
// share the database, so each case checks only its own rows.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asOwner, createStaffMember, insertAttachment, testUrls } from '../db/test-support';
import type { Heartbeat } from '../lib/monitoring/heartbeat';
import type { Storage } from '../lib/storage/storage';
import { housekeepingJobs } from './daily-jobs';
import { createSystemActions, type SystemActions } from './index';
import { sweepAuditEvents, sweepFiles, sweepPendingUploads } from './sweepers';

let systemActions: SystemActions;
beforeAll(() => {
  systemActions = createSystemActions(testUrls().system);
});
afterAll(async () => {
  await systemActions.close();
});

/** A store that records deletes, and fails for the keys in `failing`. */
function fakeStorage(failing: ReadonlySet<string> = new Set()) {
  const deleted: string[] = [];
  const storage: Pick<Storage, 'delete'> = {
    async delete(objectKey) {
      if (failing.has(objectKey)) throw new Error('R2 timed out');
      deleted.push(objectKey);
    },
  };
  return { storage, deleted };
}

const queue = (objectKey: string) =>
  asOwner((query) =>
    query('insert into pending_file_deletion (object_key) values ($1)', [objectKey]),
  );

const queueRow = (objectKey: string) =>
  asOwner(async (query) => {
    const result = await query<{ attempts: number; last_error: string | null }>(
      'select attempts, last_error from pending_file_deletion where object_key = $1',
      [objectKey],
    );
    return result.rows[0];
  });

describe('sweepFiles', () => {
  it('deletes each queued file, then its row', async () => {
    const keys = [randomUUID(), randomUUID()];
    for (const key of keys) await queue(key);
    const { storage, deleted } = fakeStorage();
    await sweepFiles({ systemActions, storage }, { limit: 10_000 });
    expect(deleted).toEqual(expect.arrayContaining(keys));
    for (const key of keys) expect(await queueRow(key)).toBeUndefined();
  });

  it('keeps a file that fails, counting the attempt and its error, until a sweep deletes it', async () => {
    const key = randomUUID();
    await queue(key);
    const failing = fakeStorage(new Set([key]));
    await sweepFiles({ systemActions, storage: failing.storage }, { limit: 10_000 });
    expect(await queueRow(key)).toEqual({ attempts: 1, last_error: 'R2 timed out' });
    await sweepFiles({ systemActions, storage: failing.storage }, { limit: 10_000 });
    expect(await queueRow(key)).toEqual({ attempts: 2, last_error: 'R2 timed out' });

    const working = fakeStorage();
    await sweepFiles({ systemActions, storage: working.storage }, { limit: 10_000 });
    expect(working.deleted).toContain(key);
    expect(await queueRow(key)).toBeUndefined();
  });
});

describe('sweepPendingUploads', () => {
  it('deletes pending Attachments older than 24 hours and queues their files', async () => {
    const uploader = await createStaffMember();
    const old = await insertAttachment({ uploaderId: uploader.id });
    const recent = await insertAttachment({ uploaderId: uploader.id });
    await asOwner((query) =>
      query(`update attachment set created_at = now() - interval '25 hours' where id = $1`, [
        old.id,
      ]),
    );

    await sweepPendingUploads({ systemActions });

    const left = await asOwner(async (query) =>
      (
        await query<{ id: string }>('select id from attachment where id = any($1)', [
          [old.id, recent.id],
        ])
      ).rows.map((r) => r.id),
    );
    expect(left).toEqual([recent.id]);
    expect(await queueRow(old.objectKey)).toEqual({ attempts: 0, last_error: null });
    expect(await queueRow(recent.objectKey)).toBeUndefined();
  });
});

describe('sweepAuditEvents', () => {
  it('deletes audit_event rows older than a year and keeps the rest', async () => {
    const ids = await asOwner(async (query) => {
      const insert = async (age: string) =>
        (
          await query<{ id: string }>(
            `insert into audit_event (kind, created_at) values ('staff_invited', now() - $1::interval) returning id`,
            [age],
          )
        ).rows[0]?.id;
      return { old: await insert('366 days'), recent: await insert('364 days') };
    });

    await sweepAuditEvents({ systemActions });

    const left = await asOwner(async (query) =>
      (
        await query<{ id: string }>('select id from audit_event where id = any($1)', [
          [ids.old, ids.recent],
        ])
      ).rows.map((r) => r.id),
    );
    expect(left).toEqual([ids.recent]);
  });
});

function recordingHeartbeat() {
  return {
    succeed: vi.fn(async () => {}),
    fail: vi.fn(async (_output: string) => {}),
  } satisfies Heartbeat;
}

describe('housekeepingJobs', () => {
  const storage = { ...fakeStorage().storage, totalBytes: async () => 1000 };

  it('pings each sweeper’s heartbeat after a successful run', async () => {
    const heartbeats = {
      pendingUploadSweep: recordingHeartbeat(),
      fileSweep: recordingHeartbeat(),
      auditRetentionSweep: recordingHeartbeat(),
    };
    const jobs = housekeepingJobs({ systemActions, storage, heartbeats });
    expect(jobs.map((job) => job.name)).toEqual([
      'pending-upload-sweeper',
      'file-deletion-sweeper',
      'audit-event-retention-sweeper',
    ]);
    for (const job of jobs) await job.run();
    for (const heartbeat of Object.values(heartbeats)) {
      expect(heartbeat.succeed).toHaveBeenCalledTimes(1);
      expect(heartbeat.fail).not.toHaveBeenCalled();
    }
  });

  it('sends no heartbeat when a sweep fails, so Better Stack alerts when the ping is late', async () => {
    const broken = createSystemActions(testUrls().system);
    await broken.close();
    const heartbeats = {
      pendingUploadSweep: recordingHeartbeat(),
      fileSweep: recordingHeartbeat(),
      auditRetentionSweep: recordingHeartbeat(),
    };
    for (const job of housekeepingJobs({ systemActions: broken, storage, heartbeats })) {
      await expect(job.run()).rejects.toThrow();
    }
    for (const heartbeat of Object.values(heartbeats)) {
      expect(heartbeat.succeed).not.toHaveBeenCalled();
    }
  });

  it('skips the file sweeper without storage, and the quota check without its heartbeat', () => {
    const heartbeat = recordingHeartbeat();
    const jobs = housekeepingJobs({
      systemActions,
      storage: undefined,
      heartbeats: {
        pendingUploadSweep: heartbeat,
        fileSweep: heartbeat,
        auditRetentionSweep: heartbeat,
      },
    });
    expect(jobs.map((job) => job.name)).toEqual([
      'pending-upload-sweeper',
      'audit-event-retention-sweeper',
    ]);
  });

  it('fails the quota check’s heartbeat with every breach, and passes it when all is well', async () => {
    const quotaJob = (neonStorageBytes: number) => {
      const heartbeat = recordingHeartbeat();
      const none = recordingHeartbeat();
      const [job] = housekeepingJobs({
        systemActions,
        storage,
        heartbeats: { pendingUploadSweep: none, fileSweep: none, auditRetentionSweep: none },
        quotaCheck: {
          heartbeat,
          neon: {
            backupSchedule: false,
            reader: {
              usage: async () => ({ storageBytes: neonStorageBytes, computeSeconds: 0 }),
              latestScheduledSnapshot: async () => null,
            },
          },
        },
      }).filter((candidate) => candidate.name === 'quota-check');
      return { job, heartbeat };
    };

    const quiet = quotaJob(1000);
    await quiet.job?.run();
    expect(quiet.heartbeat.succeed).toHaveBeenCalledTimes(1);
    expect(quiet.heartbeat.fail).not.toHaveBeenCalled();

    const full = quotaJob(0.9e9);
    await full.job?.run();
    expect(full.heartbeat.succeed).not.toHaveBeenCalled();
    expect(full.heartbeat.fail).toHaveBeenCalledWith(expect.stringContaining('Neon storage'));
  });
});
