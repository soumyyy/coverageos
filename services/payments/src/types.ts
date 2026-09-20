import type { Receipt } from "@coverageos/contracts";

/** Receipt v2. Collapses to `Receipt` once contracts PR #1 (checkout_url, failure_code) is merged. */
export type PaymentReceipt = Receipt & { checkout_url?: string | null; failure_code?: string | null };
