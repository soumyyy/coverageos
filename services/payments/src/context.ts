import { loadConfig, type Config } from "./config.js";
import { makeOutbound, type Fetch } from "./http.js";
import { Store } from "./store.js";

export interface AppContext {
  config: Config;
  fetch: Fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  pineReachable: () => Promise<boolean>;
  store: Store;
}

export type ContextOverrides = Partial<Pick<AppContext, "config" | "fetch" | "now" | "sleep" | "store">>;

export function createContext(over: ContextOverrides = {}): AppContext {
  const config = over.config ?? loadConfig();
  return {
    config,
    fetch: over.fetch ?? makeOutbound(),
    now: over.now ?? Date.now,
    sleep: over.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    store: over.store ?? new Store(config.dbPath),
    pineReachable: async () => config.mode === "mock",
  };
}
