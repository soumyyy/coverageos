import { termsHash } from "@coverageos/contracts";

export const TERMS_HASH = termsHash({ fixture: "final-terms-v1" });
export const OTHER_HASH = termsHash({ fixture: "final-terms-MUTATED" });
export const QUOTE_REF = "Q-DEMO-1";
export const AMOUNT = 2_450_000; // Rs 24,500, inside the UAT success band
