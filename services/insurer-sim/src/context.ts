import type { SimConfig } from "./config.js";
import { loadCorpus, type Corpus } from "./corpus.js";
import { SimStore } from "./store.js";
import type { ScenarioState } from "./types.js";

export interface SimContext {
  config: SimConfig;
  store: SimStore;
  corpus: Corpus;
  scenarioState: ScenarioState;
}

export function createContext(config: SimConfig): SimContext {
  return {
    config,
    store: new SimStore(config.dataFile),
    corpus: loadCorpus({ repoRoot: config.repoRoot, source: config.corpusSource }),
    scenarioState: { scenario: config.defaultScenario, overrides: {} },
  };
}
