import { loadConfig, type Config } from "./config.js";
import { makeOutbound, type Fetch } from "./http.js";

export interface AppContext {
  config: Config;
  fetch: Fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  pineReachable: () => Promise<boolean>;
}

export type ContextOverrides = Partial<Pick<AppContext, "config" | "fetch" | "now" | "sleep">>;

export function createContext(over: ContextOverrides = {}): AppContext {
  const config = over.config ?? loadConfig();
  return {
    config,
    fetch: over.fetch ?? makeOutbound(),
    now: over.now ?? Date.now,
    sleep: over.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    pineReachable: async () => config.mode === "mock",
  };
}
