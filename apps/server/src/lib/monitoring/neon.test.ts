// The Neon API reader against canned responses in the shapes Neon documents
// (get-project and list-snapshots, checked 2026-12-18).
import { describe, expect, it, vi } from 'vitest';
import { createNeonReader } from './neon';

const settings = { apiKey: 'neon-key', projectId: 'calm-river-123' };

function answering(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status }),
  );
}

describe('createNeonReader', () => {
  it('reads the project’s storage and compute, with the API key', async () => {
    const fetch = answering({
      project: {
        id: 'calm-river-123',
        synthetic_storage_size: 52_428_800,
        compute_time_seconds: 7200,
      },
    });
    expect(await createNeonReader(settings, fetch).usage()).toEqual({
      storageBytes: 52_428_800,
      computeSeconds: 7200,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://console.neon.tech/api/v2/projects/calm-river-123');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer neon-key');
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
    await expect(createNeonReader(settings, answering({ project: {} })).usage()).rejects.toThrow();
  });
});
