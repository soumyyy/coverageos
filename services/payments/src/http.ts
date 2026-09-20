import { fetch as undiciFetch, type Dispatcher } from "undici";

export type Fetch = typeof globalThis.fetch;

/** The single outbound seam. Tests pass an undici MockAgent as `dispatcher`. */
export function makeOutbound(dispatcher?: Dispatcher, timeoutMs = 15_000): Fetch {
  return ((input: unknown, init: Record<string, unknown> = {}) =>
    undiciFetch(input as never, {
      signal: AbortSignal.timeout(timeoutMs),
      ...init,
      ...(dispatcher ? { dispatcher } : {}),
    } as never)) as unknown as Fetch;
}
