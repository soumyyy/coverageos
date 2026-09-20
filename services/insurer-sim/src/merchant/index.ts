import type { SimConfig } from "../config.js";
import { assertPineConfigured } from "./common.js";
import { createMockMerchant } from "./mock.js";
import type { MerchantEngine } from "./types.js";

/** null means the mode has no P3P merchant (fallback_checkout: payments calls /issue instead). */
export function createMerchant(config: SimConfig): MerchantEngine | null {
  if (config.merchantMode === "mock") return createMockMerchant(config.mockSecret, config.now);
  if (config.merchantMode === "sandbox") {
    let inner: MerchantEngine | undefined;
    return {
      mode: "sandbox",
      // The SDK is loaded on first use, so mock and fallback modes never import it.
      async decide(q, h) {
        if (!inner) {
          assertPineConfigured(config.pine); // before the import: an unconfigured sandbox never loads the SDK
          const sdk = await import("./sandbox.js");
          const cfg = sdk.sandboxServerConfig(config.pine);
          inner = sdk.createSandboxMerchant(() => cfg);
        }
        return inner.decide(q, h);
      },
    };
  }
  return null;
}
