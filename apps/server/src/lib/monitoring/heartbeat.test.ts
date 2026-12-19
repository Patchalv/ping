import { describe, expect, it, vi } from 'vitest';
import { createHeartbeat } from './heartbeat';

const URL_ = 'https://uptime.betterstack.com/api/v1/heartbeat/abc123';

function recordingFetch(status = 200) {
  return vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status }),
  );
}

describe('createHeartbeat', () => {
  it('requests the URL on success', async () => {
    const fetch = recordingFetch();
    await createHeartbeat(URL_, { fetch, reportError: vi.fn() }).succeed();
    expect(fetch).toHaveBeenCalledWith(URL_, expect.objectContaining({ method: 'GET' }));
  });

  it('reports a failure as exit code 1, with the reasons as the body', async () => {
    const fetch = recordingFetch();
    await createHeartbeat(URL_, { fetch, reportError: vi.fn() }).fail('R2 storage is at 9 GB');
    expect(fetch).toHaveBeenCalledWith(
      `${URL_}/1`,
      expect.objectContaining({ method: 'POST', body: 'R2 storage is at 9 GB' }),
    );
  });

  it('sends nothing without a URL, as on staging', async () => {
    const fetch = recordingFetch();
    const heartbeat = createHeartbeat(undefined, { fetch, reportError: vi.fn() });
    await heartbeat.succeed();
    await heartbeat.fail('anything');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never throws: an unreachable or refusing Better Stack goes to reportError', async () => {
    const reportError = vi.fn();
    const unreachable = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(
      createHeartbeat(URL_, { fetch: unreachable, reportError }).succeed(),
    ).resolves.toBeUndefined();
    await createHeartbeat(URL_, { fetch: recordingFetch(500), reportError }).succeed();
    expect(reportError).toHaveBeenCalledTimes(2);
  });
});
