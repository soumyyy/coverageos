import { existsSync, readFileSync } from "node:fs";
import type { ComparableTerms, FinalTerms } from "@coverageos/contracts";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import type { SimConfig } from "../src/config.js";
import type { ServerDeps } from "../src/context.js";
import type { AssemblyInputs } from "../src/terms.js";
import type { Continuity } from "../src/types.js";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function fixture<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(REPO, rel), "utf8")) as T;
}

export const FIXED_NOW = new Date("2026-09-25T10:00:00.000Z");

export function testServer(over: Partial<SimConfig> = {}, deps: ServerDeps = {}): FastifyInstance {
  return buildServer({ dataFile: null, demoMode: true, merchantMode: "mock", now: () => FIXED_NOW, ...over }, deps);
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

export async function newQuote(app: FastifyInstance, body: Record<string, unknown> = proposalBody()): Promise<FinalTerms> {
  const id = (await app.inject({ method: "POST", url: "/v1/proposals", payload: body })).json().proposal_id as string;
  return (await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
}

export const decodeB64Json = (s: string): Record<string, any> =>
  JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

/** Client side of the mock 402 cycle. `tamper` edits the decoded challenge before it is echoed back. */
export async function payCycle(app: FastifyInstance, ref: string, hash: string, tamper?: (c: Record<string, any>) => void) {
  const url = `/v1/quotes/${ref}/pay`;
  const headers = { "x-coverageos-terms-hash": hash };
  const r1 = await app.inject({ method: "POST", url, headers });
  const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice("Payment ".length));
  tamper?.(challenge);
  const credential = "Payment " + Buffer.from(JSON.stringify({
    challenge, source: "PHONE_01",
    payload: { type: "token", token: "ptok_mock_1", payment_method: "OTM", mobile_number: "PHONE_01" },
  })).toString("base64url");
  const r2 = await app.inject({ method: "POST", url, headers: { ...headers, "p3p-credential": credential } });
  return { r1, r2, challenge };
}
