import { loadConfig, type Config } from "./config.js";
import { makeOutbound, type Fetch } from "./http.js";
import { Store } from "./store.js";
import { createFakePine, routeToFake, type FakePine } from "./mock/pine.js";
import { ConsentService } from "./consents.js";
import { MockMandates, NoopMandates, SandboxMandates, type MandateRail } from "./mandates.js";
import { InsurerClient } from "./insurer.js";
import { PineHttp } from "./pine-http.js";
import { CheckoutPayRail } from "./rails/checkout.js";
import { P3PPayRail } from "./rails/p3p.js";
import type { PayRail } from "./rails/types.js";
import { PaymentService } from "./payments.js";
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
  rail: PayRail;
  payments: PaymentService;
}

export type ContextOverrides = Partial<Pick<AppContext, "config" | "fetch" | "now" | "sleep" | "store" | "fake">>;

export function createContext(over: ContextOverrides = {}): AppContext {
  const config = over.config ?? loadConfig();
  const outbound = over.fetch ?? makeOutbound();
  const fake = config.mode === "mock" ? (over.fake ?? createFakePine()) : null;
  const railFetch = fake ? routeToFake(fake, outbound, config.pine.baseUrl) : outbound;
  const grantex = config.mode === "mock" ? new MockGrantex() : new HttpGrantex(config.grantex, outbound);
  const now = over.now ?? Date.now;
  const sleep = over.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const store = over.store ?? new Store(config.dbPath);
  const consents = new ConsentService({ config, store, grantex, now });
  const mandates: MandateRail = config.mode === "fallback_checkout" ? new NoopMandates()
    : config.mode === "sandbox" ? new SandboxMandates({ config, store, fetch: railFetch, now })
    : new MockMandates({ store, now });
  const pine = config.mode === "mock" ? null : new PineHttp({ baseUrl: config.pine.baseUrl, clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, fetch: outbound, now });
  const rail: PayRail = config.mode === "fallback_checkout"
    ? new CheckoutPayRail({ config, pine: pine!, store, now, insurer: new InsurerClient({ baseUrl: config.insurerSimUrl, fetch: outbound }) })
    : new P3PPayRail({ mode: config.mode === "sandbox" ? "sandbox" : "mock", config, fetch: railFetch, pine });
  const payments = new PaymentService({ config, store, rail, now, sleep });
  return {
    config,
    fetch: outbound, fake, railFetch, grantex, consents, mandates, rail, payments,
    now, store,
    sleep,
    pineReachable: () => rail.ping(),
  };
}
