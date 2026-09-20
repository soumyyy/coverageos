import { loadConfig, type Config } from "./config.js";
import { makeOutbound, type Fetch } from "./http.js";
import { Store } from "./store.js";
import { createFakePine, routeToFake, type FakePine } from "./mock/pine.js";
import { ConsentService } from "./consents.js";
import { MockMandates, NoopMandates, type MandateRail } from "./mandates.js";
import { HttpGrantex, MockGrantex, type GrantexApi } from "./grantex.js";

export interface AppContext {
  config: Config;
  fetch: Fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  pineReachable: () => Promise<boolean>;
  store: Store;
  fake: FakePine | null;
  railFetch: Fetch;
  grantex: GrantexApi;
  consents: ConsentService;
  mandates: MandateRail;
}

export type ContextOverrides = Partial<Pick<AppContext, "config" | "fetch" | "now" | "sleep" | "store" | "fake">>;

export function createContext(over: ContextOverrides = {}): AppContext {
  const config = over.config ?? loadConfig();
  const outbound = over.fetch ?? makeOutbound();
  const fake = config.mode === "mock" ? (over.fake ?? createFakePine()) : null;
  const railFetch = fake ? routeToFake(fake, outbound, config.pine.baseUrl) : outbound;
  const grantex = config.mode === "mock" ? new MockGrantex() : new HttpGrantex(config.grantex, outbound);
  const now = over.now ?? Date.now;
  const store = over.store ?? new Store(config.dbPath);
  const consents = new ConsentService({ config, store, grantex, now });
  const mandates: MandateRail = config.mode === "fallback_checkout" ? new NoopMandates() : new MockMandates({ store, now });
  return {
    config,
    fetch: outbound, fake, railFetch, grantex, consents, mandates,
    now, store,
    sleep: over.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    pineReachable: async () => config.mode === "mock",
  };
}
