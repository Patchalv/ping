// What the quota check reads from the Neon API (platform.md › Monitoring): the project's
// compute this billing period, its storage as the sum of its branches' sizes, and prod's
// latest scheduled snapshot. The project's synthetic_storage_size reads 0 on the Free plan
// (checked 2026-12-19), so it isn't used. Responses
// are parsed with zod, so a change in Neon's API fails the check loudly instead of reading
// as zero.
import { z } from 'zod';

const NEON_API = 'https://console.neon.tech/api/v2';

/** How long one Neon API request may take. */
const REQUEST_TIMEOUT_MS = 15_000;

export type NeonSettings = {
  /** NEON_API_KEY: a runtime secret, prod only. */
  apiKey: string;
  /** NEON_PROJECT_ID: prod's Neon project. */
  projectId: string;
  /**
   * NEON_BACKUP_SCHEDULE=on once prod's backup schedule is set up at go-live: only then
   * does the quota check look at snapshot age (platform.md › Backups).
   */
  backupSchedule: boolean;
};

const projectResponse = z.object({
  project: z.object({ compute_time_seconds: z.number() }),
});

const branchesResponse = z.object({
  // A branch Neon hasn't measured yet has no logical_size.
  branches: z.array(z.object({ logical_size: z.number().optional() })),
  pagination: z.object({ next: z.string().optional() }).optional(),
});

/** More pages than a project can have: stops a cursor that never ends. */
const MAX_BRANCH_PAGES = 20;

const snapshotsResponse = z.object({
  snapshots: z.array(
    z.object({ created_at: z.iso.datetime({ offset: true }), manual: z.boolean() }),
  ),
});

type NeonUsage = { storageBytes: number; computeSeconds: number };

export type NeonReader = {
  usage(): Promise<NeonUsage>;
  /** When the newest scheduled (not manual) snapshot was taken, or null when there's none. */
  latestScheduledSnapshot(): Promise<Date | null>;
};

export function createNeonReader(
  settings: Pick<NeonSettings, 'apiKey' | 'projectId'>,
  fetchFn: typeof fetch = fetch,
): NeonReader {
  const get = async (path: string): Promise<unknown> => {
    const response = await fetchFn(
      `${NEON_API}/projects/${encodeURIComponent(settings.projectId)}${path}`,
      {
        headers: { Accept: 'application/json', Authorization: `Bearer ${settings.apiKey}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`The Neon API answered ${response.status} for ${path || 'the project'}`);
    }
    return response.json();
  };

  return {
    async usage() {
      const { project } = projectResponse.parse(await get(''));
      // Each branch's whole size, so a child branch's shared data counts twice: a reading
      // on the high side of what Neon bills, which suits an early warning.
      let storageBytes = 0;
      let cursor: string | undefined;
      for (let page = 0; page < MAX_BRANCH_PAGES; page += 1) {
        const { branches, pagination } = branchesResponse.parse(
          await get(cursor ? `/branches?cursor=${encodeURIComponent(cursor)}` : '/branches'),
        );
        for (const branch of branches) storageBytes += branch.logical_size ?? 0;
        cursor = pagination?.next;
        if (!cursor) break;
      }
      return { storageBytes, computeSeconds: project.compute_time_seconds };
    },
    async latestScheduledSnapshot() {
      const { snapshots } = snapshotsResponse.parse(await get('/snapshots'));
      // Not filtered by branch: backup schedules run only on root branches, and a restore
      // gives `production` a new branch ID.
      const times = snapshots
        .filter((snapshot) => !snapshot.manual)
        .map((snapshot) => new Date(snapshot.created_at).getTime());
      return times.length ? new Date(Math.max(...times)) : null;
    },
  };
}
