import { existsSync, readFileSync } from "node:fs";
import type { ComparableTerms } from "@coverageos/contracts";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import type { SimConfig } from "../src/config.js";
import type { AssemblyInputs } from "../src/terms.js";
import type { Continuity } from "../src/types.js";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function fixture<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(REPO, rel), "utf8")) as T;
}

export const FIXED_NOW = new Date("2026-09-25T10:00:00.000Z");

export function testServer(over: Partial<SimConfig> = {}): FastifyInstance {
  return buildServer({ dataFile: null, demoMode: true, merchantMode: "mock", now: () => FIXED_NOW, ...over });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Paths of leaves that differ between two JSON values, e.g. ["premium_paise", "room_rent.bands[0].kind"]. */
export function leafDiff(a: unknown, b: unknown, path = ""): string[] {
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((x, i) => leafDiff(x, b[i], `${path}[${i}]`));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((k) => leafDiff(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [path];
}

export interface Vector { name: string; input: AssemblyInputs; output: ComparableTerms; terms_hash: string }

export const VECTORS_S06 = resolve(REPO, "fixtures/comparable_terms_vectors.json");
export const VECTORS_COPY = resolve(REPO, "services/insurer-sim/test/vectors/comparable_terms_vectors.copy.json");
const vectorPath = (): string => (existsSync(VECTORS_S06) ? VECTORS_S06 : VECTORS_COPY);

export const vectorsAvailable = (): boolean => existsSync(vectorPath());
export const loadVectors = (): Vector[] => JSON.parse(readFileSync(vectorPath(), "utf8")) as Vector[];
export function vector(name: string): Vector {
  const v = loadVectors().find((x) => x.name === name);
  if (!v) throw new Error(`vector ${name} not found in ${vectorPath()}`);
  return v;
}

/** The continuity-derived half of an approved ComparableTerms (what the sim copies from `context`). */
export function continuityOf(t: ComparableTerms): Continuity {
  return { member_tokens: t.member_tokens, members: t.members, credits_carried: t.credits_carried, cumulative_bonus_paise: t.cumulative_bonus_paise };
}

/** Household A hero (migrate to test-flagship at 10L). Its `output` is the approved ComparableTerms core sends as `context`. */
export const HERO = "migrate_flagship_10L_household_a";
export const heroTerms = (): ComparableTerms => vector(HERO).output;
export const heroContinuity = (): Continuity => continuityOf(heroTerms());

/** Body of a proposal as S06's client sends it: `context` is the full approved ComparableTerms (the hero vector output). */
export const proposalBody = (over: Record<string, unknown> = {}) => {
  const t = heroTerms();
  return {
    action: "migrate", product_id: "test-flagship", sum_insured_paise: 100_000_000,
    member_tokens: t.member_tokens, persona_id: "persona_a", period_start: t.period_start, context: t, ...over,
  };
};
export const renewalBody = (over: Record<string, unknown> = {}) => {
  const { action: _action, ...rest } = proposalBody();
  return { ...rest, policy_token: "POLICY_01", ...over };
};
