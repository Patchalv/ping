// What the quota check reads from the Neon API (platform.md › Monitoring): the project's
// storage and compute this billing period, and prod's latest scheduled snapshot. Responses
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
  project: z.object({
    synthetic_storage_size: z.number(),
    compute_time_seconds: z.number(),
  }),
});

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
      return {
        storageBytes: project.synthetic_storage_size,
        computeSeconds: project.compute_time_seconds,
      };
    },
    async latestScheduledSnapshot() {
      const { snapshots } = snapshotsResponse.parse(await get('/snapshots'));
      // Backup schedules run on root branches only, so in Ping's project every scheduled
      // snapshot is prod's: staging is a child branch.
      const times = snapshots
        .filter((snapshot) => !snapshot.manual)
        .map((snapshot) => new Date(snapshot.created_at).getTime());
      return times.length ? new Date(Math.max(...times)) : null;
    },
  };
}
