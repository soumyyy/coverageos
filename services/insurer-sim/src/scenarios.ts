import type { Action, ComparableTerms, ProductVersion } from "@coverageos/contracts";
import { optionalCovers } from "./corpus.js";
import type { ScenarioName, ScenarioOverrides } from "./types.js";

export const DEFAULT_DISCOUNT_BP = 500; // 5%, illustrative
export const DEFAULT_LOADING_PCT = 18;  // illustrative
export const DEFAULT_LOADED_MEMBER = "MEMBER_02";
const ROOM_RENT_COVER = /room rent modification/i;

/** premium x (bp / 10000), rounded half up, integer arithmetic. */
export const scaleBp = (paise: number, bp: number): number => Math.floor((paise * bp + 5000) / 10000);
const pctToBp = (pct: number): number => Math.round(pct * 100);

export interface ScenarioInput {
  scenario: ScenarioName;
  action: Action;
  terms: ComparableTerms;
  product: ProductVersion;
  overrides: ScenarioOverrides;
}
export interface ScenarioResult {
  terms: ComparableTerms;
  underwriting_note: string | null;
  applied: ScenarioName;
  requested: ScenarioName;
  note: string | null;
}

function notApplicable(i: ScenarioInput, reason: string): ScenarioResult {
  return {
    terms: i.terms,
    underwriting_note: `scenario_not_applicable: ${i.scenario} ${reason}`,
    applied: "match",
    requested: i.scenario,
    note: `${i.scenario} not applicable: ${reason}`,
  };
}

function applied(i: ScenarioInput, terms: ComparableTerms, underwriting: string | null, note: string | null): ScenarioResult {
  return { terms, underwriting_note: underwriting, applied: i.scenario, requested: i.scenario, note };
}

function roomRentModified(i: ScenarioInput): ScenarioResult {
  if (i.action !== "migrate" && i.action !== "port") return notApplicable(i, `applies only to migrate or port, got ${i.action}`);
  const cover = optionalCovers(i.product).find((c) => ROOM_RENT_COVER.test(c));
  if (!cover) return notApplicable(i, "target product has no Room Rent Modification optional cover");
  const band = i.terms.room_rent.bands[0];
  if (band.kind === "single_private_ac") return notApplicable(i, "room rent is already single private AC");

  const evidencePct = /(\d+(?:\.\d+)?)\s*%/.exec(cover)?.[1];
  const o = i.overrides.room_rent_discount_percent;
  const [bp, source] = o !== undefined ? [pctToBp(o), "operator override"]
    : evidencePct !== undefined ? [pctToBp(Number(evidencePct)), "from verified optional-cover evidence"]
    : [DEFAULT_DISCOUNT_BP, "illustrative default (no verified discount evidence)"];

  const terms = structuredClone(i.terms);
  terms.room_rent.bands = [{ ...band, kind: "single_private_ac", per_day_limit_paise: null, percent_of_si: null, icu_percent_of_si: null }];
  terms.premium_paise = scaleBp(i.terms.premium_paise, 10000 - bp);
  return applied(i, terms, null, `room_rent_modified: ${bp / 100}% discount ${source}`);
}

function portLoading(i: ScenarioInput): ScenarioResult {
  // Deliberately wider than S10 spec §4 (port only): household A's demo recommendation is a
  // migrate and rail-slice-interfaces.md requires this scenario to pause it.
  if (i.action !== "port" && i.action !== "migrate") return notApplicable(i, `applies only to migrate or port, got ${i.action}`);
  const member = i.overrides.loaded_member_token ?? DEFAULT_LOADED_MEMBER;
  if (!i.terms.member_tokens.includes(member)) return notApplicable(i, `${member} is not on the policy`);
  const pct = i.overrides.loading_percent ?? DEFAULT_LOADING_PCT;
  const terms = structuredClone(i.terms);
  terms.premium_paise = scaleBp(i.terms.premium_paise, 10000 + pctToBp(pct));
  return applied(
    i, terms,
    `Accepted with ${pct}% loading for ${member} (declared condition). Illustrative loading, not an insurer decision.`,
    `port_underwriting_loading: ${pct}% loading is illustrative`,
  );
}

function versionRevised(i: ScenarioInput): ScenarioResult {
  const m = /^(.+V)(\d{2})(\d{4})$/.exec(i.terms.uin);
  if (!m) return notApplicable(i, `UIN ${i.terms.uin} has no version segment`);
  const next = Number(m[2]) + 1;
  if (next > 99) return notApplicable(i, "UIN version cannot be incremented");
  const terms = structuredClone(i.terms);
  terms.uin = `${m[1]}${String(next).padStart(2, "0")}${m[3]}`;
  return applied(i, terms, null, `version_revised: UIN ${i.terms.uin} -> ${terms.uin}`);
}

export function applyScenario(i: ScenarioInput): ScenarioResult {
  switch (i.scenario) {
    case "match": return { terms: i.terms, underwriting_note: null, applied: "match", requested: "match", note: null };
    case "room_rent_modified": return roomRentModified(i);
    case "port_underwriting_loading": return portLoading(i);
    case "version_revised": return versionRevised(i);
  }
}
