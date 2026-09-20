import type { SimConfig } from "../config.js";
import { createMockMerchant } from "./mock.js";
import type { MerchantEngine } from "./types.js";

/** null means the mode has no P3P merchant (fallback_checkout: payments calls /issue instead). */
export function createMerchant(config: SimConfig): MerchantEngine | null {
  if (config.merchantMode === "mock") return createMockMerchant(config.mockSecret, config.now);
  return null; // sandbox is added in Task S10.4c
}
