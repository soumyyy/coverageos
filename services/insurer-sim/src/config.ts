import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIOS, type MerchantMode, type ScenarioName } from "./types.js";

export interface PineEnv {
  clientId?: string;
  clientSecret?: string;
  merchantId?: string;
  grantexApiKey?: string;
  grantexAgentId?: string;
  grantexBaseUrl: string;
}

export interface SimConfig {
  host: string;
  port: number;
  publicBaseUrl: string;
  demoMode: boolean;
  merchantMode: MerchantMode;
  corpusSource: "min" | "verified";
  repoRoot: string;
  dataFile: string | null;
  defaultScenario: ScenarioName;
  mockSecret: string;
  pine: PineEnv;
  now: () => Date;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const MODES: readonly string[] = ["mock", "sandbox", "fallback_checkout"];

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<SimConfig> = {}): SimConfig {
  const mode = env.PINE_MODE ?? "mock";
  if (!MODES.includes(mode)) throw new Error(`PINE_MODE must be mock|sandbox|fallback_checkout, got ${mode}`);
  const scenario = env.SIM_SCENARIO ?? "match";
  if (!(SCENARIOS as readonly string[]).includes(scenario)) throw new Error(`SIM_SCENARIO invalid: ${scenario}`);
  const corpus = env.SIM_CORPUS ?? "min";
  if (corpus !== "min" && corpus !== "verified") throw new Error(`SIM_CORPUS must be min|verified, got ${corpus}`);
  const dataEnv = env.INSURER_SIM_DATA_FILE;
  const portRaw = env.INSURER_SIM_PORT ?? "8200";
  const port = Number(portRaw);
  if (!/^\d+$/.test(portRaw) || port < 1 || port > 65535) throw new Error(`INSURER_SIM_PORT must be an integer 1-65535, got ${JSON.stringify(portRaw)}`);
  const base: SimConfig = {
    host: "127.0.0.1",
    port,
    publicBaseUrl: env.INSURER_SIM_PUBLIC_URL ?? "http://localhost:8200",
    demoMode: env.DEMO_MODE === "1",
    merchantMode: mode as MerchantMode,
    corpusSource: corpus,
    repoRoot: REPO_ROOT,
    dataFile: dataEnv === undefined ? join(REPO_ROOT, "data", "insurer_sim.json")
      : dataEnv === "" || dataEnv === "memory" ? null : dataEnv,
    defaultScenario: scenario as ScenarioName,
    mockSecret: env.MOCK_MERCHANT_SECRET ?? "insurer-sim-mock-secret",
    pine: {
      clientId: env.PINE_CLIENT_ID || undefined,
      clientSecret: env.PINE_CLIENT_SECRET || undefined,
      merchantId: env.PINE_MERCHANT_ID || undefined,
      grantexApiKey: env.GRANTEX_API_KEY || undefined,
      grantexAgentId: env.GRANTEX_AGENT_ID || undefined,
      grantexBaseUrl: env.GRANTEX_BASE_URL ?? "https://api.grantex.dev",
    },
    now: () => new Date(),
  };
  return { ...base, ...overrides };
}
