// Better Stack heartbeats (platform.md › Monitoring). A job requests its heartbeat URL after
// a successful run; Better Stack alerts when a ping is late. A failure is reported at once
// with Better Stack's exit-code form: a POST to the URL with `/1` added, with the reasons as
// the body.
//
// A heartbeat never throws: monitoring failing must not fail the job it watches. Its own
// errors go to reportError.

/** How long one ping may take. */
const PING_TIMEOUT_MS = 10_000;

/** How much failure output one ping sends. */
const OUTPUT_MAX = 10_000;

export type Heartbeat = {
  succeed(): Promise<void>;
  fail(output: string): Promise<void>;
};

/** A heartbeat for `url`, or one that sends nothing when there's no URL (staging, local). */
export function createHeartbeat(
  url: string | undefined,
  deps: { reportError: (error: unknown) => void; fetch?: typeof fetch },
): Heartbeat {
  const send = async (target: string, init: RequestInit) => {
    try {
      const response = await (deps.fetch ?? fetch)(target, {
        ...init,
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Heartbeat answered ${response.status}`);
      }
    } catch (error) {
      deps.reportError(error);
    }
  };
  return {
    async succeed() {
      if (url) await send(url, { method: 'GET' });
    },
    async fail(output) {
      if (!url) return;
      await send(`${url.replace(/\/+$/, '')}/1`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: output.slice(0, OUTPUT_MAX),
      });
    },
  };
}
