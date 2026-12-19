// The Neon API reader against canned responses in the shapes Neon documents
// (get-project, list-branches and list-snapshots, checked 2026-12-19 against Ping's own
// project: on the Free plan synthetic_storage_size reads 0, so storage comes from the
// branches).
import { describe, expect, it, vi } from 'vitest';
import { createNeonReader } from './neon';

const settings = { apiKey: 'neon-key', projectId: 'calm-river-123' };

function answering(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status }),
  );
}

/** Answers each path with its own body, as Neon does for the project and its branches. */
function routing(bodies: Record<string, unknown>) {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input));
    const key = `${pathname}${searchParams.size ? `?${searchParams}` : ''}`;
    return key in bodies
      ? Response.json(bodies[key])
      : Response.json({ message: 'not found' }, { status: 404 });
  });
}

const PROJECT = '/api/v2/projects/calm-river-123';

describe('createNeonReader', () => {
  it('reads compute from the project and storage from every branch, with the API key', async () => {
    const fetch = routing({
      [PROJECT]: {
        project: { id: 'calm-river-123', synthetic_storage_size: 0, compute_time_seconds: 7200 },
      },
      [`${PROJECT}/branches`]: {
        branches: [
          { id: 'br-green-snow-1', name: 'production', logical_size: 35_168_256 },
          { id: 'br-frosty-mode-2', name: 'staging', logical_size: 34_463_744 },
        ],
        pagination: { sort_by: 'updated_at', sort_order: 'DESC' },
      },
    });
    expect(await createNeonReader(settings, fetch).usage()).toEqual({
      storageBytes: 35_168_256 + 34_463_744,
      computeSeconds: 7200,
    });
    for (const [, init] of fetch.mock.calls) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer neon-key');
    }
  });

  it('follows the branch list across pages, and counts a branch without a size yet as 0', async () => {
    const fetch = routing({
      [PROJECT]: { project: { synthetic_storage_size: 0, compute_time_seconds: 0 } },
      [`${PROJECT}/branches`]: {
        branches: [{ id: 'br-a', logical_size: 100 }],
        pagination: { next: 'page-2' },
      },
      [`${PROJECT}/branches?cursor=page-2`]: {
        branches: [{ id: 'br-b', logical_size: 50 }, { id: 'br-new' }],
        pagination: {},
      },
    });
    expect((await createNeonReader(settings, fetch).usage()).storageBytes).toBe(150);
  });

  it('takes the newest scheduled snapshot, ignoring manual ones', async () => {
    const fetch = answering({
      snapshots: [
        { id: 'a', created_at: '2026-12-16T02:00:00Z', manual: false },
        { id: 'b', created_at: '2026-12-17T02:00:00Z', manual: false },
        { id: 'c', created_at: '2026-12-18T01:00:00Z', manual: true },
      ],
    });
    expect(await createNeonReader(settings, fetch).latestScheduledSnapshot()).toEqual(
      new Date('2026-12-17T02:00:00Z'),
    );
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://console.neon.tech/api/v2/projects/calm-river-123/snapshots',
    );
  });

  it('answers null when there is no scheduled snapshot', async () => {
    const fetch = answering({
      snapshots: [{ id: 'c', created_at: '2026-12-18T01:00:00Z', manual: true }],
    });
    expect(await createNeonReader(settings, fetch).latestScheduledSnapshot()).toBeNull();
  });

  it('throws on an error status or an unexpected shape, rather than read zero', async () => {
    await expect(createNeonReader(settings, answering({}, 401)).usage()).rejects.toThrow('401');
    await expect(
      createNeonReader(settings, routing({ [PROJECT]: { project: {} } })).usage(),
    ).rejects.toThrow();
  });
});
