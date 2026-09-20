import type { SimConfig } from "./config.js";
import { loadCorpus, type Corpus } from "./corpus.js";
import { createMerchant } from "./merchant/index.js";
import type { MerchantEngine } from "./merchant/types.js";
import { SimStore } from "./store.js";
import type { ScenarioState } from "./types.js";

export interface SimContext {
  config: SimConfig;
  store: SimStore;
  corpus: Corpus;
  scenarioState: ScenarioState;
  merchant: MerchantEngine | null;
}

export interface ServerDeps { merchant?: MerchantEngine | null }

export function createContext(config: SimConfig, deps: ServerDeps = {}): SimContext {
  return {
    config,
    store: new SimStore(config.dataFile),
    corpus: loadCorpus({ repoRoot: config.repoRoot, source: config.corpusSource }),
    scenarioState: { scenario: config.defaultScenario, overrides: {} },
    merchant: deps.merchant !== undefined ? deps.merchant : createMerchant(config),
  };
}
