/**
 * The one door to Open-Meteo's forecast API.
 *
 * It refuses more than about eight simultaneous requests from one address with
 * "Too many concurrent requests", well before its per-minute budget matters.
 * Each view keeps its own worker pool, several can be on screen at once, and
 * each resort needs more than one request, so the limit has to live here.
 *
 * The timeout applies once a request has its turn, not while it queues.
 */

import { fetchWithRetry, type FetchWithRetryOptions } from '@/lib/fetchWithRetry';

/** Half the observed limit: other tabs and people may share the address. */
export const MAX_CONCURRENT = 4;

let active = 0;
const waiting: Array<() => void> = [];

function takeTurn(signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(aborted());
  if (active < MAX_CONCURRENT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const start = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(); // The finished request's place passes straight to this one.
    };
    const onAbort = () => {
      waiting.splice(waiting.indexOf(start), 1);
      reject(aborted());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    waiting.push(start);
  });
}

function endTurn() {
  const next = waiting.shift();
  if (next) next();
  else active--;
}

function aborted(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

export async function openMeteoFetch(
  url: string,
  options: FetchWithRetryOptions = {}
): Promise<Response> {
  await takeTurn(options.signal);
  try {
    return await fetchWithRetry(url, options);
  } finally {
    endTurn();
  }
}
