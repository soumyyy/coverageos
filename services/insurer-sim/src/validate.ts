import type { Action, CreditType, MemberTerms } from "@coverageos/contracts";
import { SimError } from "./errors.js";
import { SCENARIOS, type Continuity, type QuoteRequest, type ScenarioName, type ScenarioOverrides } from "./types.js";

const MEMBER_TOKEN = /^MEMBER_\d{2,}$/;
const POLICY_TOKEN = /^POLICY_\d{2,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PRODUCT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CREDIT = /^[a-z_]{1,40}$/;

export const bad = (field: string, message: string): SimError =>
  new SimError(422, "VALIDATION_ERROR", `${field}: ${message}`, { field });

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
export function str(v: unknown, field: string): string {
  if (typeof v !== "string" || v.length === 0 || v.length > 128) throw bad(field, "must be a non-empty string");
  return v;
}
export function int(v: unknown, field: string, min = 0): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min) throw bad(field, `must be an integer >= ${min}`);
  return v;
}
function token(v: unknown, field: string, re: RegExp): string {
  if (typeof v !== "string" || !re.test(v)) {
    throw new SimError(422, "NOT_A_TOKEN", `${field}: only vault tokens are accepted (for example MEMBER_01)`, { field });
  }
  return v;
}
function tokenList(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length === 0) throw bad(field, "must be a non-empty array of tokens");
  return v.map((t, i) => token(t, `${field}[${i}]`, MEMBER_TOKEN));
}

function parseMember(m: unknown, field: string): MemberTerms {
  if (!isObj(m)) throw bad(field, "must be an object");
  const pct = m.copay_percent_effective;
  if (typeof pct !== "number" || pct < 0 || pct > 100) throw bad(`${field}.copay_percent_effective`, "must be a number 0..100");
  return {
    member_token: token(m.member_token, `${field}.member_token`, MEMBER_TOKEN),
    copay_percent_effective: pct,
    ped_waiting_remaining_months: int(m.ped_waiting_remaining_months, `${field}.ped_waiting_remaining_months`),
    specific_waiting_remaining_months: int(m.specific_waiting_remaining_months, `${field}.specific_waiting_remaining_months`),
  };
}

/** `context` is the approved ComparableTerms; only its continuity-derived fields are read, every other key is ignored. */
function parseContinuity(ctx: unknown, topTokens: string[]): Continuity {
  if (!isObj(ctx)) throw bad("context", "must be an object");
  const tokens = ctx.member_tokens === undefined ? topTokens : tokenList(ctx.member_tokens, "context.member_tokens");
  if (!Array.isArray(ctx.members)) throw bad("context.members", "must be an array");
  const members = ctx.members.map((m, i) => parseMember(m, `context.members[${i}]`));
  if ([...members.map((m) => m.member_token)].sort().join() !== [...tokens].sort().join()) {
    throw bad("context.members", "member tokens must equal member_tokens");
  }
  if (!Array.isArray(ctx.credits_carried)) throw bad("context.credits_carried", "must be an array");
  const credits = ctx.credits_carried.map((c, i) => {
    if (typeof c !== "string" || !CREDIT.test(c)) throw bad(`context.credits_carried[${i}]`, "must be a snake_case string");
    return c as CreditType;
  });
  return { member_tokens: tokens, members, credits_carried: credits, cumulative_bonus_paise: int(ctx.cumulative_bonus_paise, "context.cumulative_bonus_paise") };
}

const PROPOSAL_ACTIONS: readonly string[] = ["migrate", "port", "si_change"];

export function parseQuoteRequest(body: unknown, kind: "renewal" | "proposal"): QuoteRequest {
  if (!isObj(body)) throw bad("body", "must be a JSON object");
  let action: Action;
  if (kind === "renewal") {
    token(body.policy_token, "policy_token", POLICY_TOKEN);
    action = "renew";
  } else {
    if (typeof body.action !== "string" || !PROPOSAL_ACTIONS.includes(body.action)) throw bad("action", "must be migrate, port or si_change");
    action = body.action as Action;
  }
  const productId = str(body.product_id, "product_id");
  if (!PRODUCT_ID.test(productId)) throw bad("product_id", "invalid id");
  const period = str(body.period_start, "period_start");
  if (!DATE.test(period)) throw bad("period_start", "must be YYYY-MM-DD");
  const memberTokens = tokenList(body.member_tokens, "member_tokens");
  return {
    action,
    product_id: productId,
    sum_insured_paise: int(body.sum_insured_paise, "sum_insured_paise", 1),
    persona_id: str(body.persona_id, "persona_id"),
    period_start: period,
    continuity: parseContinuity(body.context, memberTokens),
  };
}

export function parseScenarioBody(body: unknown): { scenario: ScenarioName; overrides: ScenarioOverrides } {
  if (!isObj(body)) throw bad("body", "must be a JSON object");
  if (typeof body.scenario !== "string" || !(SCENARIOS as readonly string[]).includes(body.scenario)) {
    throw bad("scenario", `must be one of ${SCENARIOS.join(", ")}`);
  }
  const overrides: ScenarioOverrides = {};
  if (body.overrides !== undefined) {
    if (!isObj(body.overrides)) throw bad("overrides", "must be an object");
    for (const [k, v] of Object.entries(body.overrides)) {
      if (k === "room_rent_discount_percent" || k === "loading_percent") {
        if (typeof v !== "number" || !(v > 0 && v < 100)) throw bad(`overrides.${k}`, "must be a number between 0 and 100");
        overrides[k] = v;
      } else if (k === "loaded_member_token") {
        overrides[k] = token(v, "overrides.loaded_member_token", MEMBER_TOKEN);
      } else {
        throw bad(`overrides.${k}`, "unknown override");
      }
    }
  }
  return { scenario: body.scenario as ScenarioName, overrides };
}
