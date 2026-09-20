import type { Mode } from "@coverageos/contracts";

export const RAIL_CAP_PAISE = 10_000_000;
export const PINE_UAT_BASE = "https://pluraluat.v2.pinepg.in";
const MODES: readonly Mode[] = ["mock", "fallback_checkout", "sandbox"];

export interface Config {
  mode: Mode;
  port: number;
  dbPath: string;
  gateSecret: string;
  insurerSimUrl: string;
  pine: {
    baseUrl: string; clientId: string; clientSecret: string; merchantId: string;
    webhookSecret: string; checkoutReturnUrl: string; testMobile: string;
  };
  grantex: { baseUrl: string; apiKey: string; agentId: string; redirectUri: string; principalId: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const pick = (...keys: string[]): string => {
    for (const k of keys) { const v = env[k]?.trim(); if (v) return v; }
    return "";
  };
  const mode = (pick("PINE_MODE") || "mock") as Mode;
  if (!MODES.includes(mode)) throw new Error(`PINE_MODE must be one of ${MODES.join(", ")}`);
  const mock = mode === "mock";
  const cfg: Config = {
    mode,
    port: Number(pick("PORT") || 8100),
    dbPath: pick("PAYMENTS_DB_PATH") || "data/payments.db",
    gateSecret: pick("GATE_HMAC_SECRET") || (mock ? "dev-only-gate-secret" : ""),
    insurerSimUrl: (pick("INSURER_SIM_URL") || "http://localhost:8200").replace(/\/$/, ""),
    pine: {
      baseUrl: (pick("PINE_BASE_URL") || PINE_UAT_BASE).replace(/\/$/, ""),
      clientId: pick("PINE_CLIENT_ID", "PINELABS_CLIENT_ID") || (mock ? "mock-client-id" : ""),
      clientSecret: pick("PINE_CLIENT_SECRET", "PINELABS_CLIENT_SECRET") || (mock ? "mock-client-secret" : ""),
      merchantId: pick("PINE_MERCHANT_ID", "PINELABS_MERCHANT_ID"),
      webhookSecret: pick("PINE_WEBHOOK_SECRET"),
      checkoutReturnUrl: pick("PINE_CHECKOUT_RETURN_URL") || "https://example.com/coverageos/checkout-return",
      testMobile: pick("PINE_TEST_MOBILE"),
    },
    grantex: {
      baseUrl: (pick("GRANTEX_BASE_URL") || "https://api.grantex.dev").replace(/\/$/, ""),
      apiKey: pick("GRANTEX_API_KEY"),
      agentId: pick("GRANTEX_AGENT_ID"),
      redirectUri: pick("GRANTEX_REDIRECT_URI") || (mock ? "https://payments.invalid/grantex/callback" : ""),
      principalId: pick("GRANTEX_PRINCIPAL_ID") || "coverageos-spike-user",
    },
  };
  if (!mock) {
    const missing: string[] = [];
    if (!cfg.pine.clientId) missing.push("PINE_CLIENT_ID");
    if (!cfg.pine.clientSecret) missing.push("PINE_CLIENT_SECRET");
    if (!cfg.grantex.apiKey) missing.push("GRANTEX_API_KEY");
    if (!cfg.grantex.agentId) missing.push("GRANTEX_AGENT_ID");
    if (!cfg.grantex.redirectUri) missing.push("GRANTEX_REDIRECT_URI");
    if (!cfg.gateSecret) missing.push("GATE_HMAC_SECRET");
    if (mode === "sandbox" && !cfg.pine.merchantId) missing.push("PINE_MERCHANT_ID");
    if (missing.length) throw new Error(`Missing env for PINE_MODE=${mode}: ${missing.join(", ")}`);
  }
  return cfg;
}
