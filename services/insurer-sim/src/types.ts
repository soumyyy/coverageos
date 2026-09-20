import type { Action, CreditType, FinalTerms, MemberTerms } from "@coverageos/contracts";

export const SCENARIOS = ["match", "room_rent_modified", "port_underwriting_loading", "version_revised"] as const;
export type ScenarioName = (typeof SCENARIOS)[number];
export type MerchantMode = "mock" | "sandbox" | "fallback_checkout";

export interface ScenarioOverrides {
  room_rent_discount_percent?: number;
  loading_percent?: number;
  loaded_member_token?: string;
}
export interface ScenarioState { scenario: ScenarioName; overrides: ScenarioOverrides }

/** Continuity-derived fields, copied from the approved ComparableTerms sent as `context`. */
export interface Continuity {
  member_tokens: string[];
  members: MemberTerms[];
  credits_carried: CreditType[];
  cumulative_bonus_paise: number;
}

export interface QuoteRequest {
  action: Action;
  product_id: string;
  sum_insured_paise: number;
  persona_id: string;
  period_start: string;
  continuity: Continuity;
}

export interface StoredQuote {
  quote_ref: string;
  request: QuoteRequest;
  final_terms: FinalTerms;
  scenario: ScenarioName;          // the scenario actually applied ("match" when not applicable)
  scenario_note: string | null;
}

export interface StoredProposal { proposal_id: string; quote_ref: string; request: QuoteRequest }

export interface Issuance {
  simulated_policy_ref: string;
  period_start: string;
  period_end: string;
  product_id: string;
  uin: string;
  sum_insured_paise: number;
  premium_paise: number;
}
export interface IssuanceRecord {
  quote_ref: string;
  payment_ref: string;
  terms_hash: string;
  issuance: Issuance;
  issued_at: string;
}
