// Hedera mirror node REST reads: timeout per call, bounded retries with jittered backoff, 404 as null.

export interface MirrorClient {
  /** GET `path` (e.g. `/api/v1/accounts/0.0.5`); null on 404. */
  getJson(path: string): Promise<unknown>;
}

export interface MirrorOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const DEFAULTS = { timeoutMs: 8_000, retries: 3, backoffMs: 400 };

export function createMirrorClient(baseUrl: string, o: MirrorOptions = {}): MirrorClient {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = o.random ?? Math.random;
  const retries = o.retries ?? DEFAULTS.retries;
  return {
    async getJson(path) {
      let lastError: unknown;
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (attempt > 0) await sleep(DEFAULTS.backoffMs * 2 ** (attempt - 1) * (1 + random()));
        try {
          const res = await doFetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(o.timeoutMs ?? DEFAULTS.timeoutMs) });
          if (res.status === 404) return null;
          if (res.ok) return await res.json();
          lastError = new Error(`mirror: GET ${path} answered ${res.status}`);
          if (res.status < 500 && res.status !== 429) break; // a client error will not fix itself
        } catch (error) {
          lastError = error;
        }
      }
      throw new Error(`mirror: GET ${path} failed after ${retries + 1} attempts: ${String(lastError)}`);
    },
  };
}
