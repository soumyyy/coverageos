import type { MerchantMode } from "../types.js";

export interface MerchantQuote { quote_ref: string; premium_paise: number; terms_hash: string }
export interface PayHeaders { credential?: string; grantexToken?: string }

export type MerchantOutcome =
  | { kind: "respond"; status: number; headers: Record<string, string>; body: unknown }
  | { kind: "paid"; receiptHeader: string; paymentRef: string };

export interface MerchantEngine {
  mode: MerchantMode;
  decide(quote: MerchantQuote, headers: PayHeaders): Promise<MerchantOutcome>;
}
