import type {
  Action, BonusRule, ComparableTerms, ContinuityReport, CopayRule, DeductibleOption, PolicyTerms,
  ProductVersion, QuoteSnapshot, RestorationRule, RoomRentBand, RoomRentRule, Sublimit,
} from "@coverageos/contracts";
import { SimError } from "./errors.js";
import type { Continuity } from "./types.js";

/** TS mirror of S06's AssemblyInputs: the `input` of fixtures/comparable_terms_vectors.json. The sim never receives one. */
export interface AssemblyInputs {
  action: Action;
  insurer_id: string;
  product_id: string;
  uin: string;
  terms: PolicyTerms;
  policy_type: ComparableTerms["policy_type"];
  sum_insured_paise: number;
  premium_paise: number;
  gst_included: boolean;
  continuity: ContinuityReport;
  member_ages: Record<string, { age: number; entry_age: number }>;
  cumulative_bonus_paise: number;
}

/** What the sim rebuilds on its own from the corpus and the quote. */
export interface ProductInputs {
  insurer_id: string;
  product_id: string;
  uin: string;
  terms: PolicyTerms;
  policy_type: ComparableTerms["policy_type"];
  sum_insured_paise: number;
  premium_paise: number;
  gst_included: boolean;
  period_start: string;
}

export const PRODUCT_KEYS = [
  "insurer_id", "product_id", "uin", "policy_type", "sum_insured_paise", "premium_paise", "gst_included",
  "room_rent", "copays", "deductible_paise", "restoration", "bonus", "sublimits", "period_start",
] as const;
export type ProductDerived = Pick<ComparableTerms, (typeof PRODUCT_KEYS)[number]>;

const cmp = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

function known<T>(terms: PolicyTerms, name: keyof PolicyTerms): T {
  const fact = terms[name] as { value?: unknown } | undefined;
  if (!fact || fact.value === undefined || fact.value === null) {
    throw new SimError(422, "TERMS_NOT_VERIFIED", `${String(name)} is not a known value for this product`, { field: name });
  }
  return fact.value as T;
}

function roomRentAt(rule: RoomRentRule, si: number): RoomRentRule {
  const band = rule.bands.find((b: RoomRentBand) => b.si_min_paise <= si && (b.si_max_paise === null || b.si_max_paise === undefined || si < b.si_max_paise));
  if (!band) throw new SimError(422, "TERMS_BAND_NOT_FOUND", `no room-rent band covers sum insured ${si}`, { si });
  return { bands: [{ ...band }], proportionate_deduction: rule.proportionate_deduction };
}

/** Mandatory rules plus conditional ones (hashed too, so adding one is detected); optional, un-opted rules are dropped. */
function keptCopays(rules: CopayRule[]): CopayRule[] {
  return rules
    .filter((r) => r.mandatory || r.trigger !== "optional_opted")
    .map((r) => ({ ...r }))
    .sort((a, b) => cmp(a.trigger, b.trigger) || cmp(a.threshold_age ?? -1, b.threshold_age ?? -1) || cmp(a.percent, b.percent));
}

function sublimitsAt(items: Sublimit[], si: number): Sublimit[] {
  return items
    .filter((s) => (s.si_min_paise == null || s.si_min_paise <= si) && (s.si_max_paise == null || si < s.si_max_paise))
    .map((s) => ({ ...s }))
    .sort((a, b) => cmp(a.category, b.category) || cmp(a.basis, b.basis));
}

function deductible(terms: PolicyTerms): number {
  for (const opt of known<DeductibleOption[]>(terms, "deductible_options")) {
    if (opt.mandatory && opt.kind !== "none" && opt.amounts_paise.length > 0) return Math.min(...opt.amounts_paise);
  }
  return 0;
}

export function productDerivedTerms(i: ProductInputs): ProductDerived {
  const si = i.sum_insured_paise;
  return {
    insurer_id: i.insurer_id,
    product_id: i.product_id,
    uin: i.uin,
    policy_type: i.policy_type,
    sum_insured_paise: si,
    premium_paise: i.premium_paise,
    gst_included: i.gst_included,
    room_rent: roomRentAt(known<RoomRentRule>(i.terms, "room_rent"), si),
    copays: keptCopays(known<CopayRule[]>(i.terms, "copays")),
    deductible_paise: deductible(i.terms),
    restoration: { ...known<RestorationRule>(i.terms, "restoration") },
    bonus: { ...known<BonusRule>(i.terms, "bonus") },
    sublimits: sublimitsAt(known<Sublimit[]>(i.terms, "sublimits"), si),
    period_start: i.period_start,
  };
}

/** Adds the continuity-derived half (copied from the caller's context), sorted by the S06 rules. */
export function mergeTerms(action: Action, product: ProductDerived, c: Continuity): ComparableTerms {
  return {
    action,
    ...product,
    member_tokens: [...c.member_tokens].sort(cmp),
    cumulative_bonus_paise: c.cumulative_bonus_paise,
    members: c.members.map((m) => ({ ...m })).sort((a, b) => cmp(a.member_token, b.member_token)),
    credits_carried: [...c.credits_carried].sort(cmp),
  };
}

export interface BuildInput {
  action: Action;
  product: ProductVersion;
  quote: QuoteSnapshot;
  period_start: string;
  continuity: Continuity;
}

export function buildComparableTerms(i: BuildInput): ComparableTerms {
  const product = productDerivedTerms({
    insurer_id: i.product.insurer_id,
    product_id: i.product.product_id,
    uin: i.product.uin,
    terms: i.product.terms,
    policy_type: i.quote.policy_type,
    sum_insured_paise: i.quote.sum_insured_paise,
    premium_paise: i.quote.premium_paise,
    gst_included: i.quote.gst_included,
    period_start: i.period_start,
  });
  return mergeTerms(i.action, product, i.continuity);
}
